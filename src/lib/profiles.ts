// Storage for the list of profiles themselves (id/name pairs) and which one
// is currently active - NOT the profile-scoped data those profiles actually
// hold (that lives behind `profileKey()` in each profile-scoped module).
// `ProfilesContext.tsx` is the only consumer that should call these directly.
//
// On web, this list must live server-side (not browser storage) even though
// it isn't sensitive data itself: every service config in the encrypted
// backend store (server/src/store.ts) is keyed by profile id, so a second
// browser logging into the same instance needs to see the same profile list
// the first one created - a per-browser localStorage copy would silently
// diverge. The backend's GET/PUT /api/profiles mirror this file's whole-list
// get/set contract exactly, so ProfilesContext.tsx needs no changes.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { KidsLevel } from './contentRating';
import { usesServer } from './serverMode';
import { apiFetch } from './backendApi';
import { DEFAULT_PROFILE_ID } from './profileStorage';

export interface Profile {
  id: string;
  name: string;
  /** Kids profile: hides anything rated above this (src/lib/contentRating.ts). */
  kids?: KidsLevel;
  /** A kids profile that only gets what's on its My List: no search or browsing, and someone else adds to it. */
  listOnly?: boolean;
  /** Sections a kids profile goes without (Edit profile). */
  noSpin?: boolean;
  noFranchises?: boolean;
  /** 4-digit PIN asked for when switching to this profile (a household lock, not security). */
  pin?: string;
  /** Use another profile's services (TMDB, InfiniDysk, indexers) instead of its own - so a kids or
   *  family member's profile works without setting everything up again. My List / watch history
   *  stay its own. */
  servicesFrom?: string;
  /** Avatar colour (index into PROFILE_COLORS). */
  color?: number;
  /** A picture from PROFILE_AVATARS, shown on the colour. */
  avatar?: string;
  /** An uploaded photo: a small square JPEG as a data: URL (src/lib/profilePhoto.ts). Wins over `avatar`. */
  photo?: string;
}

export const onlyList = (p: Profile) => !!p.kids && !!p.listOnly;
/** With only a list there's nothing to browse, so that has no Franchises either. */
export const goesWithout = (p: Profile): ('spin' | 'franchises')[] => (p.kids ? [...(p.noSpin ? (['spin'] as const) : []), ...(p.noFranchises || p.listOnly ? (['franchises'] as const) : [])] : []);

export const PROFILE_COLORS = ['#5B8DEF', '#E5A00D', '#E0567A', '#3DBE8B', '#9B6CF0', '#F0784A', '#2FB5C9', '#C2C94A'];
// The fun defaults: emoji, so they look right on every platform (TV included) without image files.
export const PROFILE_AVATARS = ['🦊', '🐼', '🐯', '🦁', '🐸', '🐙', '🦄', '🐶', '🐱', '🐨', '🐵', '🐧', '🦖', '🦈', '🐝', '🦉', '👾', '🤖', '👻', '🚀', '🦸', '🧙', '🎮', '⚽', '🍕', '🍩', '🌈', '⭐'];
export const profileColor = (p: Profile, i = 0) => PROFILE_COLORS[(p.color ?? i) % PROFILE_COLORS.length];

const PROFILES_KEY = 'walkerlab_profiles';
const ACTIVE_PROFILE_KEY = 'walkerlab_active_profile_id';

// Every install starts with exactly one profile - the implicit "default" one
// that aliases to the pre-profiles legacy storage keys (see `profileKey()`).
const DEFAULT_PROFILES: Profile[] = [{ id: DEFAULT_PROFILE_ID, name: 'Home Lab' }];

export async function getProfiles(): Promise<Profile[]> {
  if (usesServer()) {
    const profiles = await apiFetch<Profile[]>('/api/profiles');
    return profiles.length > 0 ? profiles : DEFAULT_PROFILES;
  }
  const raw = await AsyncStorage.getItem(PROFILES_KEY);
  if (!raw) return DEFAULT_PROFILES;
  const parsed = JSON.parse(raw) as Profile[];
  return parsed.length > 0 ? parsed : DEFAULT_PROFILES;
}

export async function setProfiles(profiles: Profile[]): Promise<void> {
  if (usesServer()) {
    await apiFetch('/api/profiles', { method: 'PUT', body: profiles });
    return;
  }
  await AsyncStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
}

// The active profile is per device (who's watching THIS screen) - switching to the kids profile on
// the TV mustn't switch your phone too. The server's copy is only the starting point for a new device.
const DEVICE_ACTIVE_KEY = 'walkerplay_device_active_profile';
export async function getActiveProfileId(): Promise<string> {
  if (usesServer()) {
    const local = await AsyncStorage.getItem(DEVICE_ACTIVE_KEY);
    if (local) return local;
    const res = await apiFetch<{ id: string }>('/api/profiles/active');
    return res.id;
  }
  const raw = await AsyncStorage.getItem(ACTIVE_PROFILE_KEY);
  return raw ?? DEFAULT_PROFILE_ID;
}

export async function setActiveProfileId(id: string): Promise<void> {
  if (usesServer()) {
    await AsyncStorage.setItem(DEVICE_ACTIVE_KEY, id);
    await apiFetch('/api/profiles/active', { method: 'PUT', body: { id } });
    return;
  }
  await AsyncStorage.setItem(ACTIVE_PROFILE_KEY, id);
}

// Generates a short, collision-resistant id for a newly created profile
// (timestamp + random suffix, both base36) - good enough for a single-user
// local app, no need for a real UUID library. Used on web too (the client
// still assigns the id, matching native, rather than the backend assigning
// one - see configRoutes.ts's comment).
export function newProfileId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
