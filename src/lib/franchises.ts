// Franchises: every title of a big series in the order to watch it. The lists, artwork and dates come from
// the server (server/src/franchises.ts); how far you've got is worked out here from what you've watched.
// The Android apps' copy of these rules is native/.../data/Franchises.kt: change both together.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { router } from 'expo-router';
import { useProfiles } from '../context/ProfilesContext';
import { apiFetch } from './backendApi';
import { allowedByCertificates, hiddenReady } from './contentRating';
import { formatDate } from './format';
import { getDefaultRegion } from './preferences';
import { MediaType, Progress, State as WatchState } from './watchState';

export interface FranchiseTitle {
  type: MediaType;
  id: number;
  title: string;
  year: number;
  poster?: string;
  backdrop?: string;
  runtime?: number;
  imdb?: string;
  tvdb?: number;
  /** Shows: how many episodes of each season are out. */
  seasons?: { n: number; aired: number }[];
  certs: Record<string, string[]>;
  family?: boolean;
}
export interface FranchiseItem {
  key: string;
  /** Only these seasons of the show, called `part`. */
  seasons?: number[];
  /** Only part of that season: from this episode, to this one (or its end). */
  from?: number;
  to?: number;
  part?: string;
  year?: number;
  state: 'out' | 'theatres' | 'soon' | 'unknown';
  /** When it comes out: anywhere for 'soon', at home for 'theatres'. */
  date?: string;
  /** Put in here on arrival. */
  title: FranchiseTitle;
  /** Not for this kids profile: greyed out, and can't be opened. */
  locked?: boolean;
}
export interface Chapter {
  name: string;
  /** Without the locked ones: what counts, plays and goes on My List. */
  items: FranchiseItem[];
  /** What's drawn. Put in here on arrival. */
  all: FranchiseItem[];
}
export interface WatchOrder {
  id: string;
  name: string;
  about: string;
  chapters: Chapter[];
}
export interface Franchise {
  id: string;
  name: string;
  shelf: string;
  color: string;
  line: string;
  art?: string;
  /** Nothing in it is for this kids profile. */
  locked?: boolean;
  orders: WatchOrder[];
}
interface Answer {
  titles: Record<string, FranchiseTitle>;
  franchises: Franchise[];
}

/** Kids profiles aren't shown horror at all, not even greyed out. Alien is on the sci-fi shelf. */
const isHorror = (f: Franchise) => f.shelf === 'Horror' || f.id === 'alien-predator';

/** Joins the titles on, locking what a kids profile may not see, and leaving out the orders that would all be locked. */
export function readFranchises(a: Answer, region: string): Franchise[] {
  const ok = new Set(Object.keys(a.titles).filter((k) => allowedByCertificates(a.titles[k], region)));
  const all = a.franchises.map((f) => {
    const orders = f.orders
        .map((o) => ({
          ...o,
          chapters: o.chapters
            .map((c) => ({ ...c, all: c.items.filter((i) => a.titles[i.key]).map((i) => ({ ...i, title: a.titles[i.key], locked: !ok.has(i.key) })) }))
            .map((c) => ({ ...c, items: c.all.filter((i) => !i.locked) }))
            .filter((c) => c.all.length),
        }))
        .filter((o) => itemsOf(o).length);
    return { ...f, orders, locked: !orders.length };
  });
  return all.filter((f) => !(isHorror(f) && (f.locked || f.orders.some((o) => o.chapters.some((c) => c.all.length > c.items.length)))));
}

const FRESH_MS = 10 * 60_000;
let last: { profile: string; at: number; all: Franchise[] } | null = null;

/** `skip`: nothing to load. */
export function useFranchises(skip = false) {
  const { activeProfileId, activeProfile } = useProfiles();
  const mine = `${activeProfileId}|${activeProfile.kids ?? ''}`;
  const [all, setAll] = useState<Franchise[] | null>(last?.profile === mine ? last.all : null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (skip) return;
    if (last?.profile === mine) {
      setAll(last.all);
      if (Date.now() - last.at < FRESH_MS) return;
    } else setAll(null);
    let current = true;
    setError(null);
    (async () => {
      const region = await getDefaultRegion();
      const a = await apiFetch<Answer>(`/api/franchises/${activeProfileId}?region=${region}&today=${today()}`);
      await hiddenReady();
      if (!current) return;
      last = { profile: mine, at: Date.now(), all: readFranchises(a, region) };
      setAll(last.all);
    })().catch((e) => current && setError(e instanceof Error ? e.message : 'Couldn’t load the franchises'));
    return () => {
      current = false;
    };
  }, [skip, mine, activeProfileId, attempt]);
  return { all, error: all ? null : error, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

/** A TMDB collection has a franchise's page too, at this id. */
export const collectionPage = (id: number) => `collection-${id}`;
export const collectionOf = (page?: string) => Number(/^collection-(\d+)$/.exec(page ?? '')?.[1]) || null;

/** The collection a film is part of, as a franchise. `f` is null when there's nothing to show: a single film, or not for this profile. */
export function useCollection(id: number | null | undefined) {
  const { activeProfileId, activeProfile } = useProfiles();
  const kids = activeProfile.kids;
  const [got, setGot] = useState<{ id: number; f: Franchise | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setGot(null);
    setError(null);
    if (!id) return;
    let current = true;
    (async () => {
      const region = await getDefaultRegion();
      const a = await apiFetch<Answer>(`/api/franchises/${activeProfileId}/collection/${id}?region=${region}&today=${today()}`);
      await hiddenReady();
      if (current) setGot({ id, f: readFranchises(a, region).find((f) => !f.locked) ?? null });
    })().catch((e) => current && setError(e instanceof Error ? e.message : 'Couldn’t load the collection'));
    return () => {
      current = false;
    };
  }, [id, activeProfileId, kids, attempt]);
  const mine = got?.id === id ? got : null;
  return { loaded: !!mine, f: mine?.f ?? null, error, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

export const NOT_FOR_KIDS = 'Not for kids profiles';
/** Drains the colour from what a kids profile can't open. */
export const greyedOut = { opacity: 0.25, filter: 'grayscale(1)' } as object;

const pad = (n: number) => String(n).padStart(2, '0');
export const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const itemsOf = (o: WatchOrder): FranchiseItem[] => o.chapters.flatMap((c) => c.items);
export const itemId = (i: FranchiseItem) => `${i.key}:${i.seasons?.join(',') ?? ''}${i.from ? `:${i.from}` : ''}`;

// ---- How far you've got ----

export interface Seen {
  movies: Map<number, Progress>;
  /** Show and season -> episodes. */
  episodes: Map<string, Progress[]>;
}
export function seenFrom(progress: WatchState['progress']): Seen {
  const s: Seen = { movies: new Map(), episodes: new Map() };
  for (const p of Object.values(progress)) {
    if (p.type === 'movie') s.movies.set(p.tmdbId, p);
    else {
      const k = `${p.tmdbId}:${p.season}`;
      const had = s.episodes.get(k);
      if (had) had.push(p);
      else s.episodes.set(k, [p]);
    }
  }
  return s;
}
export const useSeen = (watch: WatchState) => useMemo(() => seenFrom(watch.progress), [watch.progress]);

/** The seasons an item covers that have anything out, and which of their episodes. */
export const seasonsOf = (i: FranchiseItem) =>
  (i.title.seasons ?? [])
    .filter((s) => !i.seasons || i.seasons.includes(s.n))
    .map((s) => ({ n: s.n, from: i.from ?? 1, to: Math.min(s.aired, i.to ?? s.aired) }))
    .filter((s) => s.to >= s.from);
type Part = ReturnType<typeof seasonsOf>[number];
/** What's been started or watched of them. An episode past what's known to be out counts with the last part. */
const seenIn = (i: FranchiseItem, s: Part, seen: Seen) => (seen.episodes.get(`${i.title.id}:${s.n}`) ?? []).filter((p) => inPart(i, p.episode ?? 0));
export const inPart = (i: FranchiseItem, episode: number) => !i.from || (episode >= i.from && episode <= (i.to ?? Infinity));

export interface Standing {
  done: boolean;
  /** 0 to 1, for something part-watched. */
  part: number;
}
export function standingOf(i: FranchiseItem, seen: Seen): Standing {
  if (i.title.type === 'movie') {
    const p = seen.movies.get(i.title.id);
    return { done: !!p?.watched, part: p && !p.watched && p.duration > 0 ? Math.min(1, p.position / p.duration) : 0 };
  }
  let total = 0;
  let watched = 0;
  for (const s of seasonsOf(i)) {
    const count = s.to - s.from + 1;
    total += count;
    watched += Math.min(count, seenIn(i, s, seen).filter((p) => p.watched).length);
  }
  return { done: total > 0 && watched >= total, part: total ? watched / total : 0 };
}

/** Out of what can be watched now; what's still to come doesn't count against you. */
export function tally(items: FranchiseItem[], seen: Seen): { done: number; of: number } {
  let done = 0;
  let of = 0;
  for (const i of items) {
    const d = standingOf(i, seen).done;
    if (d) done++;
    if (d || i.state === 'out') of++;
  }
  return { done, of };
}
export const tallyText = (t: { done: number; of: number }) => (t.of && t.done >= t.of ? `All ${t.of} watched` : `${t.done} of ${t.of} watched`);

/** When any of these was last watched, for putting the ones you're on first. */
export function lastWatched(items: FranchiseItem[], seen: Seen): number {
  let at = 0;
  for (const i of items) {
    if (i.title.type === 'movie') at = Math.max(at, seen.movies.get(i.title.id)?.updatedAt ?? 0);
    else for (const s of seasonsOf(i)) for (const p of seenIn(i, s, seen)) at = Math.max(at, p.updatedAt);
  }
  return at;
}

export interface UpNext {
  item: FranchiseItem;
  season?: number;
  episode?: number;
  /** Where you'd got to, if part-way through. */
  from?: Progress;
}
/** What you're in the middle of, if it's the last you watched here; else the first in the order you haven't seen. For a show, which episode. */
export function upNext(o: WatchOrder, seen: Seen): UpNext | null {
  const items = itemsOf(o);
  const latest = lastWatched(items, seen);
  const left = items.filter((i) => i.state === 'out' && !standingOf(i, seen).done);
  const item = left.find((i) => latest > 0 && lastWatched([i], seen) === latest) ?? left[0];
  if (!item) return null;
  if (item.title.type === 'movie') {
    const p = seen.movies.get(item.title.id);
    return { item, from: p && p.position > 0 ? p : undefined };
  }
  const seasons = seasonsOf(item);
  const begun = seasons.flatMap((s) => seenIn(item, s, seen).filter((p) => !p.watched && p.position > 0)).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (begun) return { item, season: begun.season, episode: begun.episode, from: begun };
  for (const s of seasons) {
    const watched = new Set(seenIn(item, s, seen).filter((p) => p.watched).map((p) => p.episode));
    for (let e = s.from; e <= s.to; e++) if (!watched.has(e)) return { item, season: s.n, episode: e };
  }
  return { item, season: seasons[0]?.n ?? 1, episode: seasons[0]?.from ?? 1 };
}

/** The nearest thing still to come. */
export const comingNext = (o: WatchOrder): FranchiseItem | null =>
  itemsOf(o)
    .filter((i) => i.state === 'soon' && i.date && daysUntil(i.date) >= 0)
    .sort((a, b) => (a.date! < b.date! ? -1 : 1))[0] ?? null;

export function daysUntil(date: string, now = new Date()): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
}
export const countdown = (date: string) => {
  const n = daysUntil(date);
  return n <= 0 ? 'Today' : n === 1 ? 'Tomorrow' : `${n} days`;
};

export const nameOf = (i: FranchiseItem) => i.title.title;
/** The line under a poster: "Season 2 · 2023", or when it's coming. */
export function lineOf(i: FranchiseItem): string {
  if (i.state === 'theatres') return 'In theatres';
  if (i.state === 'unknown') return 'No date yet';
  if (i.state === 'soon' && i.date) return [i.part, formatDate(i.date)].filter(Boolean).join(' · ');
  return [i.part, i.year ?? i.title.year].filter(Boolean).join(' · ');
}
/** "2008–2012" */
export function yearsOf(items: FranchiseItem[]): string {
  const y = items.map((i) => (i.date && i.state === 'soon' ? Number(i.date.slice(0, 4)) : (i.year ?? i.title.year)));
  const a = Math.min(...y);
  const b = Math.max(...y);
  return a === b ? `${a}` : `${a}–${b}`;
}

/** Each title once, for My List. */
export function titlesOf(o: WatchOrder): FranchiseTitle[] {
  return [...new Map(itemsOf(o).map((i) => [i.key, i.title])).values()];
}

export const openTitle = (i: FranchiseItem) => router.push(`/discover/${i.title.type}/${i.title.id}${i.seasons ? `?season=${i.seasons[0]}` : ''}` as never);
