// Franchises: what the apps need to draw the watch orders in franchiseData.ts. Artwork, dates and episode
// counts come from TMDB and are kept on disk, so the pages open at once: what's there is sent, and
// anything getting old is looked up again behind it. What you've watched is worked out by the apps.
import fs from 'fs';
import path from 'path';
import { Franchise, FRANCHISES } from './franchiseData';
import { tmdb } from './services/tmdbClient';
import { STORE_DIR, writeFileAtomic } from './store';

type Kind = 'movie' | 'tv';
interface Title {
  key: string;
  type: Kind;
  id: number;
  name: string;
  year: number;
}
interface Item {
  title: Title;
  seasons?: number[];
  /** Part of that one season: from this episode, to this one (or its end). */
  from?: number;
  to?: number;
}

/** 'Loki S2', 'Discovery S3-5', 'Arrow S3E1-8', 'Arrow S5E8' or 'Arrow S3E9-' (to the end): a name, and which seasons or episodes. */
export function readItem(f: Franchise, text: string): Item | null {
  const whole = titleOf(f, text);
  if (whole) return { title: whole };
  const e = /^(.*) S(\d+)E(\d+)(-(\d+)?)?$/.exec(text);
  if (e) {
    const show = titleOf(f, e[1]);
    const from = Number(e[3]);
    const to = e[5] ? Number(e[5]) : e[4] ? undefined : from;
    return show?.type !== 'tv' || from < 1 || (to && to < from) ? null : { title: show, seasons: [Number(e[2])], from, to };
  }
  const m = /^(.*) S(\d+)(?:-(\d+))?$/.exec(text);
  const title = m && titleOf(f, m[1]);
  if (!m || !title || title.type !== 'tv') return null;
  const from = Number(m[2]);
  const to = Number(m[3] ?? from);
  return to < from ? null : { title, seasons: Array.from({ length: to - from + 1 }, (_, i) => from + i) };
}
function titleOf(f: Franchise, name: string): Title | null {
  const m = Object.hasOwn(f.titles, name) ? /^([mt])(\d+) (\d{4})$/.exec(f.titles[name]) : null;
  if (!m) return null;
  const type = m[1] === 'm' ? 'movie' : 'tv';
  return { key: `${type}:${m[2]}`, type, id: Number(m[2]), name: name.replace(/ \((film|\d{4})\)$/, ''), year: Number(m[3]) };
}
const overlaps = (a: Item, b: Item) =>
  a.title.key === b.title.key &&
  (!a.seasons || !b.seasons || a.seasons.some((s) => b.seasons!.includes(s))) &&
  (a.from ?? 1) <= (b.to ?? Infinity) &&
  (b.from ?? 1) <= (a.to ?? Infinity);
const split = (s: string) => s.split(' | ');

/** Mistakes in the lists: names that aren't there, repeats, titles no order uses. */
export function checkFranchises(all: Franchise[] = FRANCHISES): string[] {
  const wrong: string[] = [];
  const ids = new Set<string>();
  for (const f of all) {
    if (ids.has(f.id)) wrong.push(`${f.id}: used twice`);
    ids.add(f.id);
    if (!titleOf(f, f.art)) wrong.push(`${f.id}: no title called ${f.art} for its artwork`);
    const used = new Set<string>();
    for (const o of f.orders) {
      const had: Item[] = [];
      for (const [chapter, list] of Object.entries(o.chapters)) {
        for (const text of split(list)) {
          const item = readItem(f, text);
          if (!item) {
            wrong.push(`${f.id}, ${o.id}, ${chapter}: ${text}?`);
            continue;
          }
          used.add(item.title.key);
          if (had.some((h) => overlaps(h, item))) wrong.push(`${f.id}, ${o.id}: ${text} is there twice`);
          had.push(item);
        }
      }
    }
    for (const n of Object.keys(f.titles)) {
      const t = titleOf(f, n);
      if (!t) wrong.push(`${f.id}: ${n} isn’t written properly`);
      else if (!used.has(t.key)) wrong.push(`${f.id}: ${n} isn’t in any order`);
    }
  }
  return wrong;
}

// ---- What TMDB says about each title ----

export interface Facts {
  at: number;
  title: string;
  poster?: string;
  backdrop?: string;
  runtime?: number;
  /** TMDB's own date: first shown anywhere, or a show's first episode. */
  date?: string;
  /** Films: first day in theatres, by country, and first day to watch at home anywhere. */
  theatres?: Record<string, string>;
  home?: string;
  imdb?: string;
  tvdb?: number;
  /** Shows: number, episodes, episodes out so far, first episode. */
  seasons?: { n: number; count: number; aired: number; air?: string }[];
  certs: Record<string, string[]>;
  /** Animation, family or kids. */
  family?: boolean;
}

interface TmdbTitle {
  title?: string;
  name?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  runtime?: number | null;
  release_date?: string;
  first_air_date?: string;
  genres?: { id: number }[];
  external_ids?: { imdb_id?: string | null; tvdb_id?: number | null };
  release_dates?: { results: { iso_3166_1: string; release_dates: { type: number; release_date: string; certification: string }[] }[] };
  content_ratings?: { results: { iso_3166_1: string; rating: string }[] };
  seasons?: { season_number: number; episode_count: number; air_date?: string | null }[];
  last_episode_to_air?: { season_number: number; episode_number: number } | null;
}
const RATED_IN = ['US', 'GB', 'AU', 'NZ']; // the countries the apps' kids rules know
const FAMILY = [16, 10751, 10762];

export function factsFrom(type: Kind, d: TmdbTitle, at = Date.now()): Facts {
  const f: Facts = {
    at,
    title: d.title ?? d.name ?? '',
    poster: d.poster_path ?? undefined,
    backdrop: d.backdrop_path ?? undefined,
    runtime: d.runtime || undefined,
    date: d.release_date || d.first_air_date || undefined,
    imdb: d.external_ids?.imdb_id || undefined,
    tvdb: d.external_ids?.tvdb_id || undefined,
    certs: {},
    family: d.genres?.some((g) => FAMILY.includes(g.id)) || undefined,
  };
  const cert = (country: string, c: string) => {
    if (c && RATED_IN.includes(country)) (f.certs[country] ??= []).push(c);
  };
  if (type === 'tv') {
    for (const r of d.content_ratings?.results ?? []) cert(r.iso_3166_1, r.rating);
    const last = d.last_episode_to_air;
    f.seasons = (d.seasons ?? [])
      .filter((s) => s.season_number > 0)
      .sort((a, b) => a.season_number - b.season_number)
      .map((s) => ({
        n: s.season_number,
        count: s.episode_count,
        aired: !last || s.season_number > last.season_number ? 0 : s.season_number < last.season_number ? s.episode_count : Math.min(last.episode_number, s.episode_count),
        air: s.air_date || undefined,
      }));
    return f;
  }
  const theatres: Record<string, string> = {};
  for (const r of d.release_dates?.results ?? []) {
    for (const x of r.release_dates) {
      const day = x.release_date.slice(0, 10);
      cert(r.iso_3166_1, x.certification);
      // 2/3 in theatres, 4 digital, 5 disc, 6 on TV.
      if ((x.type === 2 || x.type === 3) && !(theatres[r.iso_3166_1] <= day)) theatres[r.iso_3166_1] = day;
      if (x.type >= 4 && !(f.home! <= day)) f.home = day;
    }
  }
  f.theatres = theatres;
  return f;
}

const FILE = () => path.join(STORE_DIR, 'franchises.json');
const FRESH_MS = 24 * 3600_000;
const SOON_MS = 6 * 3600_000;
const AT_ONCE = 8;
let facts: Record<string, Facts> | undefined;
let running: Promise<void> | undefined;
/** A lookup that failed isn't tried again straight away. */
let triedAt = 0;

function known(): Record<string, Facts> {
  if (!facts) {
    try {
      facts = JSON.parse(fs.readFileSync(FILE(), 'utf8')) as Record<string, Facts>;
    } catch {
      facts = {};
    }
  }
  return facts;
}

const everyTitle = (): Title[] => {
  const all = new Map<string, Title>();
  for (const f of FRANCHISES) for (const n of Object.keys(f.titles)) { const t = titleOf(f, n); if (t) all.set(t.key, t); }
  return [...all.values()];
};

/** Not settled yet (still to come out, or new episodes about): looked up more often. */
const moving = (t: Title, f: Facts) => (t.type === 'tv' ? !!f.seasons?.some((s) => s.aired < s.count) : !f.home) && t.year >= new Date().getFullYear() - 1;

/** Looks up whatever is missing or old. One sweep at a time, however many ask. */
function refresh(apiKey: string): Promise<void> {
  if (running) return running;
  const have = known();
  const now = Date.now();
  const due = everyTitle().filter((t) => {
    const f = have[t.key];
    return !f || now - f.at > (moving(t, f) ? SOON_MS : FRESH_MS);
  });
  if (!due.length || now - triedAt < 60_000) return Promise.resolve();
  triedAt = now;
  let next = 0;
  let got = 0;
  const worker = async () => {
    while (next < due.length) {
      const t = due[next++];
      try {
        const extra = t.type === 'movie' ? 'release_dates,external_ids' : 'content_ratings,external_ids';
        have[t.key] = factsFrom(t.type, await tmdb.get<TmdbTitle>(apiKey, `/${t.type}/${t.id}`, { append_to_response: extra }));
        got++;
      } catch {
        // What was known before still does; tried again another time.
      }
    }
  };
  running = Promise.all(Array.from({ length: Math.min(AT_ONCE, due.length) }, worker))
    .then(() => {
      if (got === due.length) triedAt = 0;
      if (got) writeFileAtomic(FILE(), JSON.stringify(have));
    })
    .catch(() => undefined) // a full disk: it's still in memory
    .finally(() => { running = undefined; });
  return running;
}

// ---- What the apps get ----

export type State = 'out' | 'theatres' | 'soon' | 'unknown';
/** Older than this with no date for watching at home, TMDB is just missing one (as in the apps' cinema notice). */
const RECENT_DAYS = 270;

/** Whether a film, or these seasons of a show, can be watched yet, and the day that matters if not. */
export function stateOf(t: Pick<Title, 'type' | 'year'>, f: Facts | undefined, region: string, today: string, seasons?: number[], from = 1): { state: State; date?: string } {
  if (!f) return { state: t.year < Number(today.slice(0, 4)) ? 'out' : 'unknown' };
  if (t.type === 'tv') {
    const mine = (f.seasons ?? []).filter((s) => !seasons || seasons.includes(s.n));
    if (mine.some((s) => s.aired >= from)) return { state: 'out' };
    if (from > 1) return { state: 'unknown' }; // only a season's first day is known
    const starts = mine.map((s) => s.air).filter((d): d is string => !!d).sort()[0] ?? (seasons && !seasons.includes(1) ? undefined : f.date);
    return starts && starts >= today ? { state: 'soon', date: starts } : { state: 'unknown' };
  }
  if (f.home && f.home <= today) return { state: 'out' };
  const first = Object.values(f.theatres ?? {}).sort()[0];
  const long = new Date(Date.parse(today) - RECENT_DAYS * 86_400_000).toISOString().slice(0, 10);
  if (!f.home && !first) return !f.date ? { state: 'unknown' } : f.date > today ? { state: 'soon', date: f.date } : { state: 'out' };
  if (first && first <= today) return !f.home && first < long ? { state: 'out' } : { state: 'theatres', date: f.home };
  return { state: 'soon', date: f.theatres?.[region] ?? first ?? f.home };
}

const range = (s: number[]) => (s.length === 1 ? `Season ${s[0]}` : `Seasons ${s[0]}–${s[s.length - 1]}`);

/** "Season 2", "Seasons 3–5", "S3 E1–8" or "S5 E8". */
function partOf(i: Item, f: Facts | undefined): string | undefined {
  if (!i.seasons) return undefined;
  if (!i.from) return range(i.seasons);
  const last = i.to ?? f?.seasons?.find((s) => s.n === i.seasons![0])?.count;
  return `S${i.seasons[0]} E${i.from}${!last ? ' on' : last > i.from ? `–${last}` : ''}`;
}

/** A title as the apps get it. */
const sent = (t: Title, f: Facts | undefined) => ({
  type: t.type,
  id: t.id,
  title: f?.title || t.name,
  year: Number(f?.date?.slice(0, 4)) || t.year,
  poster: f?.poster,
  backdrop: f?.backdrop,
  runtime: f?.runtime,
  imdb: f?.imdb,
  tvdb: f?.tvdb,
  seasons: f?.seasons?.map((s) => ({ n: s.n, aired: s.aired })),
  certs: f?.certs ?? {},
  family: f?.family,
});

/** Everything, in one answer: `titles` once each, and the orders that point at them. */
export async function franchisesFor(apiKey: string, region: string, today: string) {
  const sweep = refresh(apiKey);
  // The very first time, wait for it. After that what's known goes out now.
  if (Object.keys(known()).length < everyTitle().length / 2) await sweep;
  const have = known();
  const titles: Record<string, unknown> = {};
  for (const t of everyTitle()) {
    titles[t.key] = sent(t, have[t.key]);
  }
  return {
    titles,
    franchises: FRANCHISES.map((f) => ({
      id: f.id,
      name: f.name,
      shelf: f.shelf,
      color: f.color,
      line: f.line,
      art: have[titleOf(f, f.art)!.key]?.backdrop,
      orders: f.orders.map((o) => ({
        id: o.id,
        name: o.name,
        about: o.about,
        chapters: Object.entries(o.chapters).map(([name, list]) => ({
          name,
          items: split(list).flatMap((text) => {
            const i = readItem(f, text);
            if (!i) return [];
            const facts = have[i.title.key];
            const first = i.seasons && facts?.seasons?.find((s) => s.n === i.seasons![0])?.air;
            return [{ key: i.title.key, seasons: i.seasons, from: i.from, to: i.to, part: partOf(i, facts), year: Number(first?.slice(0, 4)) || undefined, ...stateOf(i.title, facts, region, today, i.seasons, i.from) }];
          }),
        })),
      })),
    })),
  };
}

interface TmdbCollection {
  name?: string;
  overview?: string;
  backdrop_path?: string | null;
  parts?: { id: number; title?: string; release_date?: string; backdrop_path?: string | null; genre_ids?: number[] }[];
}
const HORROR = 27;

/** One of TMDB's collections (the Thor films, say) as a franchise, so the apps draw it the same way. None if it's only one film. */
export async function collectionFor(apiKey: string, id: number, region: string, today: string, get: Pick<typeof tmdb, 'get'> = tmdb) {
  const c = await get.get<TmdbCollection>(apiKey, `/collection/${id}`);
  // In the order they came out; what has no date yet goes last.
  const parts = (c.parts ?? []).filter((p) => p.title).sort((a, b) => (a.release_date || '9999').localeCompare(b.release_date || '9999'));
  if (parts.length < 2) return { titles: {}, franchises: [] };
  const titles: Record<string, unknown> = {};
  const items: unknown[] = new Array(parts.length);
  let next = 0;
  const worker = async () => {
    while (next < parts.length) {
      const n = next++;
      const p = parts[n];
      const t: Title = { key: `movie:${p.id}`, type: 'movie', id: p.id, name: p.title!, year: Number(p.release_date?.slice(0, 4)) || Number(today.slice(0, 4)) };
      // One that can't be looked up is still there, by what the collection says of it. Without its ratings, kids profiles can't open it.
      const f = await get.get<TmdbTitle>(apiKey, `/movie/${p.id}`, { append_to_response: 'release_dates,external_ids' }).then((d) => factsFrom('movie', d), () => undefined);
      titles[t.key] = sent(t, f);
      items[n] = { key: t.key, ...stateOf(t, f, region, today) };
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, parts.length) }, worker));
  return {
    titles,
    franchises: [
      {
        id: `collection-${id}`,
        name: c.name ?? '',
        // Kids profiles don't get horror at all.
        shelf: parts.some((p) => p.genre_ids?.includes(HORROR)) ? 'Horror' : 'Collections',
        color: '#13C4CC',
        line: `${parts.length} films`,
        art: c.backdrop_path ?? parts.find((p) => p.backdrop_path)?.backdrop_path ?? undefined,
        orders: [{ id: 'release', name: 'Release order', about: c.overview ?? '', chapters: [{ name: 'In release order', items }] }],
      },
    ],
  };
}
