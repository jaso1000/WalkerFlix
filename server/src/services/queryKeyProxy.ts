// TMDB and OMDb for the web app, with the key added here so the browser never has it.
import { ProxyRequestBody, ServiceConfig } from '../types';
import { tmdb } from './tmdbClient';

// TMDB is a fixed public API, not a user-configured `config.baseUrl` - see tmdbClient.ts.
export async function tmdbProxyRequest<T>(config: ServiceConfig, req: ProxyRequestBody): Promise<T> {
  return tmdb.get<T>(config.apiKey, req.path, req.params);
}

// OMDb's base URL is likewise fixed and public - mirrors src/api/omdb.ts.
const OMDB_BASE_URL = process.env.WALKERFLIX_OMDB_ORIGIN || 'https://www.omdbapi.com/';

export async function omdbProxyRequest<T>(config: ServiceConfig, req: ProxyRequestBody): Promise<T> {
  const url = new URL(OMDB_BASE_URL);
  url.searchParams.set('apikey', config.apiKey);
  Object.entries(req.params ?? {}).forEach(([key, value]) => url.searchParams.set(key, value));

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    throw new Error(`OMDb request failed: ${res.status}`);
  }
  return res.json() as Promise<T>;
}
