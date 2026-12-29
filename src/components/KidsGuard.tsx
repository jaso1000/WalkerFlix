// Kids profiles stay out of anything that could change settings, services or downloads (Settings,
// InfiniDysk, profile setup) - those routes just bounce back home. Also asks
// "Who's watching?" once at launch when there's more than one profile (not on /link, which is only there to sign in a TV).
import { router, usePathname } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useProfiles } from '../context/ProfilesContext';
import { goesWithout, Profile } from '../lib/profiles';
import { backFromDownloads } from '../lib/webDownloads';

const BLOCKED = ['/settings', '/infinidysk', '/profiles', '/setup'];
/** On a device locked to one profile, there's no one else to be either. */
const LOCKED = [...BLOCKED, '/who', '/link'];

export function KidsGuard() {
  const { activeProfile, profiles, loading } = useProfiles();
  const { lock } = useAuth();
  const pathname = usePathname();
  const blocked = [...(lock ? LOCKED : activeProfile.kids ? BLOCKED : []), ...goesWithout(activeProfile).map((s) => `/${s}`)].some((b) => pathname === b || pathname.startsWith(`${b}/`));
  useEffect(() => {
    if (blocked) router.replace('/');
  }, [blocked, pathname]);

  const asked = useRef(false);
  useEffect(() => {
    if (loading || lock || asked.current) return;
    asked.current = true;
    if (backFromDownloads()) return;
    if (profiles.length > 1 && pathname !== '/who' && pathname !== '/link') setTimeout(() => router.push('/who'), 0);
  }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

const HIDDEN = ['settings', 'infinidysk'];
export const hiddenSections = (p: Profile, locked: boolean): string[] => [...(p.kids || locked ? HIDDEN : []), ...goesWithout(p)];
