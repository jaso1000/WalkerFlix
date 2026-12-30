// Each profile's service addresses. The keys and passwords stay on the server, encrypted
// (server/src/store.ts), and never come back to the browser: it's only told whether there is one.
import { ServiceConfig, ServiceName } from '../api/types';
import { apiFetch } from './backendApi';

// Shape of GET /api/config/:profileId/:service's response - see
// server/src/configRoutes.ts. Never carries `apiKey`/`password` themselves.
interface RedactedConfigResponse {
  isConfigured: boolean;
  baseUrl?: string;
  hasApiKey?: boolean;
  builtIn?: boolean;
  hasPassword?: boolean;
  username?: string;
  trustedCertFingerprint?: string;
}

export async function getServiceConfig(profileId: string, name: ServiceName): Promise<ServiceConfig | null> {
  const res = await apiFetch<RedactedConfigResponse>(`/api/config/${profileId}/${name}`);
  if (!res.isConfigured) return null;
  return {
    baseUrl: res.baseUrl ?? '',
    // Real secrets never leave the backend - these are blank placeholders;
    // `hasApiKey`/`hasPassword` tell the Settings screen a secret IS set
    // server-side so it can show "configured - leave blank to keep" instead
    // of implying nothing's saved.
    apiKey: '',
    username: res.username,
    password: res.hasPassword ? '' : undefined,
    trustedCertFingerprint: res.trustedCertFingerprint,
    isConfigured: true,
    hasApiKey: res.hasApiKey,
    builtIn: res.builtIn,
    hasPassword: res.hasPassword,
    profileId,
  };
}

// A blank `apiKey`/`password` here means "leave whatever's already stored
// alone" (mirrors the backend's own PUT contract in configRoutes.ts) -
// there's deliberately no separate "did the user touch this field" tracking
// needed client-side, since "blank" and "unchanged" already mean the same
// thing on both ends of this call.
export async function setServiceConfig(profileId: string, name: ServiceName, config: ServiceConfig): Promise<void> {
  await apiFetch(`/api/config/${profileId}/${name}`, {
    method: 'PUT',
    body: {
      baseUrl: config.baseUrl,
      apiKey: config.apiKey || undefined,
      username: config.username,
      password: config.password || undefined,
      trustedCertFingerprint: config.trustedCertFingerprint,
    },
  });
}

export async function clearServiceConfig(profileId: string, name: ServiceName): Promise<void> {
  await apiFetch(`/api/config/${profileId}/${name}`, { method: 'DELETE' });
}
