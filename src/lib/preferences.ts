// Small settings kept on this device, for every profile: how lists are sorted, and the region.
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface SortPreference {
  sortKey: string;
  sortAsc: boolean;
}

// `scope` is a caller-chosen string (e.g. "movies", "tvShows") so each list
// screen remembers its own.
const sortKeyFor = (scope: string) => `walkerlab_sort_${scope}`;

// Reads the remembered sort key/direction for a given list screen, or `null`
// if the user hasn't changed it from the default yet.
export async function getSortPreference(scope: string): Promise<SortPreference | null> {
  const raw = await AsyncStorage.getItem(sortKeyFor(scope));
  return raw ? (JSON.parse(raw) as SortPreference) : null;
}

export async function setSortPreference(scope: string, pref: SortPreference): Promise<void> {
  await AsyncStorage.setItem(sortKeyFor(scope), JSON.stringify(pref));
}

// Discover's "streaming availability" region (TMDB watch-provider filter,
// Streaming Service row) - set from Settings > TMDB (Discover)'s "Default
// Region" picker. Falls back to `FALLBACK_WATCH_REGION` when the user
// hasn't picked one yet, not TMDB's own US-centric default - most of this
// app's actual install base isn't in the US.
const DEFAULT_REGION_KEY = 'walkerlab_default_region';
export const FALLBACK_WATCH_REGION = 'AU';

export async function getDefaultRegion(): Promise<string> {
  const raw = await AsyncStorage.getItem(DEFAULT_REGION_KEY);
  return raw || FALLBACK_WATCH_REGION;
}

export async function setDefaultRegion(code: string): Promise<void> {
  await AsyncStorage.setItem(DEFAULT_REGION_KEY, code);
}
