// The episode after this one: the next of the season, else the first of the one after. Only if it's out.
import { tmdbApi, TmdbEpisode } from '../api/tmdb';
import { ServiceConfig } from '../api/types';

export interface NextEpisode {
  season: number;
  episode: number;
  name: string;
  runtime?: number | null;
  image?: string | null;
}

export async function nextEpisode(tmdb: ServiceConfig, show: number, season: number, episode: number): Promise<{ current?: TmdbEpisode; next?: NextEpisode }> {
  const today = new Date().toISOString().slice(0, 10);
  const cur = await tmdbApi.tvSeason(tmdb, show, season).catch(() => null);
  const current = cur?.episodes.find((e) => e.episode_number === episode);
  let n = cur?.episodes.find((e) => e.episode_number === episode + 1);
  if (!n) {
    const after = await tmdbApi.tvSeason(tmdb, show, season + 1).catch(() => null);
    n = after?.episodes.find((e) => e.episode_number === 1);
  }
  if (!n?.air_date || n.air_date > today) return { current };
  return { current, next: { season: n.season_number, episode: n.episode_number, name: n.name, runtime: n.runtime, image: n.still_path } };
}
