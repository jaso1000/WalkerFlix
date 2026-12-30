// InfiniDysk's own API for the web app's InfiniDysk page: its key goes in a header, JSON in and out,
// and an empty answer is fine.
import { fetchFor } from './homeGuard';
import { noSlash, ProxyRequestBody, ServiceConfig } from '../types';

export async function arrProxyRequest<T>(config: ServiceConfig, req: ProxyRequestBody): Promise<T> {
  // Anything else could turn the address into another one's.
  if (typeof req.path !== 'string' || !req.path.startsWith('/')) throw new Error('Bad path.');
  const url = new URL(noSlash(config.baseUrl) + req.path);
  if (req.params) {
    Object.entries(req.params).forEach(([key, value]) => url.searchParams.set(key, value));
  }

  const res = await fetchFor(config.home, url, {
    method: req.method ?? 'GET',
    headers: {
      'X-Api-Key': config.apiKey,
      'Content-Type': 'application/json',
    },
    body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
    signal: AbortSignal.timeout(60_000),
  });

  if (!res.ok) {
    throw new Error(`${req.path} failed: ${res.status} ${res.statusText}`);
  }

  const text = await res.text();
  return text ? (JSON.parse(text) as T) : (undefined as T);
}
