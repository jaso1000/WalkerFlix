// Calls to InfiniDysk's API, by way of the server's proxy (webProxy.ts), which adds the key.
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
  if (!serviceName) throw new ArrApiError('arrFetch called on web without a serviceName - this is a bug.');
  return webProxyFetch<T>(serviceName, config, { path, method: options.method, params: options.params, body: options.body });
}
