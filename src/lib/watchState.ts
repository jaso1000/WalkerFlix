// My List and watch progress (Continue Watching, resume points, watched
// ticks), per profile. Kept on this device (AsyncStorage, which is
// localStorage on web) and in memory, shared through a tiny subscribe/notify
// store so every screen showing it stays in step.
//
// Signed in to a WalkerFlix server, the server holds the real copy
// (server/src/watchStore.ts) so every device shares it: the local copy shows
// instantly, the server's replaces it once fetched, and each change is sent
// as a small op (batched, retried on the next change if the server was
// unreachable). The first time a device meets an empty server copy it
// uploads what it had.
import type { Played } from './playClock';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { NzbRelease } from '../api/newznab';
import { apiFetch } from './backendApi';
import { profileKey } from './profileStorage';
import { usesServer } from './serverMode';

export type MediaType = 'movie' | 'tv';

export interface ListItem {
  tmdbId: number;
  type: MediaType;
  title: string;
  poster?: string | null;
  year?: string;
  addedAt: number;
}

export interface Progress {
  tmdbId: number;
  type: MediaType;
  title: string;
  poster?: string | null;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  /** Seconds. */
  position: number;
  duration: number;
  updatedAt: number;
  watched: boolean;
  // Enough to search again when resuming from Continue Watching...
  imdbId?: string;
  tvdbId?: number;
  year?: number;
  runtimeMinutes?: number;
  /** ...and the release it was playing, so a resume opens the same file (the position only makes sense there). */
  release?: NzbRelease;
  /** Not saved progress: the next episode of a show you've watched (src/lib/continueNextUp.ts). */
  nextUp?: boolean;
}

export interface State {
  list: ListItem[];
  progress: Record<string, Progress>;
  /** What a grown-up has hidden from this kids profile, as "tv:1". The server leaves them out of the rest already. */
  hidden?: string[];
  /** What a grown-up let it have although it's rated above its level, the same way. */
  allowed?: string[];
}

const EMPTY: State = { list: [], progress: {} };
// Under this much in, a stop doesn't count as "started"; past WATCHED_AT of
// the runtime it counts as watched (end credits).
const MIN_RESUME_SECONDS = 60;
const WATCHED_AT = 0.92;

let state: State = EMPTY;
let loadedFor: string | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const keyFor = (profileId: string) => profileKey(profileId, 'walkerplay_watch_state');

export const itemKey = (type: MediaType, tmdbId: number) => `${type}:${tmdbId}`;
export const progressKey = (type: MediaType, tmdbId: number, season?: number, episode?: number) =>
  type === 'tv' && season !== undefined && episode !== undefined ? `tv:${tmdbId}:${season}:${episode}` : `${type}:${tmdbId}`;

async function save() {
  if (loadedFor) await AsyncStorage.setItem(keyFor(loadedFor), JSON.stringify(state));
}

// --- Server sync ---------------------------------------------------------

type Op =
  | { op: 'list-add'; item: ListItem }
  | { op: 'list-remove'; type: MediaType; tmdbId: number }
  | ({ op: 'progress-set'; value: Progress } & Partial<Played>)
  | { op: 'progress-remove'; key: string }
  | { op: 'progress-clear'; type: MediaType; tmdbId: number };

let pending: Op[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let lastFetch = 0;

function queue(...ops: Op[]) {
  if (!usesServer() || !loadedFor) return;
  pending.push(...ops);
  if (flushTimer) return;
  flushTimer = setTimeout(flush, 400);
}

let sending: Promise<void> | null = null;
/** Sends everything waiting, one batch at a time. Whatever can't be sent stays in `pending`. */
function flush(): Promise<void> {
  flushTimer = null;
  return (sending ??= sendAll().finally(() => (sending = null)));
}
async function sendAll() {
  const profileId = loadedFor;
  while (profileId && loadedFor === profileId && pending.length) {
    const batch = pending.splice(0, 500);
    try {
      await apiFetch(`/api/watch/${profileId}/ops`, { method: 'POST', body: { ops: batch } });
    } catch {
      // Offline or the server restarted: keep them for the next change.
      if (loadedFor === profileId) pending = [...batch, ...pending];
      return;
    }
  }
}

const allOps = (s: State): Op[] => [
  ...[...s.list].reverse().map((item) => ({ op: 'list-add', item }) as Op),
  ...Object.values(s.progress).map((value) => ({ op: 'progress-set', value }) as Op),
];

async function pullFromServer(profileId: string) {
  const server = await apiFetch<State>(`/api/watch/${profileId}`);
  lastFetch = Date.now();
  if (loadedFor !== profileId) return;
  const serverEmpty = !server.hidden?.length && !server.list.length && !Object.keys(server.progress).length;
  if (serverEmpty && (state.list.length || Object.keys(state.progress).length)) {
    queue(...allOps(state));
    return;
  }
  state = { ...EMPTY, ...server };
  notify();
  void save();
}

/** Re-fetches the server's copy (e.g. after an import, or when a screen opens and it's been a while). */
export async function refreshWatchState(maxAgeMs = 0): Promise<void> {
  if (!usesServer() || !loadedFor || Date.now() - lastFetch < maxAgeMs) return;
  await flush();
  if (pending.length) return; // the server doesn't have these yet: its copy would undo them
  await pullFromServer(loadedFor).catch(() => {});
}

let loading: { id: string; done: Promise<void> } | null = null;
/** Resolves once the server's copy is here (or couldn't be had), however many ask. */
export function loadWatchState(profileId: string): Promise<void> {
  if (loading?.id === profileId) return loading.done;
  if (loadedFor === profileId) {
    loading = null;
    return Promise.resolve();
  }
  const mine = { id: profileId, done: Promise.resolve() };
  loading = mine;
  mine.done = load(profileId, () => loading === mine).finally(() => loading === mine && (loading = null));
  return mine.done;
}

async function load(profileId: string, wanted: () => boolean): Promise<void> {
  const raw = await AsyncStorage.getItem(keyFor(profileId));
  if (!wanted()) return; // switched to someone else meanwhile
  state = raw ? { ...EMPTY, ...(JSON.parse(raw) as State) } : EMPTY;
  loadedFor = profileId;
  pending = [];
  notify();
  if (usesServer()) await pullFromServer(profileId).catch(() => {});
}

function set(next: State, ...ops: Op[]) {
  state = next;
  notify();
  void save();
  queue(...ops);
}

export function inList(type: MediaType, tmdbId: number): boolean {
  return state.list.some((i) => i.type === type && i.tmdbId === tmdbId);
}

export const isHidden = (type: MediaType, tmdbId: number): boolean => !!state.hidden?.includes(itemKey(type, tmdbId));
export const isLetThrough = (type: MediaType, tmdbId: number): boolean => !!state.allowed?.includes(itemKey(type, tmdbId));

export function toggleList(item: Omit<ListItem, 'addedAt'>): boolean {
  if (inList(item.type, item.tmdbId)) {
    set({ ...state, list: state.list.filter((i) => !(i.type === item.type && i.tmdbId === item.tmdbId)) }, { op: 'list-remove', type: item.type, tmdbId: item.tmdbId });
    return false;
  }
  const added = { ...item, addedAt: Date.now() };
  set({ ...state, list: [added, ...state.list] }, { op: 'list-add', item: added });
  return true;
}

/** Whose list and progress this is. */
export const watchingAs = (): string | null => loadedFor;

/** Tells the server how the player is doing, for Watch Stats. Resolves to how many ms until it wants to hear again. */
export async function reportPlayback(body: object): Promise<number> {
  if (!loadedFor) return 15_000;
  const r = await apiFetch<{ again?: number }>(`/api/watch/${loadedFor}/now`, { method: 'POST', body });
  return Math.max(2000, r?.again ?? 60_000);
}

export function recordProgress(p: Omit<Progress, 'updatedAt' | 'watched'>, played?: Played): void {
  if (p.position < MIN_RESUME_SECONDS && !(p.duration && p.position / p.duration >= WATCHED_AT)) return;
  const watched = p.duration > 0 && p.position / p.duration >= WATCHED_AT;
  const key = progressKey(p.type, p.tmdbId, p.season, p.episode);
  const value = { ...p, watched, updatedAt: Date.now() };
  set({ ...state, progress: { ...state.progress, [key]: value } }, { op: 'progress-set', value, ...played });
}

export function markWatched(p: Omit<Progress, 'updatedAt' | 'watched' | 'position' | 'duration'>, watched: boolean): void {
  const key = progressKey(p.type, p.tmdbId, p.season, p.episode);
  if (!watched) {
    const { [key]: _gone, ...rest } = state.progress;
    set({ ...state, progress: rest }, { op: 'progress-remove', key });
    return;
  }
  const value = { ...p, position: 0, duration: 0, watched: true, updatedAt: Date.now() };
  set({ ...state, progress: { ...state.progress, [key]: value } }, { op: 'progress-set', value });
}

/** Several episodes at once, in order. Ones already watched keep their date. */
export function markAllWatched(episodes: Omit<Progress, 'updatedAt' | 'watched' | 'position' | 'duration'>[]): void {
  const now = Date.now();
  const fresh = episodes.filter((p) => !state.progress[progressKey(p.type, p.tmdbId, p.season, p.episode)]?.watched);
  if (!fresh.length) return;
  const values = fresh.map((p, i): Progress => ({ ...p, position: 0, duration: 0, watched: true, updatedAt: now - fresh.length + 1 + i }));
  const progress = { ...state.progress };
  for (const v of values) progress[progressKey(v.type, v.tmdbId, v.season, v.episode)] = v;
  set({ ...state, progress }, ...values.map((value) => ({ op: 'progress-set', value }) as Op));
}

/** Forgets that these seasons of a show were watched, or only some of their episodes. */
export function unmarkSeasons(tmdbId: number, seasons: number[], only: (episode: number) => boolean = () => true): void {
  const gone = Object.entries(state.progress).filter(([, p]) => p.type === 'tv' && p.tmdbId === tmdbId && p.watched && seasons.includes(p.season ?? -1) && only(p.episode ?? 0)).map(([k]) => k);
  if (!gone.length) return;
  const progress = { ...state.progress };
  for (const k of gone) delete progress[k];
  set({ ...state, progress }, ...gone.map((key) => ({ op: 'progress-remove', key }) as Op));
}

export function getProgress(type: MediaType, tmdbId: number, season?: number, episode?: number): Progress | undefined {
  return state.progress[progressKey(type, tmdbId, season, episode)];
}

/** Where to resume, in seconds - 0 when not started or already watched. */
export function resumePosition(type: MediaType, tmdbId: number, season?: number, episode?: number): number {
  const p = getProgress(type, tmdbId, season, episode);
  return p && !p.watched ? p.position : 0;
}

// Started-but-unfinished, newest first; one entry per show (its latest episode).
// Season/episode as one sortable number.
const epOrder = (p: Progress) => (p.season ?? 0) * 10_000 + (p.episode ?? 0);

/** Adds shows' next episodes to what's partly watched (by item key), or puts them in its place. */
type NextUpSource = (s: State, latest: Map<string, Progress>) => void;
let nextUpSource: NextUpSource | null = null;
export const registerNextUp = (fn: NextUpSource) => {
  nextUpSource = fn;
};
/** Re-render screens without changing (or syncing) anything - new next-up data arrived. */
export function touchWatchState(): void {
  state = { ...state };
  notify();
}

export function continueWatching(s: State = state): Progress[] {
  // A part-watched episode from before the furthest one you've finished is a stale leftover (Plex
  // keeps the position of an episode you sampled years ago) - it isn't where you're up to.
  const furthest = new Map<number, number>();
  for (const p of Object.values(s.progress)) {
    if (p.type === 'tv' && p.watched) furthest.set(p.tmdbId, Math.max(furthest.get(p.tmdbId) ?? 0, epOrder(p)));
  }
  const latest = new Map<string, Progress>();
  for (const p of Object.values(s.progress)) {
    if (p.watched) continue;
    if (p.type === 'tv' && epOrder(p) < (furthest.get(p.tmdbId) ?? 0)) continue;
    const k = itemKey(p.type, p.tmdbId);
    const cur = latest.get(k);
    if (!cur || cur.updatedAt < p.updatedAt) latest.set(k, p);
  }
  // Shows whose last episode you finished: the next one, once it's out (src/lib/continueNextUp.ts).
  nextUpSource?.(s, latest);
  // Last watched first, so the next episode of what you just finished is at the front.
  return [...latest.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** The line under a Continue Watching card: "S3 E4 · 22m left", "Up next · S2 E5", "New season · S4 E1". */
export function continueLabel(p: Progress): string {
  if (p.type !== 'tv') return formatRemaining(p);
  const ep = `S${p.season} E${p.episode}`;
  if (p.position > 0) return [ep, formatRemaining(p)].filter(Boolean).join(' · ');
  return p.episode !== 1 ? `Up next · ${ep}` : (p.season ?? 0) > 1 ? `New season · ${ep}` : `New show · ${ep}`;
}

export function clearProgress(type: MediaType, tmdbId: number): void {
  const prefix = itemKey(type, tmdbId);
  const progress = Object.fromEntries(Object.entries(state.progress).filter(([k]) => k !== prefix && !k.startsWith(`${prefix}:`)));
  set({ ...state, progress }, { op: 'progress-clear', type, tmdbId });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => state;

/** The store as it is now, without following it. */
export const currentWatchState = (): State => state;

/** The whole store; re-renders the caller whenever anything changes. Loads it for the profile on first use. */
export function useWatchState(profileId: string | null): State {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (profileId && loadedFor !== profileId) loadWatchState(profileId).then(() => setTick((t) => t + 1));
    // Pick up changes made on another device when a screen opens.
    else void refreshWatchState(30_000);
  }, [profileId]);
  return s;
}

export function formatRemaining(p: Progress): string {
  if (!p.duration) return '';
  const left = Math.max(0, Math.round((p.duration - p.position) / 60));
  return left >= 60 ? `${Math.floor(left / 60)}h ${left % 60}m left` : `${left}m left`;
}
