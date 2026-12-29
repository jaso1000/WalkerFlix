// Tapping a section's nav button (FloatingPill/Sidebar/CompactSidebar) returns
// that section to its home state - e.g. clearing Home's search - whether you're
// in it already or coming from a title opened from that search. Search lives in each screen's own local state, which the nav
// components can't reach, so they broadcast here and each section screen
// opts in via `useSectionReset`.
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';

type Listener = (href: string) => void;

const listeners = new Set<Listener>();

export function useSectionReset(href: string, onReset: () => void) {
  const onResetRef = useRef(onReset);
  useEffect(() => {
    onResetRef.current = onReset;
  });
  useEffect(() => {
    const listener: Listener = (target) => {
      if (target === href) onResetRef.current();
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [href]);
}

export function navigateToSection(href: string) {
  listeners.forEach((listener) => listener(href));
  router.navigate(href as never);
}
