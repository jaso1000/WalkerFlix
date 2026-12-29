// Tells people when something on their My List comes out: a new episode, a new season, a film they can
// watch at home, a film in cinemas. Looked for here, so it works with every app closed. Browsers get it by
// Web Push; the Android app asks for what's new every so often (there's no Google account behind it).
//
// Dates are TMDB's. A title is noted quietly the first time it's seen, so adding one never tells you about
// what was already out, and only what changes after that is told.
import fs from 'fs';
import path from 'path';
import webpush from 'web-push';
import { serviceFor } from './limits';
import { tmdb } from './services/tmdbClient';
import { getOrCreateVapidKeys, getProfiles, getPushDevices, getUsers, liveDevices, openFromDisk, registerPushDevice, removePushDevice, sealForDisk, STORE_DIR, writeFileAtomic } from './store';
import { getWatchState, hiddenKeys, ListItem } from './watchStore';

export const KINDS = ['episodes', 'seasons', 'home', 'cinema'] as const;
export type Kind = (typeof KINDS)[number];
export type NoticePrefs = Record<Kind, boolean>;
export interface Notice {
  /** Goes up by one each time. */
  id: number;
  at: number;
  kind: Kind;
  title: string;
  body: string;
  type: 'tv' | 'movie';
  tmdbId: number;
  poster?: string;
}
type Told = { s?: number; e?: number; home?: boolean; cinema?: boolean };
interface Mine {
  prefs: NoticePrefs;
  region: string;
  /** When an Android app last asked. */
  polledAt?: number;
  last: number;
  told: Record<string, Told>;
  notices: Notice[];
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const EVERY = Number(process.env.WALKERFLIX_NOTICES_MS) || HOUR / 2;
/** How long an answer from TMDB is gone by. It names the next episode ahead of time, so that one isn't late. */
const FRESH = Number(process.env.WALKERFLIX_NOTICES_MS) || 12 * HOUR;
/** Older than this when first noticed: TMDB only filled it in late, so it isn't news. */
const NEWS = 14 * DAY;
/** An Android app that hasn't asked for this long is gone. */
const QUIET = 14 * DAY;
const KEEP = 60;
/** More than this at once is told as one. */
const BURST = 4;

// ---- Kept on disk ---------------------------------------------------------------------------------

const FILE = () => path.join(STORE_DIR, 'notices.enc.json');
let all: Record<string, Mine> | null = null;
function load() {
  if (all) return all;
  try {
    all = fs.existsSync(FILE()) ? (JSON.parse(openFromDisk(fs.readFileSync(FILE(), 'utf8'))) as Record<string, Mine>) : {};
  } catch {
    console.error('[notices] file unreadable, starting afresh');
    all = {};
  }
  return all;
}
const save = () => writeFileAtomic(FILE(), sealForDisk(JSON.stringify(load())));
const keyOf = (userId: string, profileId: string) => `${userId}|${profileId}`;
const fresh = (): Mine => ({ prefs: { episodes: true, seasons: true, home: true, cinema: true }, region: 'US', last: 0, told: {}, notices: [] });
const mine = (userId: string, profileId: string) => load()[keyOf(userId, profileId)] ?? fresh();
function change(userId: string, profileId: string, f: (m: Mine) => void) {
  const m = (load()[keyOf(userId, profileId)] ??= fresh());
  f(m);
  save();
}
export function deleteNotices(userId: string, profileId?: string) {
  const gone = Object.keys(load()).filter((k) => (profileId ? k === keyOf(userId, profileId) : k.startsWith(`${userId}|`)));
  gone.forEach((k) => delete load()[k]);
  if (gone.length) save();
}

export const noticePrefs = (userId: string, profileId: string) => mine(userId, profileId).prefs;
export function setNoticePrefs(userId: string, profileId: string, prefs: unknown, region: unknown) {
  change(userId, profileId, (m) => {
    for (const k of KINDS) if (typeof (prefs as NoticePrefs)?.[k] === 'boolean') m.prefs[k] = (prefs as NoticePrefs)[k];
    if (typeof region === 'string' && /^[A-Z]{2}$/.test(region)) m.region = region;
  });
}

/** For the Android app. Without `after` it's only getting its place: nothing from before it was turned on. */
export function noticesAfter(userId: string, profileId: string, after: number | undefined) {
  const m = mine(userId, profileId);
  // Kept to the hour: it's asked often, and only matters to the day.
  if (!m.polledAt || Date.now() - m.polledAt > HOUR) change(userId, profileId, (x) => void (x.polledAt = Date.now()));
  // A number from before this file was started afresh.
  const from = after !== undefined && after > m.last ? 0 : after;
  return { last: m.last, notices: from === undefined ? [] : m.notices.filter((n) => n.id > from && Date.now() - n.at < 3 * DAY) };
}
/** The Android app turned it off. */
export const stopPolling = (userId: string, profileId: string) => change(userId, profileId, (m) => void delete m.polledAt);

// ---- What's out -----------------------------------------------------------------------------------

type Ep = { air_date?: string | null; season_number: number; episode_number: number; name?: string } | null | undefined;
interface Tv {
  networks?: { id: number }[];
  last_episode_to_air?: Ep;
  next_episode_to_air?: Ep;
}
interface Movie {
  release_date?: string;
  release_dates?: { results?: { iso_3166_1: string; release_dates: { type: number; release_date: string }[] }[] };
  'watch/providers'?: { results?: Record<string, { flatrate?: unknown[]; free?: unknown[]; ads?: unknown[] } | undefined> };
}

/** Netflix, Prime Video, Disney+, Apple TV+, Hulu, Paramount+ and Peacock put theirs up in the early hours. */
const STREAMERS = new Set([213, 1024, 2739, 2552, 453, 4330, 3353]);
/** When an episode can really be watched: its date is the American one, and most channels show it that evening. */
export const readyAt = (date: string, streamed: boolean) => Date.parse(`${date}T00:00:00Z`) + (streamed ? 8 : 27) * HOUR;

const looked = new Map<string, { at: number; data: Tv | Movie }>();
async function look<T extends Tv | Movie>(key: string, i: ListItem): Promise<T> {
  const k = `${i.type}:${i.tmdbId}`;
  const had = looked.get(k);
  if (had && Date.now() - had.at < FRESH) return had.data as T;
  const d = await tmdb.get<Tv & Movie>(key, `/${i.type}/${i.tmdbId}`, i.type === 'movie' ? { append_to_response: 'release_dates,watch/providers' } : {});
  // Only what's needed: there can be thousands.
  const data: Tv | Movie = i.type === 'tv' ? { networks: d.networks, last_episode_to_air: d.last_episode_to_air, next_episode_to_air: d.next_episode_to_air } : { release_date: d.release_date, release_dates: d.release_dates, 'watch/providers': d['watch/providers'] };
  looked.set(k, { at: Date.now(), data });
  return data as T;
}

type Found = Pick<Notice, 'kind' | 'body'>;

async function tvNews(key: string, i: ListItem, told: Told | undefined, seen: (s: number, e: number) => boolean): Promise<{ told: Told; found?: Found }> {
  const d = await look<Tv>(key, i);
  const streamed = !!d.networks?.some((n) => STREAMERS.has(n.id));
  const out = [d.next_episode_to_air, d.last_episode_to_air].find((e) => e && e.season_number > 0 && e.air_date && readyAt(e.air_date, streamed) <= Date.now());
  if (!out) return { told: told ?? {} };
  const [s, e] = [told?.s ?? 0, told?.e ?? 0];
  const now = { s: out.season_number, e: out.episode_number };
  if (!told) return { told: now };
  if (now.s < s || (now.s === s && now.e <= e)) return { told };
  // A whole season can come out at once, and TMDB names only one of them.
  const page = await tmdb.get<{ episodes?: NonNullable<Ep>[] }>(key, `/tv/${i.tmdbId}/season/${now.s}`);
  const eps = (page.episodes ?? []).filter((x) => x.air_date && readyAt(x.air_date, streamed) <= Date.now());
  now.e = Math.max(now.e, ...eps.map((x) => x.episode_number));
  if (Date.now() - readyAt(out.air_date!, streamed) > NEWS) return { told: now };
  const started = now.s > s;
  const fresh = eps.filter((x) => (started || x.episode_number > e) && !seen(now.s, x.episode_number));
  if (!fresh.length) return { told: now };
  const n = fresh.length;
  if (started) return { told: now, found: { kind: 'seasons', body: n > 1 ? `Season ${now.s} is out: ${n} episodes to watch` : `Season ${now.s} has started` } };
  if (n > 1) return { told: now, found: { kind: 'episodes', body: `${n} new episodes of season ${now.s}` } };
  const name = fresh[0].name && !/^episode \d+$/i.test(fresh[0].name) ? ` · ${fresh[0].name}` : '';
  return { told: now, found: { kind: 'episodes', body: `New episode: S${now.s} E${fresh[0].episode_number}${name}` } };
}

async function movieNews(key: string, i: ListItem, told: Told | undefined, region: string, seen: boolean): Promise<{ told: Told; found?: Found }> {
  const d = await look<Movie>(key, i);
  const today = new Date().toISOString().slice(0, 10);
  const first = (types: number[], country?: string) =>
    (d.release_dates?.results ?? [])
      .filter((r) => !country || r.iso_3166_1 === country)
      .flatMap((r) => r.release_dates.filter((x) => types.includes(x.type)).map((x) => x.release_date.slice(0, 10)))
      .sort()[0] as string | undefined;
  const news = (date: string | undefined, days: number) => !!date && Date.now() - Date.parse(date) < days * DAY;
  const here = d['watch/providers']?.results?.[region];
  const streaming = !!(here?.flatrate?.length || here?.free?.length || here?.ads?.length);
  // Anywhere counts, as on its page: that's when copies turn up.
  const digital = first([4, 5]);
  const theatres = first([2, 3], region);
  const now = { home: told?.home || streaming || (!!digital && digital <= today), cinema: told?.cinema || (!!theatres && theatres <= today) };
  if (!told || seen) return { told: now };
  if (now.home && !told.home && (news(digital, 14) || (streaming && news(d.release_date, 730)))) return { told: { home: true, cinema: true }, found: { kind: 'home', body: 'Out now to watch at home' } };
  if (now.cinema && !told.cinema && !now.home && news(theatres, 14)) return { told: now, found: { kind: 'cinema', body: 'In cinemas now' } };
  return { told: now };
}

// ---- Looking, and telling -------------------------------------------------------------------------

/** Anyone to tell: a browser that signed up and is still signed in, or an Android app that keeps asking. */
function wanted(userId: string, profileId: string, m: Mine | undefined) {
  return browsers(userId, profileId).length > 0 || (!!m?.polledAt && Date.now() - m.polledAt < QUIET);
}
function browsers(userId: string, profileId: string) {
  const live = liveDevices(userId);
  return getPushDevices(userId).filter((d) => d.profileId === profileId && !!d.device && live.has(d.device));
}

async function checkProfile(userId: string, profileId: string) {
  const had = load()[keyOf(userId, profileId)];
  if (!wanted(userId, profileId, had)) {
    // What comes out while nobody's told isn't news once it's turned on again.
    if (had && Object.keys(had.told).length) change(userId, profileId, (m) => void (m.told = {}));
    return;
  }
  const key = serviceFor(userId, profileId, 'tmdb')?.apiKey;
  if (!key) return;
  const w = getWatchState(userId, profileId);
  const kids = getProfiles(userId).find((p) => p.id === profileId)?.kids;
  const hidden = kids ? hiddenKeys(userId, profileId) : new Set<string>();
  const list = w.list.filter((i) => !hidden.has(`${i.type}:${i.tmdbId}`));
  const m = mine(userId, profileId);
  const told: Record<string, Told> = {};
  const found: Omit<Notice, 'id' | 'at'>[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < list.length) {
        const i = list[next++];
        const k = `${i.type}:${i.tmdbId}`;
        try {
          const r = i.type === 'tv' ? await tvNews(key, i, m.told[k], (s, e) => !!w.progress[`tv:${i.tmdbId}:${s}:${e}`]?.watched) : await movieNews(key, i, m.told[k], m.region, !!w.progress[k]?.watched);
          told[k] = r.told;
          if (r.found && m.prefs[r.found.kind]) found.push({ ...r.found, title: i.title, type: i.type, tmdbId: i.tmdbId, ...(i.poster ? { poster: i.poster } : {}) });
        } catch {
          // Next time. What it was told stays as it was.
          if (m.told[k]) told[k] = m.told[k];
        }
      }
    })
  );
  // Gone while this was looking, or turned off.
  if (!getProfiles(userId).some((p) => p.id === profileId)) return;
  if (!found.length && JSON.stringify(told) === JSON.stringify(m.told)) return;
  const added: Notice[] = [];
  change(userId, profileId, (x) => {
    x.told = told;
    for (const f of found) added.push({ ...f, id: ++x.last, at: Date.now() });
    x.notices = [...x.notices, ...added].slice(-KEEP);
  });
  const some = added.slice(0, added.length > BURST ? BURST - 1 : BURST);
  for (const n of some) await push(userId, profileId, { title: n.title, body: n.body, url: `/discover/${n.type}/${n.tmdbId}`, icon: n.poster ? `https://image.tmdb.org/t/p/w185${n.poster}` : undefined, tag: `${n.type}:${n.tmdbId}` });
  if (added.length > some.length) await push(userId, profileId, { title: `${added.length - some.length} more new things in your list`, body: added.slice(some.length).map((n) => n.title).join(', ').slice(0, 200), url: '/library', tag: `more:${profileId}` });
}

let busy = false;
export async function checkNotices() {
  if (busy) return;
  busy = true;
  try {
    for (const u of getUsers()) for (const p of getProfiles(u.id)) await checkProfile(u.id, p.id);
    for (const [k, v] of looked) if (Date.now() - v.at > 2 * DAY) looked.delete(k);
  } catch (e) {
    console.error('[notices]', e instanceof Error ? e.message : e);
  } finally {
    busy = false;
  }
}
export function startNotices() {
  setTimeout(() => void checkNotices(), Math.min(EVERY, 60_000)).unref();
  setInterval(() => void checkNotices(), EVERY).unref();
}

// ---- Browsers -------------------------------------------------------------------------------------

/** The browser makers' own push services. An address anywhere else would have this server call it. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
export interface Subscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}
export function cleanSubscription(v: unknown): Subscription | undefined {
  const s = v as Partial<Subscription> | undefined;
  const ok = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{10,200}=*$/.test(x);
  if (typeof s?.endpoint !== 'string' || s.endpoint.length > 1000 || !ok(s.keys?.p256dh) || !ok(s.keys?.auth)) return undefined;
  try {
    const u = new URL(s.endpoint);
    if (u.protocol !== 'https:' || u.port || u.username || !PUSH_HOSTS.some((h) => h.test(u.hostname))) return undefined;
  } catch {
    return undefined;
  }
  return { endpoint: s.endpoint, keys: { p256dh: s.keys!.p256dh, auth: s.keys!.auth } };
}
export const pushKey = () => getOrCreateVapidKeys().publicKey;
export const addBrowser = (userId: string, profileId: string, device: string, subscription: Subscription) => registerPushDevice(userId, { subscription, profileId, device });

type Message = { title: string; body: string; url: string; icon?: string; tag?: string };
/** Whose list it's from, for a browser that gets more than one profile's. Its worker puts two names on one (public/notification-sw.js). */
function named(userId: string, profileId: string, endpoint: string, m: Message) {
  const here = new Set(getPushDevices(userId).filter((d) => d.subscription.endpoint === endpoint).map((d) => d.profileId));
  const who = here.size > 1 && m.tag !== 'test' && getProfiles(userId).find((p) => p.id === profileId)?.name;
  return who ? { ...m, body: `${who} · ${m.body}`, who, text: m.body } : m;
}
/** Sealed for that one browser: Apple, Google and Mozilla only pass it on. Says how many it went to. */
async function push(userId: string, profileId: string, m: Message, only?: string): Promise<number> {
  const keys = getOrCreateVapidKeys();
  let sent = 0;
  for (const d of browsers(userId, profileId)) {
    if (only && d.subscription.endpoint !== only) continue;
    try {
      await webpush.sendNotification(d.subscription, JSON.stringify(named(userId, profileId, d.subscription.endpoint, m)), { vapidDetails: { subject: 'https://github.com/jaso1000/WalkerFlix', publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 2 * 86400, timeout: 15_000 });
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      // It was turned off there, or the browser is gone.
      if (status === 404 || status === 410) removePushDevice(userId, d.subscription.endpoint);
      else console.error('[notices] push failed', status ?? '');
    }
  }
  return sent;
}
export const pushTest = (userId: string, profileId: string, endpoint: string) => push(userId, profileId, { title: 'WalkerFlix', body: 'Notifications are working on this device.', url: '/settings/notifications', tag: 'test' }, endpoint);
