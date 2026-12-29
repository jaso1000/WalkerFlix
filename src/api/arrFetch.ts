// Plain JSON requests with the key in an X-Api-Key header: what InfiniDysk's API takes. With a server
// they go through its proxy instead (webProxy.ts).
import { usesServer } from '../lib/serverMode';
import { ServiceConfig, ServiceName } from './types';
import { webProxyFetch } from './webProxy';

export class ArrApiError extends Error {}

export interface ArrFetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  params?: Record<string, string>;
  body?: unknown;
}

export async function arrFetch<T>(
  config: ServiceConfig,
  path: string,
  options: ArrFetchOptions = {},
  serviceName?: ServiceName
): Promise<T> {
  if (usesServer()) {
    if (!serviceName) throw new ArrApiError('arrFetch called on web without a serviceName - this is a bug.');
    return webProxyFetch<T>(serviceName, config, { path, method: options.method, params: options.params, body: options.body });
  }

  const url = new URL(config.baseUrl.replace(/\/+$/, '') + path);
  if (options.params) {
    Object.entries(options.params).forEach(([key, value]) => url.searchParams.set(key, value));
  }

  const res = await fetch(url.toString(), {
    method: options.method ?? 'GET',
    headers: {
      'X-Api-Key': config.apiKey,
      'Content-Type': 'application/json',
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (!res.ok) {
    throw new ArrApiError(`${path} failed: ${res.status} ${res.statusText}`);
  }

  // Some answers are empty (a DELETE's).
  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text);
}
