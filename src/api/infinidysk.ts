// InfiniDysk client - the Usenet streaming server WalkerFlix plays from
// (streams releases on demand instead of downloading them; see
// src/lib/stream.ts for the play flow). Talks to its admin API
// (`/api/v1/...`), not the SABnzbd-compatible `/api`: the admin API is where
// imports, files, playback links, live streams and health live. It authenticates with the
// admin API key in an `X-Api-Key` header - the same header the *arrs use, so
// this reuses arrFetch (and, on web/server mode, the server's arr proxy).
// Shapes are trimmed to what WalkerFlix shows; see InfiniDysk's OpenAPI schema
// (ui/src/api/schema.d.ts in its repo) for the full ones.
import { arrFetch } from './arrFetch';
import { ServiceConfig } from './types';

const idFetch = <T>(config: ServiceConfig, path: string, params?: Record<string, string>) =>
  arrFetch<T>(config, path, { params }, 'infinidysk');

export interface InfiniDyskStatus {
  version: string;
  started_ms: number;
  mount: { dir: string; enabled: boolean; mounted: boolean; reason?: string | null };
  disk_cache?: { used_bytes: number; limit_bytes: number; dir: string } | null;
  update?: { version?: string } | null;
  backup_warning?: string | null;
}

// One stream being read right now.
export interface InfiniDyskLiveRead {
  id: number;
  path: string;
  client: string;
  delivery: string;
  bps: number;
  position: number;
  size: number;
  served: number;
  seeks: number;
  stalls: number;
  stall_ms: number;
  opened_at: number;
  first_byte_ms?: number | null;
}

export interface InfiniDyskLiveProvider {
  key: string;
  name: string;
  live: number;
  active: number;
  busy: number;
  connecting: number;
  max_connections: number;
  bps: number;
  failures: number;
  priority: number;
}

export interface InfiniDyskLive {
  at: number;
  fetch_bps: number;
  read_bps: number;
  failures_minute: number;
  reads: InfiniDyskLiveRead[];
  providers: InfiniDyskLiveProvider[];
  imports: { id: string; percent: number; step: string; eta_ms?: number | null }[];
}

// A finished read, from the overview's recent-reads list.
export interface InfiniDyskRecentRead {
  path: string;
  client: string;
  opened_at: number;
  closed_at: number;
  size: number;
  served: number;
  seeks: number;
  stalls: number;
  stall_ms: number;
  first_byte_ms?: number | null;
  end_reason: string;
}

export interface InfiniDyskTotals {
  served: number;
  fetched: number;
  peak_fetch_bps: number;
  reads: number;
  stalls: number;
  stall_ms: number;
  seeks: number;
  first_byte_ms_avg?: number | null;
  imports: number;
  import_failures: number;
  healthy: number;
  unhealthy: number;
  repaired: number;
  missing: number;
  cache_hits: number;
  cache_misses: number;
}

export interface InfiniDyskOverview {
  window: string;
  totals: InfiniDyskTotals;
  lifetime: InfiniDyskTotals;
  reads: InfiniDyskRecentRead[];
}

export type InfiniDyskConnectionState = 'connected' | 'waiting' | 'paused' | 'failing' | 'login_rejected';

export interface InfiniDyskProviderStatus {
  id: string;
  state: InfiniDyskConnectionState;
  error?: string | null;
  retry_in_ms?: number | null;
}

export type InfiniDyskItemHealth = 'unchecked' | 'healthy' | 'degraded' | 'suspect' | 'repairing' | 'hidden' | 'action_needed' | 'ignored';

export interface InfiniDyskHealthCount {
  state: InfiniDyskItemHealth;
  files: number;
}

export interface InfiniDyskActionNeededFile {
  item_id: string;
  name: string;
  path: string;
  reason?: string | null;
  size_bytes: number;
  added: number;
  category?: string | null;
}

export interface InfiniDyskActionNeeded {
  files: InfiniDyskActionNeededFile[];
  total: number;
  in_progress: number;
}

export interface InfiniDyskQueueJob {
  id: string;
  name: string;
  category: string;
  status: 'importing' | 'queued' | 'paused' | 'waiting';
  total_bytes: number;
  created_at: number;
  attempts: number;
  last_error?: string | null;
}

export interface InfiniDyskHistoryJob {
  id: string;
  name: string;
  category: string;
  status: 'completed' | 'failed';
  total_bytes: number;
  created_at: number;
  fail_message?: string | null;
  /** The job's folder under /content, while it exists. */
  path?: string | null;
}

export interface InfiniDyskFileEntry {
  name: string;
  path: string;
  kind: 'directory' | 'nzb_file' | 'multipart';
  /** Id for removing it (DELETE /api/v1/files/{id}). */
  item_id?: string;
  /** When it was added (InfiniDysk's timestamp). */
  added?: number | string | null;
  size?: number | null;
  encrypted: boolean;
}

export interface InfiniDyskLink {
  /** `/view/...?token=...`, relative to the server; works without credentials for six hours. */
  url: string;
  expires_at: number;
}

export const infinidyskApi = {
  getStatus: (config: ServiceConfig) => idFetch<InfiniDyskStatus>(config, '/api/v1/status'),
  getLive: (config: ServiceConfig) => idFetch<InfiniDyskLive>(config, '/api/v1/live'),
  getOverview: (config: ServiceConfig, window: '1h' | '24h' | '7d' | '30d' | 'all' = '24h') =>
    idFetch<InfiniDyskOverview>(config, '/api/v1/overview', { window }),
  getProviderStatus: (config: ServiceConfig) => idFetch<InfiniDyskProviderStatus[]>(config, '/api/v1/providers/status'),
  getHealthSummary: (config: ServiceConfig) => idFetch<InfiniDyskHealthCount[]>(config, '/api/v1/health/summary'),
  getActionNeeded: (config: ServiceConfig) => idFetch<InfiniDyskActionNeeded>(config, '/api/v1/health/action-needed', { limit: '50' }),
  getQueue: (config: ServiceConfig) => idFetch<InfiniDyskQueueJob[]>(config, '/api/v1/queue'),
  getHistory: (config: ServiceConfig) => idFetch<InfiniDyskHistoryJob[]>(config, '/api/v1/history', { limit: '100' }),
  listFiles: (config: ServiceConfig, path: string) =>
    idFetch<{ entries: InfiniDyskFileEntry[]; total: number }>(config, '/api/v1/files', { path, limit: '1000' }),
  /** Removes a folder from InfiniDysk and forgets its history entry - what Explorer's Remove does. */
  removeItem: (config: ServiceConfig, itemId: string) =>
    arrFetch<unknown>(config, `/api/v1/files/${encodeURIComponent(itemId)}`, { method: 'DELETE', params: { forget_history: 'true' } }, 'infinidysk').catch((e) => {
      // A 204 has no body to parse - that's success.
      if (!/JSON|Unexpected end|empty/i.test(String(e))) throw e;
    }),
  createLink: (config: ServiceConfig, path: string) =>
    arrFetch<InfiniDyskLink>(config, '/api/v1/links', { method: 'POST', body: { path } }, 'infinidysk'),

  // The status call needs the admin key, so it doubles as a key check.
  testConnection: async (config: ServiceConfig): Promise<boolean> => {
    const status = await infinidyskApi.getStatus(config);
    return typeof status?.version === 'string';
  },
};

// A readable title from a release path, e.g.
// "/content/movies/The.Dark.Knight.2008.UHD.BluRay.2160p...-FraMeSToR/The Dark Knight 2008.mkv"
// -> "The Dark Knight 2008". Uses the file name, minus extension, dots/underscores as spaces.
export function titleFromPath(path: string): string {
  const file = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  return file.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[._]+/g, ' ').trim();
}

// The release folder (the full scene name), for a secondary line.
export function releaseFromPath(path: string): string | undefined {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 2] : undefined;
}
