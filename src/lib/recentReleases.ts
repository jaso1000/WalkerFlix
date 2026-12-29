// My List's "Recently Released" rows: what's newly out among the titles you've saved, so you can
// see what there is to watch. TV: shows whose latest episode aired in the last 30 days (and that
// episode isn't watched yet). Movies: the first digital or disc release anywhere in the last 90
// days (that's when a copy you can stream turns up - cinema dates don't count), not yet watched.
// The same lookup also keeps genres, show status and runtime for the TV Shows / Movies filters.
// Dates come from TMDB, one small request per title, cached on the device (12 h for shows, 3 days
// for movies) so only the first load after an import does the full sweep.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState } from 'react';
import { tmdbApi } from '../api/tmdb';
import type { ServiceConfig } from '../api/types';
import type { TmdbMovieDetail, TmdbTvDetail } from '../api/tmdb';
import { cinemaNotice } from './cinema';
import { airDay, airedIn, latestOut } from './nextUp';
import { getDefaultRegion } from './preferences';
import { ListItem, progressKey, State as WatchStateValue } from './watchState';

export interface TitleInfo {
  at: number; // when fetched
  genres?: string[];
  ended?: boolean; // TV: Ended / Canceled
  aired?: number; // TV: episodes out so far (specials not counted)
  seasons?: number; // TV, not counting specials (missing in lookups saved before this was added)
  runtime?: number; // movies, minutes
  date?: string; // YYYY-MM-DD
  next?: string; // TV: when the next episode airs, '' if not known (missing in lookups saved before this was added)
  first?: string; // TV: when the first season started, '' if not known (missing in older lookups too)
  /** TV: what Play searches by. */
  imdbId?: string;
  tvdbId?: number;
  season?: number;
  episode?: number;
  name?: string;
  /** Can be watched at home now, by the same rules as the notice on its page. Missing if saved by an older version. */
  out?: boolean;
}
export interface Released {
  item: ListItem;
  date: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
}

const KEY = 'walkerplay_release_info_v3';
const TV_TTL = 12 * 3600_000;
const MOVIE_TTL = 3 * 24 * 3600_000;
const TV_DAYS = 30;
const MOVIE_DAYS = 90;

let cache: Record<string, TitleInfo> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

async function loadCache() {
  if (cache) return cache;
  try {
    cache = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Record<string, TitleInfo>;
  } catch {
    cache = {};
  }
  return cache;
}
function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (cache) void AsyncStorage.setItem(KEY, JSON.stringify(cache));
  }, 1000);
}

async function fetchInfo(config: ServiceConfig, item: ListItem, region: string): Promise<TitleInfo> {
  if (item.type === 'tv') {
    const d = await tmdbApi.tvLatestEpisode(config, item.tmdbId);
    const { last: e, next } = latestOut(d);
    return {
      at: Date.now(),
      date: e?.air_date || undefined,
      next,
      first: (d.seasons ?? []).filter((x) => x.season_number > 0).sort((a, b) => a.season_number - b.season_number)[0]?.air_date || d.first_air_date || '',
      imdbId: d.external_ids?.imdb_id ?? undefined,
      tvdbId: d.external_ids?.tvdb_id ?? undefined,
      season: e?.season_number,
      episode: e?.episode_number,
      name: e?.name,
      genres: d.genres?.map((g) => g.name),
      ended: d.status === 'Ended' || d.status === 'Canceled',
      seasons: (d.seasons ?? []).filter((x) => x.season_number > 0).length,
      aired: e
        ? (d.seasons ?? []).filter((x) => x.season_number > 0).reduce((n, x) => n + airedIn(x, e), 0)
        : undefined,
      out: cinemaNotice(d as unknown as TmdbTvDetail, 'tv', region, false) === null,
    };
  }
  const r = await tmdbApi.movieReleaseDates(config, item.tmdbId);
  const dates = (r.release_dates?.results ?? []).flatMap((c) => c.release_dates.filter((d) => d.type === 4 || d.type === 5).map((d) => d.release_date.slice(0, 10)));
  const here = r['watch/providers']?.results?.[region];
  const streaming = !!(here?.flatrate?.length || here?.free?.length || here?.ads?.length);
  const out = cinemaNotice(r as unknown as TmdbMovieDetail, 'movie', region, streaming) === null;
  return { at: Date.now(), out, date: dates.sort()[0], genres: r.genres?.map((g) => g.name), runtime: r.runtime || undefined };
}

let running: Promise<void> | null = null;
async function refresh(config: ServiceConfig, list: ListItem[]) {
  const c = await loadCache();
  const region = await getDefaultRegion();
  const stale = list.filter((i) => {
    const hit = c[`${i.type}:${i.tmdbId}`];
    // Saved before season counts were kept: look it up again now.
    if (hit && i.type === 'tv' && hit.aired && hit.seasons === undefined) return true;
    // Same for whether it's out.
    if (!hit || hit.out === undefined) return true;
    // An episode has come out since.
    if (i.type === 'tv' && (hit.next === undefined || hit.first === undefined || (hit.next && hit.next <= airDay()))) return true;
    return Date.now() - hit.at > (i.type === 'tv' || !hit.out ? TV_TTL : MOVIE_TTL);
  });
  let next = 0;
  let sinceNotify = 0;
  await Promise.all(
    Array.from({ length: Math.min(6, stale.length) }, async () => {
      while (next < stale.length) {
        const item = stale[next++];
        try {
          c[`${item.type}:${item.tmdbId}`] = await fetchInfo(config, item, region);
        } catch {
          // Leave it for next time.
        }
        if (++sinceNotify >= 25) {
          sinceNotify = 0;
          listeners.forEach((l) => l());
        }
      }
    })
  );
  saveSoon();
  listeners.forEach((l) => l());
}

const daysAgo = (date: string) => (Date.now() - Date.parse(`${date}T00:00:00`)) / 86_400_000;

/** TMDB details for a title in My List (genres, show status, runtime), once fetched. */
export const titleInfo = (item: Pick<ListItem, 'type' | 'tmdbId'>): TitleInfo | undefined => cache?.[`${item.type}:${item.tmdbId}`];

/** Something to watch now; until that's been looked up, it counts as out. */
export const isOutNow = (item: Pick<ListItem, 'type' | 'tmdbId'>): boolean => titleInfo(item)?.out !== false;

/**
 * For sorting by when something came out: a movie's first home release, a show's latest episode. The year when
 * TMDB has no date (after that year's dated ones), nothing when it isn't out yet, so those go last.
 */
export function releasedOn(item: Pick<ListItem, 'type' | 'tmdbId' | 'year'>): string {
  const info = titleInfo(item);
  if (info?.date) return daysAgo(info.date) >= 0 ? info.date : '';
  return info?.out === false ? '' : (item.year ?? '');
}

/** Whether a title has something new out (the same rule as the rows). */
export function isNewlyReleased(item: Pick<ListItem, 'type' | 'tmdbId'>): boolean {
  const d = titleInfo(item)?.date;
  if (!d) return false;
  const age = daysAgo(d);
  return age >= 0 && age <= (item.type === 'tv' ? TV_DAYS : MOVIE_DAYS);
}

export function useRecentReleases(watch: WatchStateValue, config: ServiceConfig | undefined): { tv: Released[]; movie: Released[]; tick: number } {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    void loadCache().then(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  useEffect(() => {
    if (!config || !watch.list.length || running) return;
    running = refresh(config, watch.list).finally(() => {
      running = null;
    });
  }, [config, watch.list]);

  return useMemo(() => {
    const tv: Released[] = [];
    const movie: Released[] = [];
    if (!cache) return { tv, movie, tick };
    for (const item of watch.list) {
      const info = cache[`${item.type}:${item.tmdbId}`];
      if (!info?.date) continue;
      const age = daysAgo(info.date);
      if (age < 0) continue; // not out yet
      if (item.type === 'tv') {
        if (age > TV_DAYS) continue;
        const p = info.season !== undefined && info.episode !== undefined ? watch.progress[progressKey("tv", item.tmdbId, info.season, info.episode)] : undefined;
        if (p?.watched) continue;
        tv.push({ item, date: info.date, season: info.season, episode: info.episode, episodeTitle: info.name });
      } else {
        if (age > MOVIE_DAYS) continue;
        if (watch.progress[progressKey("movie", item.tmdbId)]?.watched) continue;
        movie.push({ item, date: info.date });
      }
    }
    const byDate = (a: Released, b: Released) => b.date.localeCompare(a.date);
    return { tv: tv.sort(byDate), movie: movie.sort(byDate), tick };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watch, tick]);
}

/** "Today", "Yesterday", "5 days ago", or "12 Dec". */
export function releasedLabel(date: string): string {
  const d = Math.floor(daysAgo(date));
  if (d <= 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 14) return `${d} days ago`;
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export interface WatchSummary {
  /** Everything out has been watched (a movie: finished). */
  done: boolean;
  /** 0-1 for the poster's bar, when partly watched. */
  fraction?: number;
  /** "7 of 10 watched", "Watched", "45m left"... */
  label?: string;
  /** Shows: episodes out that you haven't seen. */
  left?: number;
}

// Watched episodes of each show, counted once per change instead of once per poster.
const counted = new WeakMap<WatchStateValue['progress'], Map<number, number>>();
function watchedEpisodes(progress: WatchStateValue['progress'], tmdbId: number): number {
  let shows = counted.get(progress);
  if (!shows) {
    counted.set(progress, (shows = new Map()));
    for (const p of Object.values(progress)) if (p.type === 'tv' && p.watched && (p.season ?? 0) > 0) shows.set(p.tmdbId, (shows.get(p.tmdbId) ?? 0) + 1);
  }
  return shows.get(tmdbId) ?? 0;
}

/** How much of a title you've watched - from this app's progress, which includes the Plex import. */
export function watchSummary(watch: WatchStateValue, item: Pick<ListItem, 'type' | 'tmdbId'>): WatchSummary {
  if (item.type === 'movie') {
    const p = watch.progress[progressKey('movie', item.tmdbId)];
    if (!p) return { done: false };
    if (p.watched) return { done: true, label: 'Watched' };
    if (p.duration && p.position) {
      const left = Math.max(1, Math.round((p.duration - p.position) / 60));
      return { done: false, fraction: p.position / p.duration, label: left >= 60 ? `${Math.floor(left / 60)}h ${left % 60}m left` : `${left}m left` };
    }
    return { done: false };
  }
  const count = watchedEpisodes(watch.progress, item.tmdbId);
  const aired = titleInfo(item)?.aired;
  if (!count) return { done: false, left: aired };
  if (!aired) return { done: false, label: `${count} watched` };
  if (count >= aired) return { done: true, label: 'All watched' };
  return { done: false, fraction: count / aired, label: `${count} of ${aired} watched`, left: aired - count };
}
