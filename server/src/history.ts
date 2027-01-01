// Who watched what, when and on what (Settings > Watch Stats, admin only): one short record per
// viewing, for every account and profile.
//
// The player already saves its position every few seconds (/api/watch/:profile/ops), and those saves
// are read here as they arrive: the first starts a viewing, the rest extend it, and half an hour
// without one ends it. Each says how long that player has really been playing (`played`, for the
// sitting `play`). Apps from before 0.3.39 don't, and for them it's worked out from the positions. Finished viewings are appended
// to one encrypted file, a line each (under 1 KB), and kept for good.
import fs from 'fs';
import path from 'path';
import { detailsOf, playerOf, report } from './nowPlaying';
import { getProfiles, getUsers, openFromDisk, sealForDisk, STORE_DIR, writeFileAtomic } from './store';
import type { WatchOp } from './watchStore';

export interface Viewing {
  user: string;
  profile: string;
  /** The profile's name at the time, for when it's been deleted since. */
  name: string;
  type: 'movie' | 'tv';
  id: number;
  title: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  poster?: string;
  start: number;
  end: number;
  /** Seconds actually played: pauses and skips don't count. */
  played: number;
  /** The player's own name for the sitting, and how much of it is counted up to here. */
  play?: string;
  upto?: number;
  /** How far in it got, and the length, in seconds. */
  position: number;
  duration: number;
  finished: boolean;
  device: string;
  /** Came in over the internet rather than from the home network. */
  away: boolean;
  quality?: string;
}
export interface Source {
  device: string;
  away: boolean;
}

const IDLE_MS = 30 * 60_000;
/** Saves come every 10 s or so; pausing sends one and then nothing. */
const NOW_MS = 45_000;
const MIN_PLAYED = 60;
const FILE = () => path.join(STORE_DIR, 'history.enc.jsonl');

let rows: Viewing[] | null = null;
interface Live extends Viewing {
  /** Where it was at the last save. */
  at: number;
}
const live = new Map<string, Live>();
/** `user|sitting` -> seconds of it already counted, so nothing is counted twice (sent again, or partly offline). */
const counted = new Map<string, number>();
/** What a save adds, by the player's own count. */
function fresh(user: string, play: string, total: number): number {
  const k = `${user}|${play}`;
  const had = counted.get(k) ?? load().reduce((n, r) => (r.play === play && r.user === user ? Math.max(n, r.upto ?? 0) : n), 0);
  counted.delete(k);
  counted.set(k, Math.max(had, total));
  if (counted.size > 500) counted.delete(counted.keys().next().value!);
  return Math.max(0, total - had);
}

function load(): Viewing[] {
  if (rows) return rows;
  rows = [];
  if (!fs.existsSync(FILE())) return rows;
  const raw = fs.readFileSync(FILE(), 'utf8');
  let bad = 0;
  for (const line of raw.split('\n')) {
    if (!line) continue;
    try {
      rows.push(JSON.parse(openFromDisk(line)) as Viewing);
    } catch {
      bad++;
    }
  }
  if (bad) console.error(`[history] ${bad} unreadable lines skipped`);
  // Cut off mid-write: the next record mustn't be joined to it.
  if (raw && !raw.endsWith('\n')) fs.appendFileSync(FILE(), '\n');
  return rows;
}

const lineOf = (v: Viewing) => `${sealForDisk(JSON.stringify(v))}\n`;
const rewrite = (all: Viewing[]) => writeFileAtomic(FILE(), all.map(lineOf).join(''));

function finish(l: Live) {
  if (l.played < MIN_PLAYED) return;
  const { at: _at, ...v } = l;
  const all = load();
  all.push(v);
  try {
    fs.appendFileSync(FILE(), lineOf(v), { mode: 0o600 });
  } catch (e) {
    console.error('[history] could not save a viewing', e);
  }
}

function sweep(now = Date.now(), all = false) {
  for (const [k, l] of live) {
    if (!all && now - l.end < IDLE_MS) continue;
    live.delete(k);
    finish(l);
  }
}
setInterval(() => sweep(), 60_000).unref();

/** Saves viewings still going (on shutdown). */
export const flushHistory = () => sweep(Date.now(), true);

/** The file is another one now (backup.ts). */
export function forgetHistory() {
  rows = null;
  live.clear();
  counted.clear();
}

/** Is anyone in the middle of something? */
export const watchingNow = () => [...live.values()].some((l) => Date.now() - l.end < NOW_MS);

const text = (v: unknown, max: number) => (typeof v === 'string' && v ? v.slice(0, max) : undefined);
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function qualityOf(release: unknown): string | undefined {
  const t = (release as { title?: unknown } | null)?.title;
  if (typeof t !== 'string') return undefined;
  const m = t.match(/\b(2160|1080|720|576|480)[pi]\b/i)?.[1] ?? (/\b(4k|uhd)\b/i.test(t) ? '2160' : undefined);
  return m && (m === '2160' ? '4K' : `${m}p`);
}

/** Reads a batch of changes for signs of playback. `now` is for tests. */
export function noteOps(userId: string, profileId: string, ops: WatchOp[], from: Source, now = Date.now()) {
  const setsOf = (late: boolean) =>
    ops.flatMap((o) => (o?.op === 'progress-set' && (typeof o.late === 'number') === late && o.value && typeof o.value === 'object' ? [{ ...(o.value as Record<string, unknown>), play: o.play, played: o.played } as Record<string, unknown>] : []));
  // Watched offline (a download) and sent afterwards: any number of titles, each at the time it says.
  for (const v of setsOf(true).sort((a, b) => (number(a.updatedAt) ?? 0) - (number(b.updatedAt) ?? 0))) {
    const at = Math.min(now, number(v.updatedAt) ?? now);
    note(userId, profileId, v, from, at, at, true);
  }
  const sets = setsOf(false);
  // One player plays one thing, or two as it moves on to the next episode. More is a list being uploaded.
  if (!sets.length || new Set(sets.map((v) => `${v.type}:${v.tmdbId}:${v.season}:${v.episode}`)).size > 2) return;
  // By the device's own clock, which may be wrong, so only the gaps between saves are used.
  const newest = Math.max(...sets.map((v) => number(v.updatedAt) ?? 0));
  for (const v of sets) note(userId, profileId, v, from, Math.min(now, now - (newest - (number(v.updatedAt) ?? newest))), now);
}

/** Which viewing it is, while it's going. */
const keyOf = (userId: string, profileId: string, v: Record<string, unknown>, device: string, late = false) =>
  [userId, profileId, v.type, v.tmdbId, v.season, v.episode, device, late ? 'late' : ''].join('|');

/** A player's own stats, for "Watching now". Says how many ms until the next one is wanted. */
export const noteReport = (userId: string, profileId: string, body: Record<string, unknown>, from: Source, device: string, ip: string) =>
  report(keyOf(userId, profileId, body, from.device), { user: userId, device, ip }, body);

/** One saved position, from `at`: starts a viewing or carries one on. */
function note(userId: string, profileId: string, v: Record<string, unknown>, from: Source, at: number, now: number, late = false) {
  const id = number(v.tmdbId);
  const title = text(v.title, 300);
  if (!id || !title || (v.type !== 'movie' && v.type !== 'tv')) return;
  const key = keyOf(userId, profileId, v, from.device, late);
  const watched = v.watched === true;
  const duration = number(v.duration) ?? 0;
  // The TV and phone apps send 0 once it counts as watched.
  const position = Math.max(0, number(v.position) ?? 0);
  const play = text(v.play, 20);
  const total = number(v.played);
  /** Undefined for an older app. */
  const said = play && total !== undefined ? fresh(userId, play, Math.min(Math.max(0, total), 86_400)) : undefined;
  let l = live.get(key);
  if (l && now - l.end >= IDLE_MS) {
    live.delete(key);
    finish(l);
    l = undefined;
  }
  if (!l) {
    // Marking something watched looks like this too, but has no position or no release.
    if (said === undefined ? !position || !v.release || !duration : !said) return;
    // Sent twice, because the first answer got lost.
    if (said === undefined && late && load().some((r) => r.user === userId && r.profile === profileId && r.type === v.type && r.id === id && r.season === number(v.season) && r.episode === number(v.episode) && r.device === from.device && r.start <= at && at <= r.end)) return;
    // Nothing is saved in the first minute, so a first save just after it means it began at the beginning.
    const lead = said ?? (position <= 75 ? position : 0);
    const profile = getProfiles(userId).find((p) => p.id === profileId);
    live.set(key, {
      user: userId, profile: profileId, name: profile?.name ?? 'Profile', type: v.type, id, title,
      season: v.type === 'tv' ? number(v.season) : undefined, episode: v.type === 'tv' ? number(v.episode) : undefined, episodeTitle: text(v.episodeTitle, 200),
      poster: text(v.poster, 300), start: at - lead * 1000, end: at, played: lead, play, upto: total, position, duration, finished: watched, device: from.device, away: from.away, quality: qualityOf(v.release), at: position,
    });
    return;
  }
  const gap = Math.max(0, (at - l.end) / 1000);
  const moved = position - l.at;
  // Played for as long as it moved on. After a jump (or in the credits, where there's no position) it's
  // the time since the last save, which is never more than a few seconds while playing.
  if (said !== undefined) {
    l.played += said;
    l.play = play;
    l.upto = total;
  }
  // Saves come every 10 s while it plays, so after a longer gap it was paused, and may have been moved on.
  else if (!late && gap > 25) l.played += Math.min(Math.max(0, moved), 12);
  else if (position && moved >= 0 && moved <= gap + 5) l.played += Math.min(moved, gap);
  else l.played += Math.min(gap, 12);
  l.end = Math.max(l.end, at);
  if (position) l.at = l.position = position;
  if (duration) l.duration = duration;
  l.finished = watched || l.finished;
  l.away = from.away;
  l.quality = qualityOf(v.release) ?? l.quality;
}

/** Removes an account's viewings along with the account. */
export function deleteHistoryUser(userId: string) {
  for (const [k, l] of live) if (l.user === userId) live.delete(k);
  const all = load();
  if (!all.some((v) => v.user === userId)) return;
  rows = all.filter((v) => v.user !== userId);
  rewrite(rows);
}

// --- What the page shows -------------------------------------------------------------------------

export interface StatsQuery {
  /** 0 = everything kept. */
  days: number;
  /** `user|profile`, `user` for a whole account, or everyone. */
  who?: string;
  /** Words from a title or episode name, or an episode like S2E3. */
  search?: string;
  /** One day (days since 1970, by the viewer's clock) instead of the last `days`. */
  day?: number;
  /** The viewer's minutes ahead of UTC, for days and hours. */
  tz: number;
  /** Viewings started before this, for the next page of the history. */
  before?: number;
  limit: number;
}

const DAY = 86_400_000;
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const two = (n = 0) => String(n).padStart(2, '0');
/** What a search looks through. */
const wordsOf = (v: Viewing) => plain(`${v.title} ${v.episodeTitle ?? ''}${v.type === 'tv' ? ` s${v.season}e${v.episode} s${two(v.season)}e${two(v.episode)} season ${v.season}` : ''}`);

const whoOf = (v: Pick<Viewing, 'user' | 'profile'>) => `${v.user}|${v.profile}`;
/** Names people as they're called now, with the account when there's more than one. */
function namer() {
  const accounts = getUsers();
  const named = new Map(accounts.flatMap((u) => getProfiles(u.id).map((p) => [`${u.id}|${p.id}` as string, { name: p.name, account: u.username }] as const)));
  return (v: Pick<Viewing, 'user' | 'profile'> & { name?: string }) => {
    const p = named.get(whoOf(v));
    const name = p?.name ?? v.name ?? 'Profile';
    return accounts.length > 1 ? `${name} (${p?.account ?? accounts.find((u) => u.id === v.user)?.username ?? 'deleted'})` : name;
  };
}

const show = (v: Viewing, who: string) => ({
  who, type: v.type, id: v.id, title: v.title, season: v.season, episode: v.episode, episodeTitle: v.episodeTitle, poster: v.poster,
  start: v.start, end: v.end, played: Math.round(v.played), percent: v.finished ? 100 : v.duration ? Math.min(99, Math.round((v.position / v.duration) * 100)) : 0,
  finished: v.finished, device: v.device, away: v.away, quality: v.quality,
});

/** Who's watching at this moment, with all their players say about it. `showIp`: for the admin. */
export function watchingList(showIp: boolean, now = Date.now()) {
  const nameOf = namer();
  return [...live]
    .map(([key, l]) => ({ key, l, d: detailsOf(key, showIp, now) }))
    // Paused saves nothing, but its player still reports.
    .filter(({ l, d }) => (d ? d.state !== 'closed' : now - l.end < NOW_MS))
    .sort((a, b) => b.l.start - a.l.start)
    .map(({ key, l, d }) => {
      const duration = d?.duration || l.duration;
      const position = d ? Math.min(d.position, duration || d.position) : l.position;
      return {
        ...show(l, nameOf(l)), key, position: Math.round(position), duration: Math.round(duration),
        ...(d && !l.finished && duration ? { percent: Math.min(99, Math.round((position / duration) * 100)) } : {}),
        state: d?.state, details: d?.rows,
      };
    });
}

/** What each signed-in device is playing. */
export function playingOn(now = Date.now()) {
  const on = new Map<string, string>();
  for (const [key, l] of live) {
    const device = playerOf(key, now);
    if (device) on.set(device, l.type === 'tv' ? `${l.title} S${l.season} E${l.episode}` : l.title);
  }
  return on;
}

export function stats(q: StatsQuery, now = Date.now(), showIp = false) {
  const nameOf = namer();
  const current = [...live.values()];
  const kept = load();
  const everyone = [...kept, ...current.filter((l) => l.played >= MIN_PLAYED)];
  // Everyone, whether or not they've watched anything yet, and any deleted ones that have.
  const people = new Map<string, string>(getUsers().flatMap((u) => getProfiles(u.id).map((p) => [`${u.id}|${p.id}`, nameOf({ user: u.id, profile: p.id })] as const)));
  for (const v of everyone) people.set(whoOf(v), nameOf(v));

  // "7 days" is today and the six before it, by the viewer's clock.
  const local = (t: number) => t + q.tz * 60_000;
  const since = q.days ? (Math.floor(local(now) / DAY) - q.days + 1) * DAY - q.tz * 60_000 : 0;
  const dayOf = (v: Viewing) => Math.floor(local(v.start) / DAY);
  const terms = plain(q.search ?? '').split(/\s+/).filter(Boolean);
  const account = q.who && !q.who.includes('|') ? q.who : undefined;
  const found = everyone.filter((v) => (!q.who || (account ? v.user === account : whoOf(v) === q.who)) && (!terms.length || ((w) => terms.every((t) => w.includes(t)))(wordsOf(v))));
  const mine = found.filter((v) => (q.day !== undefined ? dayOf(v) === q.day : v.start >= since)).sort((a, b) => b.start - a.start);
  // Every day with something in it, to pick from.
  const byDay = new Map<number, number>();
  for (const v of found) byDay.set(dayOf(v), (byDay.get(dayOf(v)) ?? 0) + 1);

  interface Group { key: string; name: string; seconds: number; plays: number; finished: number; who: Set<string>; last: number; v: Viewing }
  const group = (list: Viewing[], key: (v: Viewing) => string, name: (v: Viewing) => string) => {
    const m = new Map<string, Group>();
    for (const v of list) {
      const k = key(v);
      // Newest first, so the first one seen has the latest name and poster.
      const g = m.get(k) ?? { key: k, name: name(v), seconds: 0, plays: 0, finished: 0, who: new Set<string>(), last: v.start, v };
      g.seconds += v.played;
      g.plays++;
      if (v.finished) g.finished++;
      g.who.add(whoOf(v));
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.seconds - a.seconds);
  };
  const row = (g: Group) => ({ key: g.key, name: g.name, seconds: Math.round(g.seconds), plays: g.plays, finished: g.finished, people: g.who.size, last: g.last });
  const titles = (type: Viewing['type']) =>
    group(mine.filter((v) => v.type === type), (v) => `${v.type}:${v.id}`, (v) => v.title).slice(0, 5).map((g) => ({ ...row(g), type, id: g.v.id, poster: g.v.poster }));

  // Accounts, each with its profiles. Everyone is in both lists, used or not, so nobody seems to be missing.
  const accounts = getUsers().map((u) => {
    const now = new Map(getProfiles(u.id).map((p) => [`${u.id}|${p.id}`, p.name]));
    for (const v of everyone) if (v.user === u.id && !now.has(whoOf(v))) now.set(whoOf(v), v.name);
    return { key: u.id, name: u.username, people: [...now].map(([key, name]) => ({ key, name })) };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const withIdle = (used: ReturnType<typeof row>[], all: { key: string; name: string }[]) =>
    [...all.map((a) => ({ ...(used.find((x) => x.key === a.key) ?? { key: a.key, seconds: 0, plays: 0, finished: 0, people: 0, last: 0 }), name: a.name }))].sort((a, b) => b.seconds - a.seconds);
  const only = accounts.find((a) => a.key === account);

  const days = Math.min(q.days || 30, 90);
  const today = Math.floor(local(now) / DAY);
  const daily = Array<number>(days).fill(0);
  const weekday = Array<number>(7).fill(0); // from Monday
  const hour = Array<number>(24).fill(0);
  for (const v of mine) {
    const t = local(v.start);
    const d = Math.floor(t / DAY);
    if (today - d < days && d <= today) daily[days - 1 - (today - d)] += v.played;
    weekday[(d + 3) % 7] += v.played; // 1 January 1970 was a Thursday
    hour[Math.floor((t % DAY) / 3_600_000)] += v.played;
  }
  const round = (a: number[]) => a.map(Math.round);

  // The most going at once, and when.
  const edges = mine.flatMap((v) => [[v.start, 1], [Math.max(v.end, v.start + 1), -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let going = 0;
  const peak = { streams: 0, at: 0 };
  for (const [t, by] of edges) if ((going += by) > peak.streams) Object.assign(peak, { streams: going, at: t });

  const page = mine.filter((v) => !q.before || v.start < q.before);
  const bytes = fs.existsSync(FILE()) ? fs.statSync(FILE()).size : 0;
  return {
    now: watchingList(showIp, now),
    people: [...people].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name)),
    dates: [...byDay].sort((a, b) => b[0] - a[0]).slice(0, 400).map(([d, n]) => ({ day: d, plays: n })),
    total: { plays: mine.length, seconds: Math.round(mine.reduce((n, v) => n + v.played, 0)), away: mine.filter((v) => v.away).length },
    movies: titles('movie'),
    shows: titles('tv'),
    accounts,
    /** How much each account watched. Nothing to compare with only one, or when looking at one. */
    byAccount: q.who || accounts.length < 2 ? [] : withIdle(group(mine, (v) => v.user, (v) => v.user).map(row), accounts),
    active: only ? withIdle(group(mine, whoOf, nameOf).map(row), only.people) : group(mine, whoOf, nameOf).slice(0, 10).map(row),
    devices: group(mine, (v) => v.device, (v) => v.device).slice(0, 5).map(row),
    peak,
    // Neither says anything about a single day.
    daily: q.day === undefined ? round(daily) : [],
    weekday: q.day === undefined ? round(weekday) : [],
    hour: round(hour),
    history: page.slice(0, q.limit).map((v) => show(v, nameOf(v))),
    more: page.length > q.limit,
    // `max` is only for apps from before 0.3.51, which need it to be there.
    storage: { viewings: kept.length, bytes, max: 0, since: kept.length ? kept.reduce((n, v) => Math.min(n, v.start), now) : null },
  };
}

/** What to call the device behind a request: the apps say, browsers are recognised. */
export function deviceName(header: string | undefined, agent = ''): string {
  const named = header?.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 60);
  if (named) return named;
  if (/okhttp/i.test(agent)) return 'Android app';
  if (/Web0S/i.test(agent)) return 'LG TV';
  if (/Tizen/i.test(agent) && /TV/i.test(agent)) return 'Samsung TV';
  const browser = /Edg/.test(agent) ? 'Edge' : /OPR\//.test(agent) ? 'Opera' : /SamsungBrowser/.test(agent) ? 'Samsung Internet' : /Firefox|FxiOS/.test(agent) ? 'Firefox' : /Chrome|CriOS/.test(agent) ? 'Chrome' : /Safari/.test(agent) ? 'Safari' : 'Web';
  const on = /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /CrOS/.test(agent) ? 'Chromebook' : /Mac OS X/.test(agent) ? 'Mac' : /Linux/.test(agent) ? 'Linux' : '';
  return on ? `${browser} on ${on}` : browser;
}

export const isHomeAddress = (ip = '') => /^(::ffff:)?(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$|^f[cd][0-9a-f]{2}:|^fe80:/i.test(ip);
