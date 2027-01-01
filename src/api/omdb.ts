// OMDb client: an episode's own content rating and IMDb score, which TMDB doesn't have. A film's or show's
// scores are put together on the server (server/src/ratingsRoutes.ts).
import { rated } from '../lib/cinema';
import { ServiceConfig } from './types';
import { webProxyFetch } from './webProxy';

interface OmdbRawResponse {
  Response: 'True' | 'False';
  Error?: string;
  Rated?: string;
  imdbRating?: string;
}

// Issues one OMDb request with the API key attached, decoding the JSON
// response. OMDb signals failures via `Response: 'False'` in a 200 response
// rather than an HTTP error status, so callers must check that field too.
async function omdbFetch(config: ServiceConfig, params: Record<string, string>): Promise<OmdbRawResponse> {
  return webProxyFetch<OmdbRawResponse>('omdb', config, { path: '', params });
}

export const omdbApi = {
  // Settings' "Test Connection" check - looks up a fixed, always-valid IMDb
  // id (The Shawshank Redemption) just to confirm the API key itself works.
  testConnection: async (config: ServiceConfig) => {
    const raw = await omdbFetch(config, { i: 'tt0111161' });
    if (raw.Response === 'False') throw new Error(raw.Error ?? 'Invalid API key');
    return raw;
  },

  // An episode's own content rating and IMDb score (TMDB only rates whole shows). `imdbId` is the show's.
  episode: async (config: ServiceConfig, imdbId: string, season: number, episode: number): Promise<{ rated?: string; imdb?: number }> => {
    const raw = await omdbFetch(config, { i: imdbId, Season: String(season), Episode: String(episode) });
    return { rated: rated(raw.Rated), imdb: raw.Response === 'False' ? undefined : Number(raw.imdbRating) || undefined };
  },
};
