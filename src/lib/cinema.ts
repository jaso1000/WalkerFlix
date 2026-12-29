// Whether a movie or show can be watched at home yet, for the notice on its page. Same rules as the native
// apps' data/Cinema.kt - change both together.
import type { TmdbMovieDetail, TmdbTvDetail } from '../api/tmdb';
import { formatDate } from './format';

/** Older than this with no digital date, TMDB is just missing one. */
const RECENT_DAYS = 270;

export interface CinemaNotice {
  title: string;
  detail: string;
}

const UNMADE = ['Rumored', 'Planned', 'In Production', 'Post Production', 'Pilot'];

function unreleased(status: string | undefined, date: string | undefined, verb: string, none: string, now: string): CinemaNotice | null {
  if (date && date > now) return { title: 'Not out yet', detail: `${verb} ${formatDate(date)}` };
  return !date && UNMADE.includes(status ?? '') ? { title: 'Not out yet', detail: none } : null;
}

/** "In cinemas since 18 Dec 2026 (8 days)" */
function sinceText(date: string, now: string): string {
  const days = Math.round((Date.parse(now) - Date.parse(date)) / 86_400_000);
  const n = (x: number, what: string) => `${x} ${what}${x === 1 ? '' : 's'}`;
  if (days === 0) return 'In cinemas from today';
  return `In cinemas since ${formatDate(date)} (${days < 14 ? n(days, 'day') : days < 60 ? n(Math.floor(days / 7), 'week') : n(Math.floor(days / 30), 'month')})`;
}

export function cinemaNotice(detail: TmdbMovieDetail | TmdbTvDetail, mediaType: 'movie' | 'tv', region: string, streaming: boolean, today = new Date()): CinemaNotice | null {
  if (streaming) return null;
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const now = iso(today);
  if (mediaType === 'tv') {
    const show = detail as TmdbTvDetail;
    return show.last_episode_to_air ? null : unreleased(show.status, show.first_air_date, 'Starts', 'No start date yet', now);
  }
  const movie = detail as TmdbMovieDetail;
  // 2/3 in theatres, 4 digital, 5 disc, 6 on TV; the first anywhere is when copies turn up.
  const first = (types: number[], country?: string) =>
    (movie.release_dates?.results ?? [])
      .filter((r) => !country || r.iso_3166_1 === country)
      .flatMap((r) => r.release_dates.filter((d) => types.includes(d.type)).map((d) => d.release_date.slice(0, 10)))
      .sort()[0] as string | undefined;
  const home = first([4, 5, 6]);
  if (home && home <= now) return null;
  const theatres = first([2, 3]);
  if (!home && !theatres) return unreleased(movie.status, movie.release_date, 'Due', 'No release date yet', now);
  if (theatres && theatres <= now) {
    if (!home && theatres < iso(new Date(today.getTime() - RECENT_DAYS * 86_400_000))) return null;
    const here = first([2, 3], region) ?? theatres;
    const showing = here > now ? `In cinemas here from ${formatDate(here)}` : sinceText(here, now);
    return { title: 'Only in theatres', detail: `${showing} · ${home ? `Digital from ${formatDate(home)}` : 'No digital release date yet'}` };
  }
  const there = theatres && (first([2, 3], region) ?? theatres);
  return { title: 'Not out yet', detail: [there && `In theatres ${formatDate(there)}`, home && `Digital from ${formatDate(home)}`].filter(Boolean).join(' · ') };
}

/** A rating worth showing, or undefined. */
export function rated(s?: string | null): string | undefined {
  const x = s?.trim();
  return x && x !== 'N/A' && !/^(NR|UR|not rated|unrated)$/i.test(x) ? x : undefined;
}

/** The content rating to show (M, PG-13, TV-MA…): your region's, else the US one. The Android app's is in data/Cinema.kt. */
export function contentRating(detail: TmdbMovieDetail | TmdbTvDetail, region: string): string | undefined {
  const movies = (detail as TmdbMovieDetail).release_dates?.results ?? [];
  const shows = (detail as TmdbTvDetail).content_ratings?.results ?? [];
  for (const c of [region, 'US']) {
    // A movie has one per release there, and some are left blank.
    const all = [...movies.filter((x) => x.iso_3166_1 === c).flatMap((x) => x.release_dates.map((d) => d.certification)), ...shows.filter((x) => x.iso_3166_1 === c).map((x) => x.rating)];
    const found = all.map(rated).find(Boolean);
    if (found) return found;
  }
  return undefined;
}
