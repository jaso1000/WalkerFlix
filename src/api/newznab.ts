// Newznab indexers (NZBGeek, DrunkenSlug, NZBFinder...), as far as the app needs to know them. The server does
// the searching and the grabbing (server/src/services/newznab.ts), so their keys never reach the browser.
import { apiFetch } from '../lib/backendApi';
import { IndexerService, ServiceConfig } from './types';

export interface NzbRelease {
  /** Picked to suit mobile data: not carried on with once it's back on Wi-Fi (lib/playbackPrefs.ts). */
  small?: boolean;
  service: IndexerService;
  indexerName: string;
  title: string;
  size: number;
  /** NZB download link, without the indexer's key: the server adds it back when grabbing. */
  link: string;
  guid: string;
  pubDate?: number;
  grabs?: number;
  /** Passworded archive - can't be streamed. */
  password?: boolean;
}

export type SearchTarget =
  | { type: 'movie'; imdbId?: string; title: string; year?: number }
  | { type: 'tv'; tvdbId?: number; imdbId?: string; title: string; season: number; episode?: number };

// Checks the URL and key with the indexer's capabilities call (Settings' Test button).
export async function testIndexer(service: IndexerService, config: ServiceConfig): Promise<void> {
  if (!config.profileId) throw new Error('Missing profileId for a server test - this is a bug.');
  await apiFetch(`/api/play/${config.profileId}/test-indexer`, { method: 'POST', body: { service, baseUrl: config.baseUrl, apiKey: config.apiKey } });
}
