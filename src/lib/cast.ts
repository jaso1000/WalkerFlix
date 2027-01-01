// Casting to a Chromecast from the web app (Chrome and Edge on a computer or Android; Safari can't). Google's
// own script finds the devices and passes commands on; the Chromecast then fetches the film from our server
// by itself, converted to something every model plays (server/src/castStore.ts, convert.ts). This page stays
// the remote: it follows along, saves how far you've got and starts the next episode. Closed and opened
// again, it picks up where it was. The Android app's is native/.../data/Casting.kt.
import { useSyncExternalStore } from 'react';
import { ServiceConfig, ServiceName } from '../api/types';
import { apiFetch } from './backendApi';
import { NextEpisode, nextEpisode } from './nextEpisode';
import { PlayClock } from './playClock';
import { releaseToKeep } from './playbackPrefs';
import { playRequestOnServer, PlayRequest } from './playSession';
import { StreamReady } from './stream';
import { getPlayerPrefs, getTrackPrefs, language, sameLang, saveTrackPrefs, SUB_COLOR, SUB_SCALE } from './subtitlePrefs';
import { recordProgress, reportPlayback, watchingAs } from './watchState';
import { isTv } from '../tv/tv';

type Servers = Partial<Record<ServiceName, ServiceConfig>>;
export interface CastTrack {
  id: number;
  label: string;
  language?: string;
  on: boolean;
}
export interface CastState {
  /** There's a Chromecast to cast to. */
  available: boolean;
  connected: boolean;
  device: string;
  request: PlayRequest | null;
  /** 'finding': looking for the next episode's release. */
  state: 'finding' | 'loading' | 'playing' | 'paused';
  position: number;
  duration: number;
  audio: CastTrack[];
  subs: CastTrack[];
  next: NextEpisode | null;
  error: string | null;
}
const NOTHING: CastState = { available: false, connected: false, device: '', request: null, state: 'loading', position: 0, duration: 0, audio: [], subs: [], next: null, error: null };

let state = NOTHING;
const listeners = new Set<() => void>();
function set(patch: Partial<CastState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const castState = () => state;
export const useCast = (): CastState => useSyncExternalStore(subscribe, castState, castState);

/** What's playing there, kept so a reloaded page can carry on being its remote. */
interface Playing {
  token: string;
  /** Whose InfiniDysk it comes from. */
  services: string;
  /** Who's watching: only their progress is saved. */
  profile: string | null;
  request: PlayRequest;
  release: StreamReady['release'];
}
const KEEP = 'walkerflix_cast';
let now: Playing | null = null;
let clock = new PlayClock();
let autoPlays = 0;
let turn = 0;
let servers: Servers = {};
/** Starts it again in 720p, until it has got going. */
let smaller: (() => void) | null = null;
/** Says the load that's going on has failed: what's heard about it can come before the answer, or instead of it. */
let loadFailed: ((why: string) => void) | null = null;
/** Those that would only play 720p, since the page was opened. */
const smallOnes = new Set<string>();
/** The audio and subtitles it should start with, until it has said which tracks it has. */
let wanted: { audio?: string; sub?: string | null } | null = null;

const keep = (p: Playing | null) => {
  now = p;
  try {
    if (p) localStorage.setItem(KEEP, JSON.stringify(p));
    else localStorage.removeItem(KEEP);
  } catch {
    /* private browsing: just not remembered */
  }
};

// Only the parts of Google's script that are used.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Sdk = { cast: any; chrome: any };
const sdk = () => globalThis as unknown as Sdk;
let remote: any = null;
let controller: any = null;
let loading = false;

const canCast = () => typeof window !== 'undefined' && window.isSecureContext && /Chrome|Edg/.test(navigator.userAgent) && !/iPhone|iPad|OPR/.test(navigator.userAgent);

/** Fetches Google's script. Called when a player opens, or the page was already casting. */
export function loadCast() {
  if (loading || isTv || !canCast()) return;
  loading = true;
  (window as any).__onGCastApiAvailable = (ok: boolean) => {
    // An ad blocker can leave some of the script out.
    if (ok && (window as any).cast?.framework) start();
  };
  const s = document.createElement('script');
  s.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
  s.onerror = () => {
    loading = false;
    s.remove();
  };
  document.head.appendChild(s);
}
/** The page was casting before it was reloaded. */
export function resumeCast(s: Servers) {
  servers = s;
  try {
    if (canCast() && localStorage.getItem(KEEP)) loadCast();
  } catch {
    /* no storage */
  }
}

function start() {
  const { cast, chrome } = sdk();
  const f = cast.framework;
  const ctx = f.CastContext.getInstance();
  ctx.setOptions({ receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID, autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED });
  remote = new f.RemotePlayer();
  controller = new f.RemotePlayerController(remote);
  const states = () => {
    const s = ctx.getCastState();
    const on = s === f.CastState.CONNECTED;
    set({ available: s !== f.CastState.NO_DEVICES_AVAILABLE, connected: on, device: on ? (ctx.getCurrentSession()?.getCastDevice().friendlyName ?? 'Chromecast') : '' });
  };
  ctx.addEventListener(f.CastContextEventType.CAST_STATE_CHANGED, states);
  ctx.addEventListener(f.CastContextEventType.SESSION_STATE_CHANGED, (e: any) => {
    states();
    if (e.sessionState === f.SessionState.SESSION_ENDED) ended();
    if (e.sessionState === f.SessionState.SESSION_RESUMED) rejoin();
  });
  controller.addEventListener(f.RemotePlayerEventType.ANY_CHANGE, () => look());
  states();
}

const media = () => (remote ? sdk().cast.framework.CastContext.getInstance().getCurrentSession()?.getMediaSession() : null);
const mine = () => !!now && String(media()?.media?.contentId ?? '').includes(now.token);

function rejoin() {
  let p: Playing | null = null;
  try {
    p = JSON.parse(localStorage.getItem(KEEP) ?? 'null');
  } catch {
    /* nothing kept */
  }
  if (now || !p) return;
  now = p;
  if (!mine()) return keep(null); // something else has been cast since
  clock = new PlayClock();
  set({ request: p.request, state: 'loading', next: null, error: null });
  follow();
  void findNext();
}

/** Asks which device. Resolves to whether one was picked. */
export async function connectCast(): Promise<boolean> {
  try {
    await sdk().cast.framework.CastContext.getInstance().requestSession();
    return !!sdk().cast.framework.CastContext.getInstance().getCurrentSession();
  } catch {
    return false; // closed without picking one
  }
}

/** Puts this film on the connected Chromecast. `audio` and `sub` are the server's track numbers, chosen in the player. */
export async function castFilm(s: Servers, stream: StreamReady, request: PlayRequest, at: number, pick?: { audio?: number; audioLang?: string; sub?: number; subLang?: string | null }, small = false): Promise<void> {
  const t = ++turn;
  servers = s;
  save();
  if (timer) clearInterval(timer);
  timer = null;
  const { cast, chrome } = sdk();
  const session = cast.framework.CastContext.getInstance().getCurrentSession();
  if (!stream.profileId) return;
  if (!session) return void set({ request: null, error: 'The Chromecast is no longer connected.' });
  const [prefs, tracks] = await Promise.all([getPlayerPrefs(), getTrackPrefs()]);
  const fits = small || smallOnes.has(state.device);
  smaller = null;
  keep(null);
  set({ request, state: 'loading', position: at, duration: (request.runtimeMinutes ?? 0) * 60, audio: [], subs: [], next: null, error: null });
  try {
    const { token, url } = await apiFetch<{ token: string; url: string }>(`/api/stream/${stream.profileId}/cast`, { method: 'POST', body: { path: stream.path, audio: pick?.audio, sub: pick?.sub, small: fits || undefined } });
    if (t !== turn) return;
    keep({ token, services: stream.profileId, profile: watchingAs(), request, release: releaseToKeep(request, stream.release) });
    clock = new PlayClock();
    wanted = { audio: pick?.audioLang ?? tracks.audioLang, sub: pick ? pick.subLang : tracks.subLang };
    const m = chrome.cast.media;
    const info = new m.MediaInfo(window.location.origin + url, 'application/x-mpegURL');
    info.streamType = m.StreamType.BUFFERED;
    info.hlsSegmentFormat = 'ts_aac';
    info.hlsVideoSegmentFormat = 'mpeg2_ts';
    const episode = request.type === 'tv' && request.season !== undefined;
    info.metadata = episode ? new m.TvShowMediaMetadata() : new m.MovieMediaMetadata();
    if (episode) Object.assign(info.metadata, { seriesTitle: request.title, title: request.episodeTitle ?? request.title, season: request.season, episode: request.episode });
    else Object.assign(info.metadata, { title: request.title, ...(request.year ? { subtitle: String(request.year) } : {}) });
    if (request.poster?.startsWith('https://')) info.metadata.images = [new chrome.cast.Image(request.poster)];
    const style = new m.TextTrackStyle();
    style.foregroundColor = `${SUB_COLOR[prefs.subColor]}FF`;
    style.fontScale = SUB_SCALE[prefs.subSize];
    if (prefs.subLook === 'box') style.backgroundColor = '#000000BF';
    else Object.assign(style, { backgroundColor: '#00000000', edgeType: prefs.subLook === 'shadow' ? 'DROP_SHADOW' : 'OUTLINE', edgeColor: '#000000FF' });
    info.textTrackStyle = style;
    const load = new m.LoadRequest(info);
    load.currentTime = at;
    load.autoplay = true;
    const failed: unknown = await Promise.race([
      session.loadMedia(load).catch((e: unknown) => e ?? 'failed'),
      new Promise((r) => {
        loadFailed = r;
        setTimeout(() => r('timeout'), 40_000);
      }),
    ]);
    if (t === turn) loadFailed = null;
    if (t !== turn) return;
    // Google Nest screens and some others stop at 720p, and all they say is that it failed.
    if (failed && !fits && state.connected) return castFilm(s, stream, request, at, pick, true);
    if (failed) throw failed;
    if (small) smallOnes.add(state.device);
    smaller = fits ? null : () => void castFilm(s, stream, request, at, pick, true);
    follow();
    void findNext();
  } catch (e) {
    if (t !== turn) return;
    forget();
    set({ error: e instanceof Error && e.message ? e.message : `${state.device || 'The Chromecast'} couldn’t play it. It has to be able to reach this address by itself.` });
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
let saved = 0;
let tell = 0;
/** Keeps up with it: Google's script only says when something changes. */
function follow() {
  if (timer) clearInterval(timer);
  saved = Date.now();
  tell = Date.now() + 3000;
  look();
  timer = setInterval(() => {
    look();
    if (!now || !mine()) return;
    if (state.state === 'playing') clock.tick(state.position);
    if (clock.read().played > 10) smaller = null;
    if (state.state === 'playing' && Date.now() - saved > 10_000) save();
    if (Date.now() > tell) void report();
  }, 1000);
}
function look() {
  const s = media();
  if (!now || state.state === 'finding' || !s) return;
  if (!mine()) {
    // Someone put something else on it.
    if (timer && s.playerState !== 'IDLE') forget(false);
    return;
  }
  if (s.playerState === 'IDLE') {
    if (loadFailed) {
      if (s.idleReason === 'ERROR') loadFailed('error');
    } else if (s.idleReason === 'FINISHED') void finished();
    else if (s.idleReason === 'ERROR' && smaller) smaller();
    else if (s.idleReason === 'ERROR') {
      const { request } = state;
      save();
      forget();
      set({ request, error: `${state.device || 'The Chromecast'} stopped playing it.` });
    } else if (s.idleReason === 'CANCELLED') {
      save();
      forget();
    }
    return;
  }
  const at = s.getEstimatedTime?.() ?? s.currentTime ?? 0;
  const d = s.media?.duration;
  set({
    state: s.playerState === 'PLAYING' ? 'playing' : s.playerState === 'PAUSED' ? 'paused' : 'loading',
    position: at || state.position,
    duration: d > 0 ? d : state.duration,
    ...tracksOf(s),
  });
}
function tracksOf(s: any) {
  const all: any[] = s.media?.tracks ?? [];
  const on: number[] = s.activeTrackIds ?? [];
  const of = (type: string, i = 0) =>
    all
      .filter((t) => t.type === type)
      .map((t): CastTrack => {
        const lang = language(t.language);
        const name = t.name && t.name !== t.language ? t.name : '';
        i++;
        return { id: t.trackId, language: t.language, on: on.includes(t.trackId), label: name && lang && !name.toLowerCase().includes(lang.toLowerCase()) ? `${lang} - ${name}` : name || lang || `Track ${i}` };
      });
  const audio = of('AUDIO');
  const subs = of('TEXT');
  if (wanted && all.length) {
    const w = wanted;
    wanted = null;
    // What it started with if that's right already: there can be two in one language.
    const right = (list: CastTrack[], lang?: string | null) => list.find((t) => t.on && sameLang(t.language, lang)) ?? list.find((t) => sameLang(t.language, lang));
    const a = right(audio, w.audio) ?? audio.find((t) => t.on);
    const sub = w.sub ? right(subs.filter((t) => t.on || !/forced/i.test(t.label)), w.sub) : undefined;
    const ids = [a?.id, sub?.id].filter((x): x is number => x !== undefined);
    if (ids.length && ids.some((id) => !on.includes(id))) choose(ids);
  }
  return { audio, subs };
}
function choose(ids: number[]) {
  const s = media();
  s?.editTracksInfo(new (sdk().chrome.cast.media.EditTracksInfoRequest)(ids), () => look(), () => look());
}

export function castAudio(t: CastTrack) {
  choose([t.id, ...state.subs.filter((x) => x.on).map((x) => x.id)]);
  if (t.language) void saveTrackPrefs({ audioLang: t.language });
}
export function castSubtitles(t: CastTrack | null) {
  choose([...state.audio.filter((x) => x.on).map((x) => x.id), ...(t ? [t.id] : [])]);
  void saveTrackPrefs({ subLang: t ? (t.language ?? '') : null });
}
export function castToggle() {
  autoPlays = 0;
  controller?.playOrPause();
}
export function castSeek(to: number) {
  autoPlays = 0;
  if (!remote || !mine()) return;
  const at = Math.max(0, Math.min(to, state.duration ? state.duration - 1 : to));
  remote.currentTime = at;
  controller.seek();
  set({ position: at });
}

function save() {
  saved = Date.now();
  // Another profile was picked meanwhile: it isn't theirs.
  if (!now || !state.duration || !state.position || now.profile !== watchingAs()) return;
  const { request: r, release } = now;
  recordProgress(
    { tmdbId: r.tmdbId, type: r.type, title: r.title, poster: r.poster, season: r.season, episode: r.episode, episodeTitle: r.episodeTitle, imdbId: r.imdbId, tvdbId: r.tvdbId, year: r.year, runtimeMinutes: r.runtimeMinutes, release, position: state.position, duration: state.duration },
    clock.read()
  );
}
async function report(closed = false) {
  tell = Date.now() + 15_000;
  if (!now || now.profile !== watchingAs()) return;
  const { request: r, release } = now;
  const again = await reportPlayback({
    type: r.type, tmdbId: r.tmdbId, season: r.season, episode: r.episode, cast: true,
    state: closed ? 'closed' : state.state === 'finding' ? 'loading' : state.state, position: state.position, duration: state.duration,
    rows: closed ? [] : [['Playing on', `${state.device} (Chromecast)`], ['Release', release.title]],
  }).catch(() => 30_000);
  tell = Date.now() + again;
}

/** Done with this one. `stop`: the server needn't go on making it. */
function forget(stop = true) {
  if (timer) clearInterval(timer);
  timer = null;
  if (now) {
    void report(true);
    if (stop) void apiFetch(`/api/stream/${now.services}/cast/${now.token}`, { method: 'DELETE' }).catch(() => undefined);
  }
  keep(null);
  wanted = null;
  smaller = null;
  set({ request: null, position: 0, duration: 0, audio: [], subs: [], next: null, state: 'loading' });
}
function ended() {
  turn++;
  save();
  forget();
}
export function stopCasting() {
  turn++;
  save();
  forget();
  set({ error: null });
  sdk().cast?.framework.CastContext.getInstance().endCurrentSession(true);
}
export const dismissCastError = () => set({ error: null, request: now ? state.request : null });

async function findNext() {
  const p = now;
  const r = p?.request;
  if (!r || r.type !== 'tv' || r.season === undefined || r.episode === undefined || !servers.tmdb) return;
  const { next } = await nextEpisode(servers.tmdb, r.tmdbId, r.season, r.episode).catch(() => ({ next: undefined }));
  if (next && now === p) set({ next });
}
async function finished() {
  const n = state.next;
  set({ position: state.duration });
  save();
  const prefs = await getPlayerPrefs();
  if (!now) return;
  if (n && prefs.autoPlay && !(prefs.stillAfter > 0 && autoPlays >= prefs.stillAfter)) return castNext(true);
  forget();
}
/** The next episode: found on the server like any other, then put on in place of this one. */
export async function castNext(auto = false) {
  const n = state.next;
  const r = now?.request;
  if (!n || !r || state.state === 'finding') return;
  if (!auto && state.duration) {
    set({ position: state.duration }); // starting the next one means this one's done
    save();
  }
  const t = ++turn;
  autoPlays = auto ? autoPlays + 1 : 0;
  const request: PlayRequest = { type: 'tv', tmdbId: r.tmdbId, title: r.title, poster: r.poster, year: r.year, imdbId: r.imdbId, tvdbId: r.tvdbId, season: n.season, episode: n.episode, episodeTitle: n.name, runtimeMinutes: n.runtime ?? r.runtimeMinutes };
  forget();
  set({ request, state: 'finding' });
  try {
    const stream = await playRequestOnServer(servers, request, { signal: { get cancelled() { return t !== turn; } }, onJob: () => undefined });
    if (t === turn) await castFilm(servers, stream, request, 0);
  } catch (e) {
    if (t === turn) set({ request: null, error: e instanceof Error ? e.message : 'Couldn’t start the next episode.' });
  }
}
