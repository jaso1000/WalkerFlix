// Which episode a show's Play button should start: the one you were part-way
// through, else the one after the last you finished, else S1E1. Pure.
import { Progress, progressKey } from './watchState';

export interface SeasonInfo {
  season_number: number;
  episode_count: number;
}

export interface EpisodeRef {
  season: number;
  episode: number;
  resume: number; // seconds, 0 = from the start
  label: 'Play' | 'Resume' | 'Next';
}

export type Seen = Progress & { season: number; episode: number };
const order = (p: Seen) => p.season * 10_000 + p.episode;

/** The episode after this one, passing over any you've watched since `watchedSince`; `air` when it starts a season. */
export function episodeAfter(from: Seen, all: { n: number; count: number; air?: string }[], progress: Record<string, Progress>, watchedSince: number | null) {
  const seasons = all.filter((x) => x.n > 0 && x.count > 0).sort((a, b) => a.n - b.n);
  let { season: s, episode: e } = from;
  for (;;) {
    let air: string | undefined;
    if (e < (seasons.find((x) => x.n === s)?.count ?? 0)) e++;
    else {
      const next = seasons.find((x) => x.n > s);
      if (!next) return null;
      s = next.n;
      e = 1;
      air = next.air;
    }
    const p = progress[progressKey('tv', from.tmdbId, s, e)];
    if (watchedSince === null || !p?.watched || p.updatedAt < watchedSince) return { s, e, air };
  }
}

type LastOut = { season_number: number; episode_number: number } | null | undefined;

/**
 * Whether an episode is out, for marking watched. One with no air date (TMDB has a few, even junk
 * "to be deleted" ones) counts as out when the show has moved past it: airedIn counts it, so leaving
 * it unmarked would keep a finished show at "1 left" for good.
 */
export function isOut(e: { season_number: number; episode_number: number; air_date?: string | null }, last: LastOut, today: string): boolean {
  if (e.air_date) return e.air_date <= today;
  if (e.season_number === 0 || !last) return true;
  return e.season_number < last.season_number || (e.season_number === last.season_number && e.episode_number <= last.episode_number);
}

/** Today in New York: TMDB dates episodes by where they air, and most of what's dated is American. In Australia that's from mid-afternoon. */
export const airDay = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

type Dated = { air_date?: string; season_number: number; episode_number: number; name?: string } | null | undefined;
/**
 * A show's latest episode, and when the one after it airs ('' if there's no date). TMDB can go on calling an
 * episode "next" on the day it comes out, which hid a new show on its first night.
 */
export function latestOut(d: { last_episode_to_air?: Dated; next_episode_to_air?: Dated }, today = airDay()) {
  const next = d.next_episode_to_air;
  const out = !!next?.air_date && next.air_date <= today;
  return { last: (out ? next : d.last_episode_to_air) ?? undefined, next: out ? '' : (next?.air_date ?? '') };
}

/** How many of a season's episodes are out. */
export function airedIn(s: SeasonInfo, last: LastOut): number {
  // Specials aren't dated by the show, so all of them count.
  if (s.season_number === 0 || !last || s.season_number < last.season_number) return s.episode_count;
  return s.season_number === last.season_number ? Math.min(last.episode_number, s.episode_count) : 0;
}

export function nextUp(tmdbId: number, seasons: SeasonInfo[] | undefined, progress: Record<string, Progress>): EpisodeRef {
  const real = (seasons ?? []).filter((s) => s.season_number > 0 && s.episode_count > 0).sort((a, b) => a.season_number - b.season_number);
  const first = real[0]?.season_number ?? 1;
  const mine = Object.values(progress).filter((p): p is Seen => p.type === 'tv' && p.tmdbId === tmdbId && p.season !== undefined && p.episode !== undefined);
  if (!mine.length) return { season: first, episode: 1, resume: 0, label: 'Play' };
  const latest = mine.reduce((a, b) => ((b.updatedAt - a.updatedAt || order(b) - order(a)) > 0 ? b : a));
  if (!latest.watched) return { season: latest.season, episode: latest.episode, resume: latest.position, label: 'Resume' };
  // The same choice as Continue Watching: on from the one finished in the app, else from the furthest watched.
  const played = !!latest.release;
  const from = played ? latest : mine.filter((p) => p.watched).reduce((a, b) => (order(b) > order(a) ? b : a));
  const next = episodeAfter(
    from,
    real.map((x) => ({ n: x.season_number, count: x.episode_count })),
    progress,
    played ? latest.updatedAt - 14 * 86_400_000 : null
  );
  // Finished the lot - start again.
  return next ? { season: next.s, episode: next.e, resume: 0, label: 'Next' } : { season: first, episode: 1, resume: 0, label: 'Play' };
}
