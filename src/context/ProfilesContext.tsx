// Top-level provider for Server Profiles - owns the list of profiles and
// which one is active. Every other profile-scoped context/screen
// (ServersContext, SectionNamesContext, ServiceEnabledContext, startup
// screen) reads `activeProfileId` from here and re-fetches its own
// profile-scoped data whenever it changes, which is what makes switching
// profiles feel like a live app-wide reload without an actual restart.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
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

  // These three all read `profiles` via the functional setState form (not
  // the closed-over `profiles` variable) and persist whatever that produces.
  // Callers like the restore flow call addProfile immediately followed by
  // renameProfile in the same handler, before React has re-rendered with the
  // new list - closing over `profiles` directly meant renameProfile's `next`
  // was computed from a stale (pre-add) snapshot, silently dropping the
  // just-added profile when it persisted.
  // Creates a new profile and immediately switches to it (used by both
  // "New Profile" and the restore-from-backup flow, which calls this then
  // `renameProfile` right after - see the stale-closure note above).
  const addProfile = useCallback(
    async (name: string, extra: Partial<Omit<Profile, 'id' | 'name'>> = {}, opts: { switchTo?: boolean } = {}) => {
      const id = newProfileId();
      let next: Profile[] = [];
      setProfilesState((prev) => {
        next = [...prev, { ...extra, color: extra.color ?? prev.length, id, name: name.trim() || 'New Profile' }];
        return next;
      });
      await persistProfiles(next);
      if (opts.switchTo !== false) await switchProfile(id);
      return id;
    },
    [switchProfile]
  );

  const updateProfile = useCallback(async (id: string, patch: Partial<Omit<Profile, 'id'>>) => {
    let next: Profile[] = [];
    setProfilesState((prev) => {
      next = prev.map((p) => {
        if (p.id !== id) return p;
        const merged: Profile = { ...p, ...patch };
        // undefined in the patch means "remove it"
        (Object.keys(patch) as (keyof typeof patch)[]).forEach((k) => patch[k] === undefined && delete merged[k]);
        return merged;
      });
      return next;
    });
    await persistProfiles(next);
  }, []);

  // Renames an existing profile in place; a blank/whitespace-only name is
  // silently ignored rather than saved.
  const renameProfile = useCallback(async (id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    let next: Profile[] = [];
    setProfilesState((prev) => {
      next = prev.map((p) => (p.id === id ? { ...p, name: trimmed } : p));
      return next;
    });
    await persistProfiles(next);
  }, []);

  const moveProfile = useCallback(async (id: string, to: number) => {
    let next: Profile[] = [];
    setProfilesState((prev) => {
      // A profile without a colour of its own gets one from its place in the list: keep the one it has.
      const fixed = prev.map((p, i) => ({ ...p, color: p.color ?? i }));
      next = fixed.filter((p) => p.id !== id);
      next.splice(to, 0, ...fixed.filter((p) => p.id === id));
      return next;
    });
    await persistProfiles(next);
  }, []);

  // Deletes a profile, refusing to delete the last remaining one (the app
  // always needs at least one profile to function). If the deleted profile
  // was the active one, switches to whichever profile is now first in line.
  const deleteProfile = useCallback(
    async (id: string) => {
      let next: Profile[] = [];
      let skipped = false;
      setProfilesState((prev) => {
        if (prev.length <= 1) {
          skipped = true;
          return prev;
        }
        // Profiles that used this one's services keep working: they take over its services' owner
        // (a copy isn't possible here), so point them at the first remaining full profile.
        const rest = prev.filter((p) => p.id !== id);
        const owner = rest.find((p) => !p.servicesFrom) ?? rest[0];
        next = rest.map((p) => (p.servicesFrom === id ? { ...p, servicesFrom: owner.id === p.id ? undefined : owner.id } : p));
        return next;
      });
      if (skipped) return;
      await persistProfiles(next);
      if (activeProfileId === id) {
        await switchProfile(next[0].id);
      }
    },
    [activeProfileId, switchProfile]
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
