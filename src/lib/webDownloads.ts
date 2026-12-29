// Downloads in the browser: the app's side of public/offline-lib.js. Films are saved by a worker
// (public/dl-worker.js) and played by public/offline.html, which also opens with no connection.
// Browsers only allow any of it on https (or localhost), so not at a plain http:// home address.
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { ServiceConfig } from '../api/types';
import { titleLogo } from '../api/tmdb';
import { capsWithLimit, getDeviceCaps } from './deviceCaps';
import { PlayRequest, targetFor } from './playSession';
import { getPlayerPrefs, getTrackPrefs } from './subtitlePrefs';
import { refreshWatchState } from './watchState';

export interface Film {
  id: string;
  user: string;
  profile: string;
  type: 'movie' | 'tv';
  tmdbId: number;
  season?: number;
  episode?: number;
  state: 'waiting' | 'finding' | 'going' | 'paused' | 'ready' | 'failed';
  note?: string;
  size?: number;
  duration?: number;
  parts?: { frags: number[][] }[];
}
interface Lib {
  films(): Promise<Film[]>;
  add(films: unknown[]): Promise<void>;
  pause(ids: string[]): Promise<void>;
  start(ids: string[]): Promise<void>;
  remove(ids: string[]): Promise<void>;
  run(): Promise<void>;
  flush(): Promise<boolean>;
  unsent(): Promise<unknown[]>;
  set(key: string, value: unknown): Promise<void>;
  on(f: (m: { id?: string; t?: number; list?: boolean }) => void): () => void;
}

export const DOWNLOADS_PAGE = '/offline.html';
/** 'ok', or why not: 'http' (not a secure address) or 'old' (the browser can't). */
export const downloadSupport = (): 'ok' | 'http' | 'old' => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'old';
  if (!window.isSecureContext) return 'http';
  return !!navigator.storage?.getDirectory && 'serviceWorker' in navigator && typeof Worker !== 'undefined' && (typeof MediaSource !== 'undefined' || 'ManagedMediaSource' in window) ? 'ok' : 'old';
};
export async function openDownloads() {
  // Before the first download nobody's told it whose to show.
  if (who) await load().then((l) => l.set('me', who)).catch(() => {});
  leaveFor(DOWNLOADS_PAGE);
}
export const openDownload = (id: string) => leaveFor(`${DOWNLOADS_PAGE}#${encodeURIComponent(id)}`);

// It's a page of its own, so coming back may start the app afresh. This says it's still the same visit:
// Back there returns here, and "Who's watching?" isn't asked again (KidsGuard).
const AWAY = 'wf-away';
function leaveFor(url: string) {
  try { sessionStorage.setItem(AWAY, '1'); } catch {}
  window.location.assign(url);
}
/** Whether this start is only coming back from Downloads. Asked once. */
export function backFromDownloads() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  try {
    const away = !!sessionStorage.getItem(AWAY);
    sessionStorage.removeItem(AWAY);
    return away;
  } catch { return false; }
}
// Some browsers bring the page back just as it was, without starting it again.
if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('pageshow', (e) => { if (e.persisted) backFromDownloads(); });

let lib: Promise<Lib> | null = null;
const load = (): Promise<Lib> =>
  (lib ??= new Promise((yes, no) => {
    const s = document.createElement('script');
    s.src = '/offline-lib.js?v=41'; // see the note in public/offline.html
    s.onload = () => yes((window as unknown as { WF: Lib }).WF);
    s.onerror = () => {
      lib = null;
      no(new Error('Couldn’t load downloads'));
    };
    document.head.appendChild(s);
  }));

let who: { user: string; profile: string; name: string } | null = null;
let begun = false;
/** Someone's watching: the Downloads page shows theirs. Also sends anything watched offline, and carries on downloading. */
export async function downloadsFor(user: string | undefined, profile: string, name: string) {
  if (!user || downloadSupport() !== 'ok') return;
  who = { user, profile, name };
  // Nothing's ever been downloaded in this browser: leave it alone.
  if (!(await navigator.serviceWorker.getRegistration('/').catch(() => undefined))) return;
  const wf = await load();
  await wf.set('me', who);
  if (begun) return;
  begun = true;
  const sent = await wf.unsent().then((l) => l.length > 0, () => false);
  if ((await wf.flush()) && sent) void refreshWatchState();
  void wf.run();
}
/** Signed out: the page stops showing whose they were. They're there again after signing back in. */
export async function forgetDownloads() {
  if (downloadSupport() !== 'ok' || !(await navigator.serviceWorker.getRegistration('/').catch(() => undefined))) return;
  await (await load()).set('me', null);
}

/** Mbps, with its sound: server/src/streamRoutes.ts's rates. */
export const DOWNLOAD_QUALITY = [
  { value: '1080', label: '1080p', mbps: 8.2 },
  { value: '720', label: '720p', mbps: 4.2 },
] as const;
export const downloadSize = (minutes: number, mbps: number) => (minutes * 60 * mbps * 1e6) / 8;

const idOf = (r: Pick<PlayRequest, 'type' | 'tmdbId' | 'season' | 'episode'>) => [who?.user, who?.profile, r.type, r.tmdbId, r.season, r.episode].filter((x) => x !== undefined).join('-').replace(/[^\w-]/g, '_');

/** The picture, small, kept with it. */
async function picture(url: string | null | undefined): Promise<string | undefined> {
  if (!url) return undefined;
  try {
    const b = await (await fetch(url)).blob();
    return await new Promise((r) => {
      const f = new FileReader();
      f.onload = () => r(f.result as string);
      f.onerror = () => r(undefined);
      f.readAsDataURL(b);
    });
  } catch {
    return undefined;
  }
}

export async function addDownloads(items: { request: PlayRequest; image?: string | null; airDate?: string | null }[], quality: '1080' | '720', services: string, tmdb?: ServiceConfig) {
  if (!who) return;
  await navigator.serviceWorker.register('/sw.js');
  void navigator.storage.persist?.();
  const wf = await load();
  await wf.set('me', who);
  const track = await getTrackPrefs();
  await wf.set(`prefs ${who.user}/${who.profile}`, await getPlayerPrefs());
  const height = Number(quality);
  const logo = items[0] && tmdb ? await titleLogo(tmdb, items[0].request.type, items[0].request.tmdbId).then((l) => picture(l?.uri)) : undefined;
  const now = Date.now();
  const films = await Promise.all(
    items.map(async ({ request: r, image, airDate }, i) => ({
      id: idOf(r), user: who!.user, profile: who!.profile, services,
      type: r.type, tmdbId: r.tmdbId, title: r.title, poster: r.poster, year: r.year, imdbId: r.imdbId, tvdbId: r.tvdbId, season: r.season, episode: r.episode, episodeTitle: r.episodeTitle, runtimeMinutes: r.runtimeMinutes,
      logo, airDate, image: await picture(image ?? r.poster), quality, audioLang: track.audioLang ?? null, subLang: track.subLang,
      ask: { target: targetFor(r), caps: { ...capsWithLimit(getDeviceCaps(), height), hevc: false }, maxMbps: height === 720 ? 10 : 20, runtimeMinutes: r.runtimeMinutes },
      state: 'waiting', addedAt: now + i, parts: [],
    }))
  );
  await wf.add(films);
}
export const pauseDownloads = (ids: string[]) => load().then((l) => l.pause(ids));
export const startDownloads = (ids: string[]) => load().then((l) => l.start(ids));
export const removeDownloads = (ids: string[]) => load().then((l) => l.remove(ids));

const percent = (f: Film, t?: number) => (f.duration ? Math.min(99, Math.round(((t ?? f.parts?.at(-1)?.frags.at(-1)?.[0] ?? 0) / f.duration) * 100)) : 0);
export interface FilmView extends Film {
  percent: number;
}
/** This title's downloads for the profile watching, by "season:episode" (a movie is "movie"). */
export function useDownloads(type: 'movie' | 'tv', tmdbId: number, profile: string): Map<string, FilmView> {
  const [films, setFilms] = useState<Map<string, FilmView>>(new Map());
  useEffect(() => {
    if (!tmdbId || downloadSupport() !== 'ok') return;
    let gone = false;
    let off = () => {};
    void load().then((wf) => {
      if (gone) return;
      const read = async () => {
        const mine = (await wf.films()).filter((f) => f.type === type && f.tmdbId === tmdbId && f.profile === profile && (!who || f.user === who.user));
        if (!gone) setFilms(new Map(mine.map((f) => [f.type === 'tv' ? `${f.season}:${f.episode}` : 'movie', { ...f, percent: percent(f) }])));
      };
      void read();
      off = wf.on((m) => {
        if (m.list) return void read();
        setFilms((was) => {
          const k = [...was].find(([, f]) => f.id === m.id);
          if (!k) return was;
          const p = percent(k[1], m.t);
          return p === k[1].percent && k[1].state === 'going' ? was : new Map(was).set(k[0], { ...k[1], state: 'going', percent: p });
        });
      });
    }, () => {});
    return () => {
      gone = true;
      off();
    };
  }, [type, tmdbId, profile]);
  return films;
}
export function downloadText(f: FilmView): string {
  switch (f.state) {
    case 'ready': return 'In this browser';
    case 'going': return `Downloading · ${f.percent}%`;
    case 'finding': return 'Finding a release…';
    case 'paused': return `Paused · ${f.percent}%`;
    case 'failed': return f.note || 'Didn’t work';
    default: return f.note || 'Waiting its turn';
  }
}
