// Per-profile "which screen opens first" setting - Settings can't itself be
// the startup screen (hence excluding 'settings' from `SectionId`), since
// there'd be nothing useful to land on immediately after opening the app.
import { apiFetch } from './backendApi';
import { SectionId } from './sectionNames';

export type StartupSectionId = Exclude<SectionId, 'settings'>;

export const DEFAULT_STARTUP_SCREEN: StartupSectionId = 'library';


// Maps each eligible section to the Expo Router path it opens on launch.
const ROUTE_FOR: Record<StartupSectionId, string> = {
  discover: '/library', // merged into Home
  library: '/library',
  shows: '/shows',
  movies: '/movies',
  spin: '/spin',
  stats: '/stats',
  franchises: '/franchises',
  infinidysk: '/infinidysk',
};

// Guards against a stored value that no longer maps to a real section (e.g.
// after a code change), falling back to the default rather than crashing
// the router.
const VALID_IDS = new Set<string>(Object.keys(ROUTE_FOR));

// On web this is stored server-side (see server/src/configRoutes.ts) rather
// than AsyncStorage, so it's shared across any browser logged into the same
// instance.
export async function getStartupScreen(profileId: string): Promise<StartupSectionId> {
  const res = await apiFetch<{ id: StartupSectionId | null }>(`/api/startup-screen/${profileId}`);
  return res.id && VALID_IDS.has(res.id) ? res.id : DEFAULT_STARTUP_SCREEN;
}

export async function setStartupScreen(profileId: string, id: StartupSectionId): Promise<void> {
  await apiFetch(`/api/startup-screen/${profileId}`, { method: 'PUT', body: { id } });
}

export function startupRoute(id: StartupSectionId): string {
  return ROUTE_FOR[id];
}
