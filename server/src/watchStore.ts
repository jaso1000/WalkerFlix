// My List and watch progress, per user and profile, so every device signed in to the server shares
// them (the client keeps a local copy too - src/lib/watchState.ts). One encrypted file per user
// next to the main store (it can grow to thousands of watched episodes, and progress is saved every
// few seconds while playing - too much to rewrite the whole credential store each time). Writes are
// debounced. Shapes mirror the client's ListItem / Progress.
import fs from 'fs';
import path from 'path';
import { openFromDisk, sealForDisk, setAside, STORE_DIR, writeFileAtomic } from './store';
import { isSafeId } from './types';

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
  position: number;
  duration: number;
  updatedAt: number;
  watched: boolean;
  imdbId?: string;
  tvdbId?: number;
  year?: number;
  runtimeMinutes?: number;
  release?: unknown;
}
export interface WatchState {
  list: ListItem[];
  progress: Record<string, Progress>;
  /** What a grown-up has hidden from this kids profile (listRoutes.ts). Only counts while it is one. */
  hidden?: ListItem[];
  /** What a grown-up has let this kids profile have although it's rated above its level (listRoutes.ts). `hidden` wins. */
  allowed?: ListItem[];
}

const MAX_LIST = 20_000;
const MAX_PROGRESS = 60_000;

const cache = new Map<string, Record<string, WatchState>>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const fileFor = (userId: string) => path.join(STORE_DIR, `watch-${userId}.enc.json`);

function load(userId: string): Record<string, WatchState> {
  let hit = cache.get(userId);
  if (hit) return hit;
  hit = {};
  try {
    if (fs.existsSync(fileFor(userId))) hit = JSON.parse(openFromDisk(fs.readFileSync(fileFor(userId), 'utf8'))) as Record<string, WatchState>;
  } catch (e) {
    console.error('[watch] could not read watch state for a user - starting empty', e);
    setAside(fileFor(userId));
  }
  cache.set(userId, hit);
  return hit;
}

function persistSoon(userId: string, wait = 1500) {
  if (timers.has(userId)) return;
  timers.set(
    userId,
    setTimeout(() => {
      timers.delete(userId);
      // It's still in memory, so a full disk only means trying again.
      if (!persist(userId)) persistSoon(userId, 30_000);
    }, wait)
  );
}
function persist(userId: string): boolean {
  const all = cache.get(userId);
  try {
    if (all) writeFileAtomic(fileFor(userId), sealForDisk(JSON.stringify(all)));
    return true;
  } catch (e) {
    console.error('[watch] could not save', e instanceof Error ? e.message : e);
    return false;
  }
}

export function getWatchState(userId: string, profileId: string): WatchState {
  const all = load(userId);
  return all[profileId] ?? { list: [], progress: {} };
}

/** What the profile's own devices get: hidden titles are left out of everything, and only named by key. Nothing is lost by hiding. */
export function watchStateFor(userId: string, profileId: string, kids: boolean) {
  const { list, progress, hidden, allowed } = getWatchState(userId, profileId);
  const over = kids && allowed?.length ? { allowed: allowed.map((i) => `${i.type}:${i.tmdbId}`) } : {};
  if (!kids || !hidden?.length) return { list, progress, ...over };
  const keys = hiddenKeys(userId, profileId);
  const shown = (x: { type: MediaType; tmdbId: number }) => !keys.has(`${x.type}:${x.tmdbId}`);
  return { list: list.filter(shown), progress: Object.fromEntries(Object.entries(progress).filter(([, p]) => shown(p))), hidden: [...keys], ...over };
}

/** As "tv:1". */
export const hiddenKeys = (userId: string, profileId: string) => new Set((getWatchState(userId, profileId).hidden ?? []).map((i) => `${i.type}:${i.tmdbId}`));

export function setHidden(userId: string, profileId: string, item: ListItem, on: boolean) {
  mutate(userId, profileId, (s) => {
    const rest = (s.hidden ?? []).filter((i) => !(i.type === item.type && i.tmdbId === item.tmdbId));
    s.hidden = on ? [item, ...rest].slice(0, MAX_LIST) : rest;
  });
}

/** Lets a kids profile have this one, whatever its rating. */
export function allowTitle(userId: string, profileId: string, item: ListItem) {
  mutate(userId, profileId, (s) => {
    s.allowed = [item, ...(s.allowed ?? []).filter((i) => !(i.type === item.type && i.tmdbId === item.tmdbId))].slice(0, MAX_LIST);
  });
}

/** The same for everything on its list now (its level was lowered since, say). Returns how many that is. */
export function allowList(userId: string, profileId: string): number {
  let n = 0;
  mutate(userId, profileId, (s) => {
    const had = new Set(s.list.map((i) => `${i.type}:${i.tmdbId}`));
    s.allowed = [...s.list, ...(s.allowed ?? []).filter((i) => !had.has(`${i.type}:${i.tmdbId}`))].slice(0, MAX_LIST);
    n = s.list.length;
  });
  return n;
}

function mutate(userId: string, profileId: string, fn: (s: WatchState) => void) {
  const all = load(userId);
  const s = all[profileId] ?? { list: [], progress: {} };
  fn(s);
  if (s.list.length > MAX_LIST) s.list = s.list.slice(0, MAX_LIST);
  all[profileId] = s;
  persistSoon(userId);
}

// --- Validation: everything from a request body is checked field by field. ---

const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const mediaType = (v: unknown): MediaType | undefined => (v === 'movie' || v === 'tv' ? v : undefined);

export function cleanListItem(raw: unknown): ListItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const tmdbId = int(r.tmdbId);
  const type = mediaType(r.type);
  const title = str(r.title);
  if (!tmdbId || !type || !title) return null;
  return { tmdbId, type, title, poster: str(r.poster, 500) ?? null, year: str(r.year, 10), addedAt: int(r.addedAt) ?? Date.now() };
}

export function cleanProgress(raw: unknown): Progress | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const tmdbId = int(r.tmdbId);
  const type = mediaType(r.type);
  const title = str(r.title);
  if (!tmdbId || !type || !title) return null;
  let release: unknown;
  try {
    release = r.release && JSON.stringify(r.release).length < 4000 ? r.release : undefined;
  } catch {
    release = undefined;
  }
  return {
    tmdbId,
    type,
    title,
    poster: str(r.poster, 500) ?? null,
    season: int(r.season),
    episode: int(r.episode),
    episodeTitle: str(r.episodeTitle),
    position: Math.max(0, num(r.position) ?? 0),
    duration: Math.max(0, num(r.duration) ?? 0),
    updatedAt: int(r.updatedAt) ?? Date.now(),
    watched: r.watched === true,
    imdbId: str(r.imdbId, 20),
    tvdbId: int(r.tvdbId),
    year: int(r.year),
    runtimeMinutes: int(r.runtimeMinutes),
    release,
  };
}

export const progressKey = (p: Pick<Progress, 'type' | 'tmdbId' | 'season' | 'episode'>) =>
  p.type === 'tv' && p.season !== undefined && p.episode !== undefined ? `tv:${p.tmdbId}:${p.season}:${p.episode}` : `${p.type}:${p.tmdbId}`;

/**
 * `late` is when it happened, for something done offline and sent once there was a connection again:
 * it doesn't undo what's been done on another device since.
 */
export type WatchOp = { late?: unknown } & (
  | { op: 'list-add'; item: unknown }
  | { op: 'list-remove'; type: unknown; tmdbId: unknown }
  | { op: 'progress-set'; value: unknown; /** From a player: see history.ts. */ play?: unknown; played?: unknown }
  | { op: 'progress-remove'; key: unknown }
  | { op: 'progress-clear'; type: unknown; tmdbId: unknown }
);

/** Applies the client's changes in order. Unknown or malformed ops are skipped. */
export function applyOps(userId: string, profileId: string, ops: WatchOp[]) {
  mutate(userId, profileId, (s) => {
    for (const o of ops.slice(0, 500)) {
      if (!o || typeof o !== 'object') continue;
      const late = num(o.late);
      const newer = (at?: number) => late !== undefined && at !== undefined && at > late;
      if (o.op === 'list-add') {
        const item = cleanListItem(o.item);
        if (item && !s.list.some((i) => i.type === item.type && i.tmdbId === item.tmdbId)) s.list.unshift(item);
      } else if (o.op === 'list-remove') {
        const type = mediaType(o.type);
        const tmdbId = int(o.tmdbId);
        s.list = s.list.filter((i) => !(i.type === type && i.tmdbId === tmdbId) || newer(i.addedAt));
      } else if (o.op === 'progress-set') {
        const p = cleanProgress(o.value);
        if (p && newer(s.progress[progressKey(p)]?.updatedAt)) continue;
        if (p && (Object.keys(s.progress).length < MAX_PROGRESS || s.progress[progressKey(p)])) s.progress[progressKey(p)] = p;
      } else if (o.op === 'progress-remove') {
        if (typeof o.key === 'string' && !newer(s.progress[o.key]?.updatedAt)) delete s.progress[o.key];
      } else if (o.op === 'progress-clear') {
        const prefix = `${mediaType(o.type)}:${int(o.tmdbId)}`;
        for (const k of Object.keys(s.progress)) if ((k === prefix || k.startsWith(`${prefix}:`)) && !newer(s.progress[k].updatedAt)) delete s.progress[k];
      }
    }
  });
}

/** Merges an import: adds list items that aren't there; progress wins only where it's newer. */
export function mergeImport(userId: string, profileId: string, list: ListItem[], progress: Progress[]) {
  let added = 0;
  let updated = 0;
  mutate(userId, profileId, (s) => {
    const have = new Set(s.list.map((i) => `${i.type}:${i.tmdbId}`));
    for (const item of list) {
      if (have.has(`${item.type}:${item.tmdbId}`)) continue;
      s.list.push(item);
      have.add(`${item.type}:${item.tmdbId}`);
      added++;
    }
    s.list.sort((a, b) => b.addedAt - a.addedAt);
    for (const p of progress) {
      const k = progressKey(p);
      const cur = s.progress[k];
      // Entries this app played carry the release it used; anything else came from an earlier import
      // and is replaced, so re-running an import fixes what a previous one got wrong.
      if (!cur || cur.updatedAt < p.updatedAt || !cur.release) {
        if (!cur && Object.keys(s.progress).length >= MAX_PROGRESS) continue;
        // Keep what this app knows that Plex doesn't (the release it played, ids).
        s.progress[k] = { ...cur, ...p, release: cur?.release };
        updated++;
      }
    }
  });
  return { added, updated };
}

export interface TitleMove {
  type: MediaType;
  tmdbId: number;
  /** Profiles that should have it. One that isn't here loses it only if it's the profile being sorted. */
  to: string[];
}

const KEEP_BACKUPS = 5;
const backupsOf = (userId: string) =>
  fs.readdirSync(STORE_DIR).filter((f) => f.startsWith(`watch-${userId}.before-sort-`)).sort();

/**
 * Sorts titles out of one profile: each goes to the profiles picked for it (My List entry and all its
 * watch history), and leaves `from` unless that's one of them. A copy of the file is kept first.
 */
export function moveTitles(userId: string, from: string, moves: TitleMove[]) {
  const all = load(userId);
  const src = all[from];
  if (!src || !moves.length) return { moved: 0, copied: 0 };
  const leaving = new Set(moves.filter((m) => m.to.length && !m.to.includes(from)).map((m) => `${m.type}:${m.tmdbId}`));
  // A device that finds its profile empty here takes it for a new one and uploads its old copy.
  if ([...src.list, ...Object.values(src.progress)].every((x) => leaving.has(`${x.type}:${x.tmdbId}`))) return { wouldEmpty: true as const };
  // No copy, no changes: this throws if it can't be written.
  writeFileAtomic(path.join(STORE_DIR, `watch-${userId}.before-sort-${Date.now()}.enc.json`), sealForDisk(JSON.stringify(all)));
  for (const f of backupsOf(userId).slice(0, -KEEP_BACKUPS)) fs.rmSync(path.join(STORE_DIR, f), { force: true });

  const titleOf = (x: { type: MediaType; tmdbId: number }) => `${x.type}:${x.tmdbId}`;
  const history = new Map<string, Progress[]>();
  for (const p of Object.values(src.progress)) history.set(titleOf(p), [...(history.get(titleOf(p)) ?? []), p]);
  const listed = new Map(src.list.map((i) => [titleOf(i), i]));
  const gone = new Set<string>();
  let copied = 0;
  for (const m of moves) {
    const k = titleOf(m);
    if (!m.to.length || gone.has(k)) continue;
    for (const id of m.to) {
      if (id === from) continue;
      const s = (all[id] ??= { list: [], progress: {} });
      const item = listed.get(k);
      if (item && !s.list.some((i) => titleOf(i) === k)) s.list.push({ ...item });
      for (const p of history.get(k) ?? []) {
        const cur = s.progress[progressKey(p)];
        // What they've watched themselves since then wins.
        if (!cur || cur.updatedAt < p.updatedAt) s.progress[progressKey(p)] = { ...p };
      }
    }
    if (m.to.includes(from)) copied++;
    else gone.add(k);
  }
  for (const id of new Set(moves.flatMap((m) => m.to))) if (id !== from) all[id]?.list.sort((a, b) => b.addedAt - a.addedAt);
  src.list = src.list.filter((i) => !gone.has(titleOf(i)));
  src.progress = Object.fromEntries(Object.entries(src.progress).filter(([, p]) => !gone.has(titleOf(p))));
  persistSoon(userId);
  return { moved: gone.size, copied };
}

export function deleteWatchUser(userId: string) {
  if (!isSafeId(userId)) return;
  cache.delete(userId);
  for (const f of backupsOf(userId)) fs.rmSync(path.join(STORE_DIR, f), { force: true });
  try {
    fs.rmSync(fileFor(userId), { force: true });
  } catch {
    /* already gone */
  }
}

export function deleteWatchProfile(userId: string, profileId: string) {
  const all = load(userId);
  if (all[profileId]) {
    delete all[profileId];
    persistSoon(userId);
  }
}

/** Writes any pending changes now (on shutdown). */
/** The files are other ones now (backup.ts). What hadn't been saved yet belongs to the old ones. */
export function forgetWatch() {
  timers.forEach(clearTimeout);
  timers.clear();
  cache.clear();
}

export function flushWatchState() {
  for (const [userId, timer] of timers) {
    clearTimeout(timer);
    persist(userId);
  }
  timers.clear();
}
