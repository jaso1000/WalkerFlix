// Per-profile drawer/section label overrides - lets a Settings config page
// rename its nav section (e.g. renaming "TV Shows" to something else)
// without changing the underlying `SectionId` used throughout the app.
import { apiFetch } from './backendApi';

export type SectionId = 'discover' | 'library' | 'shows' | 'movies' | 'spin' | 'stats' | 'franchises' | 'infinidysk' | 'settings';

// Labels shown when a profile has no override for a given section.
export const DEFAULT_SECTION_NAMES: Record<SectionId, string> = {
  discover: 'Discover',
  library: 'Home',
  shows: 'TV Shows',
  movies: 'Movies',
  spin: 'Spin',
  stats: 'Stats',
  franchises: 'Franchises',
  infinidysk: 'InfiniDysk',
  settings: 'Settings',
};


// Only sections the user actually renamed are present here - anything
// missing falls back to `DEFAULT_SECTION_NAMES`. On web this is stored
// server-side (see server/src/configRoutes.ts) rather than AsyncStorage, so
// it's shared across any browser logged into the same instance rather than
// diverging per-browser.
export async function getSectionNameOverrides(profileId: string): Promise<Partial<Record<SectionId, string>>> {
  return apiFetch<Partial<Record<SectionId, string>>>(`/api/section-names/${profileId}`);
}

export async function setSectionNameOverrides(
  profileId: string,
  overrides: Partial<Record<SectionId, string>>
): Promise<void> {
  await apiFetch(`/api/section-names/${profileId}`, { method: 'PUT', body: overrides });
}
