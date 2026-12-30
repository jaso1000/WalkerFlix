// Per-profile enabled/disabled flags for each service - a disabled service's
// nav section is hidden from navigation entirely (see `sectionEnabled` in
// `serviceMeta.ts`).
import { ServiceName } from '../api/types';
import { apiFetch } from './backendApi';


// Absent from the stored overrides means enabled - only explicit `false`
// entries are persisted, so existing installs default to everything on. On
// web this is stored server-side (see server/src/configRoutes.ts) rather
// than AsyncStorage, so it's shared across any browser logged into the same
// instance.
export async function getServiceEnabledOverrides(profileId: string): Promise<Partial<Record<ServiceName, boolean>>> {
  return apiFetch<Partial<Record<ServiceName, boolean>>>(`/api/service-enabled/${profileId}`);
}

export async function setServiceEnabledOverrides(
  profileId: string,
  overrides: Partial<Record<ServiceName, boolean>>
): Promise<void> {
  await apiFetch(`/api/service-enabled/${profileId}`, { method: 'PUT', body: overrides });
}
