// What's kept on this server's own drive instead of streamed: which titles the admin asked for, and
// how far each film or episode has got. The work is done by services/keeper.ts; Play and the stream
// routes only look things up here.
import fs from 'fs';
import path from 'path';
import { getUserById, getUsers, openFromDisk, sealForDisk, setAside, STORE_DIR, writeFileAtomic } from './store';
import { parseRelease } from './shared/releaseParse';
import type { NzbRelease, SearchTarget } from './services/newznab';

export interface KeptTitle {
  /** `movie:123` or `tv:123` (TMDB). */
  key: string;
  type: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  year?: number;
  imdbId?: string;
  tvdbId?: number;
  poster?: string;
  runtime?: number;
  /** The admin who asked: their services are used. */
  by: string;
  quality: 720 | 1080 | 2160;
  /** Whole seasons, including episodes that aren't out yet. */
  seasons: number[];
  /** Every season there is and will be. */
  all?: boolean;
  /** Only episodes that come out from this day (YYYY-MM-DD) on. */
  from?: string;
  /** Single episodes, as `1:2`. */
  episodes?: string[];
  /** Releases picked by hand: for the film (`''`), a season (`1`) or an episode (`1:2`). */
  picks?: Record<string, NzbRelease>;
  addedAt: number;
  /** When TMDB was last asked what's out. */
  checkedAt?: number;
}
export type KeptState = 'waiting' | 'ready' | 'soon';
export interface KeptItem {
  /** `movie:123` or `tv:123:1:2`. */
  key: string;
  title: string;
  season?: number;
  episode?: number;
  name?: string;
  /** Day it comes out. */
  airs?: string;
  runtime?: number;
  state: KeptState;
  /** Why it isn't here yet. */
  reason?: string;
  tries: number;
  nextTry: number;
  file?: string;
  size?: number;
  release?: string;
  /** The picked release that's been dealt with, whichever way it went (pickId). */
  picked?: string;
  /** The picked one didn't work. Nothing else is fetched in its place until someone says so. */
  pickFail?: string;
  /** WalkerFlix saved it, so WalkerFlix may delete it. */
  mine?: boolean;
  at?: number;
}
export interface Kept { titles: Record<string, KeptTitle>; items: Record<string, KeptItem> }

const FILE = () => path.join(STORE_DIR, 'kept.enc.json');
/** Where they're saved. */
export const MOVIES = () => process.env.WALKERFLIX_MOVIES_DIR ?? '/media/movies';
export const TV = () => process.env.WALKERFLIX_TV_DIR ?? '/media/tv';
let data: Kept | null = null;
export function kept(): Kept {
  if (data) return data;
  try {
    data = fs.existsSync(FILE()) ? (JSON.parse(openFromDisk(fs.readFileSync(FILE(), 'utf8'))) as Kept) : { titles: {}, items: {} };
  } catch {
    // Kept aside rather than written over: it says which files are ours.
    console.error('[keep] the list of kept titles is unreadable, starting afresh');
    setAside(FILE());
    data = { titles: {}, items: {} };
  }
  return data;
}
export const saveKept = () => writeFileAtomic(FILE(), sealForDisk(JSON.stringify(kept())));

/**
 * After a restore (backup.ts). What's on the drive didn't change with it, so the list here stays, with anything
 * the backup knows of that's on this drive too. A file has to be where such files go and the size it was: what's
 * on the list as ours can be deleted from the app, and nothing else may be.
 */
export function adoptKept(from: Kept) {
  const now = kept();
  const isHere = (i: KeptItem) => {
    const root = (i.key.startsWith('movie:') ? MOVIES : TV)();
    if (i.state !== 'ready' || typeof i.file !== 'string' || !root) return false;
    try {
      const real = fs.realpathSync(i.file);
      return real.startsWith(fs.realpathSync(root) + path.sep) && fs.statSync(real).isFile() && fs.statSync(real).size === i.size;
    } catch {
      return false;
    }
  };
  for (const [key, i] of Object.entries(from.items ?? {})) {
    const title = key.split(':').slice(0, 2).join(':');
    if (i?.key !== key || !/^(movie|tv):\d+(:\d+:\d+)?$/.test(key) || now.items[key] || !from.titles?.[title] || !isHere(i)) continue;
    now.titles[title] ??= from.titles[title];
    now.items[key] = i;
  }
  const admin = getUsers().find((u) => u.role === 'admin');
  for (const t of Object.values(now.titles)) if (admin && !getUserById(t.by)) t.by = admin.id;
  if (Object.keys(now.titles).length) saveKept();
}

export const itemsOf = (titleKey: string) => Object.values(kept().items).filter((i) => i.key === titleKey || i.key.startsWith(`${titleKey}:`));

// A copy that wouldn't play is left alone for a while, so Play streams instead.
const resting = new Map<string, number>();
export const restKept = (p: string) => resting.set(p.replace(/^disk:/, ''), Date.now() + 30 * 60_000);

/** People who may watch what's kept: the admin, and accounts using the admin's services. */
const mayUse = (userId: string) => {
  const u = getUserById(userId);
  return !!u && (u.role === 'admin' || u.shared === true);
};

/** The file behind a `disk:` path. The path only ever names an item here, never a place on the drive. */
export function keptFile(userId: string, p: string): { file: string; item: KeptItem } | null {
  const item = mayUse(userId) ? kept().items[p.replace(/^disk:/, '')] : undefined;
  if (item?.state !== 'ready' || !item.file) return null;
  return fs.existsSync(item.file) ? { file: item.file, item } : null;
}
export const keptHeight = (p: string) => parseRelease(kept().items[p.replace(/^disk:/, '')]?.release ?? '').resolution;

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const digits = (s?: string) => s?.replace(/\D/g, '').replace(/^0+/, '');
/** The kept copy of what someone wants to play, if there's a good one. */
export function keptFor(userId: string, t: SearchTarget): { path: string; item: KeptItem; size: number } | null {
  if (!mayUse(userId) || (t.type === 'tv' && t.episode === undefined)) return null;
  const title = Object.values(kept().titles).find((k) => {
    if (k.type !== t.type) return false;
    if (k.type === 'tv' && t.type === 'tv' && k.tvdbId && t.tvdbId) return k.tvdbId === t.tvdbId;
    if (k.imdbId && t.imdbId) return digits(k.imdbId) === digits(t.imdbId);
    return plain(k.title) === plain(t.title) && (t.type === 'tv' || !t.year || !k.year || k.year === t.year);
  });
  if (!title) return null;
  const key = t.type === 'tv' ? `${title.key}:${t.season}:${t.episode}` : title.key;
  if ((resting.get(key) ?? 0) > Date.now()) return null;
  const f = keptFile(userId, key);
  return f && { path: `disk:${key}`, item: f.item, size: f.item.size ?? 0 };
}
