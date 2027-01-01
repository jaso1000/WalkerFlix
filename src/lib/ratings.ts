// A title's scores, put together by the server (server/src/ratingsRoutes.ts), and its reviews from TMDB.
import { tmdbApi } from '../api/tmdb';
import type { ServiceConfig } from '../api/types';
import { apiFetch } from './backendApi';

export interface Scores {
  imdb?: number;
  tomatoes?: number;
  popcorn?: number;
  metacritic?: number;
  mdblist?: boolean;
}
export const getScores = (profileId: string, type: 'movie' | 'tv', tmdbId: number, imdbId?: string) => apiFetch<Scores>(`/api/ratings/${profileId}/${type}/${tmdbId}${imdbId ? `?imdb=${imdbId}` : ''}`);

export interface Review {
  id: string;
  who: string;
  /** A picture on TMDB. */
  face?: string;
  /** Out of 10. */
  score?: number;
  date?: string;
  text: string;
}

/** TMDB's reviews are typed with Markdown and bits of HTML: just the words. */
export const plainWords = (s: string) =>
  s
    .replace(/\r/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:em|strong|b|i|u|s|p|div|span|a|h\d|ul|ol|li|blockquote|hr|code)\b[^<>]*>/gi, '')
    .replace(/!?\[([^\][]*)\]\([^()\s]*\)/g, '$1')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,!?:;]|$)/gm, '$1$2')
    .replace(/^ {0,3}(#{1,6}|>) ?/gm, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, '’')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** The newest first, as on TMDB. */
export async function getReviews(config: ServiceConfig, type: 'movie' | 'tv', tmdbId: number): Promise<Review[]> {
  const { results } = await tmdbApi.reviews(config, type, tmdbId);
  return results
    .map((r) => {
      const face = r.author_details?.avatar_path;
      return {
        id: r.id,
        who: r.author_details?.name?.trim() || r.author || 'Someone',
        // Some are addresses on other sites, which would be told who's looking.
        face: face && /^\/[\w-]+\.(jpe?g|png)$/.test(face) ? face : undefined,
        score: r.author_details?.rating || undefined,
        date: r.created_at?.slice(0, 10),
        text: plainWords(r.content ?? ''),
      };
    })
    .filter((r) => r.text)
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}
