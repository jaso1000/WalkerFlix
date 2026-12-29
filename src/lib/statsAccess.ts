// What the admin allows this profile: seeing Stats (Settings > Who Can See Stats) and adding to other
// people's lists (Settings > Add to Others' Lists). The admin's own profile can do both. The server decides.
import { useEffect, useState } from 'react';
import { useProfiles } from '../context/ProfilesContext';
import { apiFetch } from './backendApi';
import { usesServer } from './serverMode';

const last: Record<string, string[]> = {};

/** null until it's known. */
function useAccess(path: string): boolean | null {
  const { activeProfile, loading } = useProfiles();
  const [ids, setIds] = useState<string[] | null>(last[path] ?? null);
  useEffect(() => {
    if (loading) return;
    if (!usesServer()) return setIds([]);
    let current = true;
    apiFetch<{ profiles?: string[] }>(path)
      .then((r) => {
        last[path] = r.profiles ?? [];
        if (current) setIds(last[path]);
      })
      .catch(() => current && setIds((was) => was ?? []));
    return () => {
      current = false;
    };
  }, [path, loading, activeProfile.id]);
  return ids && ids.includes(activeProfile.id);
}

/** Never a kids profile. */
export function useStatsAccess(): boolean | null {
  const { activeProfile } = useProfiles();
  const on = useAccess('/api/stats/access');
  return on && !activeProfile.kids;
}

export const useListAccess = () => useAccess('/api/lists/access');
