// Top-level provider for Server Profiles - owns the list of profiles and
// which one is active. Every other profile-scoped context/screen
// (ServersContext, SectionNamesContext, ServiceEnabledContext, startup
// screen) reads `activeProfileId` from here and re-fetches its own
// profile-scoped data whenever it changes, which is what makes switching
// profiles feel like a live app-wide reload without an actual restart.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { restrictionIsKnown, setContentRestriction } from '../lib/contentRating';
import {
  getActiveProfileId,
  getProfiles,
  newProfileId,
  Profile,
  setActiveProfileId as persistActiveProfileId,
  setProfiles as persistProfiles,
  onlyList,
} from '../lib/profiles';
import { tellOwn } from '../lib/playbackPrefs';
import { setPrefsProfile } from '../lib/subtitlePrefs';
import { inList, isHidden, isLetThrough, loadWatchState, refreshWatchState } from '../lib/watchState';

interface ProfilesContextValue {
  profiles: Profile[];
  activeProfileId: string;
  activeProfile: Profile;
  loading: boolean;
  switchProfile: (id: string) => Promise<void>;
  addProfile: (name: string, extra?: Partial<Omit<Profile, 'id' | 'name'>>, opts?: { switchTo?: boolean }) => Promise<string>;
  /** Kids level, PIN, shared services, colour. */
  updateProfile: (id: string, patch: Partial<Omit<Profile, 'id'>>) => Promise<void>;
  /** Whose services (TMDB/InfiniDysk/indexers) the active profile uses - itself unless it shares
   *  another's. Use this, not activeProfileId, for anything service-config related. */
  servicesProfileId: string;
  renameProfile: (id: string, name: string) => Promise<void>;
  /** Puts a profile at `to` in the list everyone picks from (0 = first). */
  moveProfile: (id: string, to: number) => Promise<void>;
  deleteProfile: (id: string) => Promise<void>;
}

const ProfilesContext = createContext<ProfilesContextValue | undefined>(undefined);

export function ProfilesProvider({ children }: { children: React.ReactNode }) {
  // Default state mirrors `DEFAULT_PROFILES` in `lib/profiles.ts` so the app
  // has something sane to render before the real async load finishes.
  const [profiles, setProfilesState] = useState<Profile[]>([{ id: 'default', name: 'Home Lab' }]);
  // The list as last changed. The changes below work from this rather than from `profiles`, which is
  // only up to date after the next render: Restore adds a profile and renames it straight away.
  const latest = useRef(profiles);
  const [activeProfileId, setActiveProfileIdState] = useState('default');
  const [loading, setLoading] = useState(true);

  // One-time load on mount. Falls back to the first available profile if
  // the previously-active id no longer exists (e.g. it was deleted in a way
  // that didn't go through `deleteProfile`, or storage got out of sync).
  // On a storage read failure, falls back to the default in-memory state
  // (already set above) rather than leaving `loading` stuck `true` forever -
  // every other profile-scoped context/screen gates on this resolving.
  useEffect(() => {
    (async () => {
      try {
        const [loadedProfiles, loadedActiveId] = await Promise.all([getProfiles(), getActiveProfileId()]);
        latest.current = loadedProfiles;
        setProfilesState(loadedProfiles);
        void tellOwn();
        setActiveProfileIdState(loadedProfiles.some((p) => p.id === loadedActiveId) ? loadedActiveId : loadedProfiles[0].id);
      } catch (e) {
        console.error('Failed to load profiles', e);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!loading) setPrefsProfile(activeProfileId);
  }, [loading, activeProfileId]);

  // Changes which profile is active - every profile-scoped context re-reads
  // its own data in response to `activeProfileId` changing, which is what
  // makes this feel like a live full-app reload.
  const switchProfile = useCallback(async (id: string) => {
    setActiveProfileIdState(id);
    await persistActiveProfileId(id);
  }, []);

  /** Changes the list on screen and saves it. */
  const changeList = useCallback(async (change: (list: Profile[]) => Profile[]) => {
    latest.current = change(latest.current);
    setProfilesState(latest.current);
    await persistProfiles(latest.current);
  }, []);

  // Creates a new profile and, unless told not to, switches to it.
  const addProfile = useCallback(
    async (name: string, extra: Partial<Omit<Profile, 'id' | 'name'>> = {}, opts: { switchTo?: boolean } = {}) => {
      const id = newProfileId();
      await changeList((list) => [...list, { ...extra, color: extra.color ?? list.length, id, name: name.trim() || 'New Profile' }]);
      if (opts.switchTo !== false) await switchProfile(id);
      return id;
    },
    [changeList, switchProfile]
  );

  const updateProfile = useCallback(
    (id: string, patch: Partial<Omit<Profile, 'id'>>) =>
      changeList((list) =>
        list.map((p) => {
          if (p.id !== id) return p;
          const merged: Profile = { ...p, ...patch };
          // undefined in the patch means "remove it"
          (Object.keys(patch) as (keyof typeof patch)[]).forEach((k) => patch[k] === undefined && delete merged[k]);
          return merged;
        })
      ),
    [changeList]
  );

  // A blank name is ignored.
  const renameProfile = useCallback(
    async (id: string, name: string) => {
      const trimmed = name.trim();
      if (trimmed) await changeList((list) => list.map((p) => (p.id === id ? { ...p, name: trimmed } : p)));
    },
    [changeList]
  );

  const moveProfile = useCallback(
    (id: string, to: number) =>
      changeList((list) => {
        // A profile without a colour of its own gets one from its place in the list: keep the one it has.
        const fixed = list.map((p, i) => ({ ...p, color: p.color ?? i }));
        const next = fixed.filter((p) => p.id !== id);
        next.splice(to, 0, ...fixed.filter((p) => p.id === id));
        return next;
      }),
    [changeList]
  );

  // Deletes a profile, but never the last one. If it was the active one, switches to the first left.
  const deleteProfile = useCallback(
    async (id: string) => {
      if (latest.current.length <= 1) return;
      await changeList((list) => {
        // Profiles that used this one's services get the first remaining full profile's instead.
        const rest = list.filter((p) => p.id !== id);
        const owner = rest.find((p) => !p.servicesFrom) ?? rest[0];
        return rest.map((p) => (p.servicesFrom === id ? { ...p, servicesFrom: owner.id === p.id ? undefined : owner.id } : p));
      });
      if (activeProfileId === id) await switchProfile(latest.current[0].id);
    },
    [activeProfileId, changeList, switchProfile]
  );

  // Falls back to the first profile if `activeProfileId` briefly points to
  // one that isn't in `profiles` yet (a transient state during a delete).
  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const servicesProfileId =
    activeProfile.servicesFrom && profiles.some((p) => p.id === activeProfile.servicesFrom) ? activeProfile.servicesFrom : activeProfile.id;
  // Kids profiles: the rating filter in src/api/tmdb.ts follows whoever is active.
  setContentRestriction(
    activeProfile.kids,
    onlyList(activeProfile)
      ? {
          has: inList,
          check: async (type, id) => {
            if (inList(type, id)) return true;
            await loadWatchState(activeProfileId);
            if (!inList(type, id)) await refreshWatchState(3000);
            return inList(type, id);
          },
        }
      : null,
    { has: isHidden, lets: isLetThrough, ready: () => loadWatchState(activeProfileId) }
  );
  if (!loading) restrictionIsKnown();

  const value = useMemo(
    () => ({ profiles, activeProfileId, activeProfile, loading, switchProfile, addProfile, updateProfile, renameProfile, moveProfile, deleteProfile, servicesProfileId }),
    [profiles, activeProfileId, activeProfile, loading, switchProfile, addProfile, updateProfile, renameProfile, moveProfile, deleteProfile, servicesProfileId]
  );

  return <ProfilesContext.Provider value={value}>{children}</ProfilesContext.Provider>;
}

// Hook for consuming the active profile / profile list + mutators. Throws
// if called outside `ProfilesProvider` so a missing provider fails loudly
// at the call site instead of silently returning `undefined`.
export function useProfiles() {
  const ctx = useContext(ProfilesContext);
  if (!ctx) throw new Error('useProfiles must be used within a ProfilesProvider');
  return ctx;
}
