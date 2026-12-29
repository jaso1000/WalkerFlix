// How every service is called when there's a server (always on the web): through the server's proxy,
// which holds the real address and key of each service (server/src/proxyRoutes.ts). The browser never
// has them (see storage.ts).
import { apiFetch } from '../lib/backendApi';
import { ServiceConfig, ServiceName } from './types';

export interface WebProxyRequest {
  path: string;
  method?: string;
  params?: Record<string, string>;
  body?: unknown;
}

export async function webProxyFetch<T>(service: ServiceName, config: ServiceConfig, request: WebProxyRequest): Promise<T> {
  if (!config.profileId) {
    throw new Error(`Missing profileId on ${service}'s config for a web proxy request - this is a bug.`);
  }
  const send = () => apiFetch<T>(`/api/proxy/${config.profileId}/${service}`, {
    method: 'POST',
    body: {
      ...request,
      // The server puts these over what it has saved. They're the same or blank, except in Settings'
      // Test, which has to try what's just been typed and not saved yet.
      configOverride: {
        baseUrl: config.baseUrl,
        apiKey: config.apiKey,
        username: config.username,
        password: config.password,
        trustedCertFingerprint: config.trustedCertFingerprint,
      },
    },
  });
  // Browsing only reads, so a hiccup (the server restarting, say) is worth one more go.
  if (service !== 'tmdb' && service !== 'omdb') return send();
  return send().catch(async (e: { status?: number }) => {
    if (e.status !== undefined && e.status < 502) throw e;
    await new Promise((ok) => setTimeout(ok, 1500));
    return send();
  });
}
