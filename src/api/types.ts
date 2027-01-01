// Shared types used across every API client module in this directory.

// Connection details for one configured service instance. Stored per-profile
// via `src/lib/storage.ts`.
export interface ServiceConfig {
  baseUrl: string;
  apiKey: string;
  // Not used by any of today's services, but the server's own type and stored settings have them.
  username?: string;
  password?: string;
  trustedCertFingerprint?: string;

  // The real keys and passwords stay on the server (server/src/store.ts): `apiKey` and `password` above are
  // empty when read back, and these say whether there is one. `profileId` says whose saved settings the
  // server's proxy should use (src/api/webProxy.ts).
  isConfigured?: boolean;
  hasApiKey?: boolean;
  /** InfiniDysk installed beside a Windows server: used without being set up. */
  builtIn?: boolean;
  hasPassword?: boolean;
  profileId?: string;
}

// tmdb/omdb feed Discover; infinidysk is the streaming backend; indexer1-3
// are up to three Newznab indexers searched for releases (see src/api/newznab.ts).
export type ServiceName = 'tmdb' | 'omdb' | 'mdblist' | 'infinidysk' | 'indexer1' | 'indexer2' | 'indexer3';

export const INDEXER_SERVICES = ['indexer1', 'indexer2', 'indexer3'] as const;
export type IndexerService = (typeof INDEXER_SERVICES)[number];
