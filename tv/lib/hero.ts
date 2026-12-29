// Which title the TV hero (tv/components/Hero.tsx) shows: whatever poster tile last took focus.
import { useSyncExternalStore } from 'react';

export interface HeroTarget {
  type: 'movie' | 'tv';
  id: number;
  /** An extra line under the title, e.g. Continue Watching's "S2 E8 · 22m left". */
  line?: string;
}

let current: HeroTarget | null = null;
const listeners = new Set<() => void>();

export function setHeroTarget(t: HeroTarget) {
  if (current && current.type === t.type && current.id === t.id && current.line === t.line) return;
  current = t;
  listeners.forEach((l) => l());
}

export const useHeroTarget = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => current
  );
