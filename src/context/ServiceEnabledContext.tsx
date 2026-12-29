// Provides the active profile's per-service enabled/disabled flags app-wide -
// AdaptiveNav reads this to decide which nav sections to show at all.
// Re-loads whenever the active profile changes.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ServiceName } from '../api/types';
import { getServiceEnabledOverrides, setServiceEnabledOverrides } from '../lib/serviceEnabled';
import { useProfiles } from './ProfilesContext';

type Overrides = Partial<Record<ServiceName, boolean>>;

interface ServiceEnabledContextValue {
  isEnabled: (name: ServiceName) => boolean;
  setEnabled: (name: ServiceName, enabled: boolean) => void;
}

const ServiceEnabledContext = createContext<ServiceEnabledContextValue | undefined>(undefined);

export function ServiceEnabledProvider({ children }: { children: React.ReactNode }) {
  const { servicesProfileId: activeProfileId } = useProfiles(); // a shared-services profile reads its owner's
  const [overrides, setOverrides] = useState<Overrides>({});

  // Tracks the most recently *requested* profileId, checked again after
  // each load resolves - `ProfilesContext` starts at a placeholder
  // 'default' id before its own async load resolves the real one, so on
  // every fresh page load two requests race: an early one for 'default'
  // and a follow-up one for the real profile. Without this guard, if the
  // 'default' request happened to resolve *after* the real one (ordinary
  // network jitter, no special conditions needed), its near-certainly-empty
  // overrides would overwrite the real, just-loaded state in memory.
  const latestRequestRef = useRef(activeProfileId);

  // Only reads. Saving is up to setEnabled: writing back whatever was loaded would undo a change made
  // meanwhile on another device.
  useEffect(() => {
    latestRequestRef.current = activeProfileId;
    (async () => {
      const result = await getServiceEnabledOverrides(activeProfileId);
      if (latestRequestRef.current !== activeProfileId) return; // superseded by a newer request
      setOverrides(result);
    })();
  }, [activeProfileId]);

  // Everything's on unless it was switched off, so only an explicit `false` is kept.
  const isEnabled = useCallback((name: ServiceName) => overrides[name] ?? true, [overrides]);

  const setEnabled = useCallback(
    (name: ServiceName, enabled: boolean) => {
      setOverrides((prev) => {
        const next = { ...prev };
        if (enabled) delete next[name];
        else next[name] = false;
        setServiceEnabledOverrides(activeProfileId, next);
        return next;
      });
    },
    [activeProfileId]
  );

  const value = useMemo(() => ({ isEnabled, setEnabled }), [isEnabled, setEnabled]);

  return <ServiceEnabledContext.Provider value={value}>{children}</ServiceEnabledContext.Provider>;
}

// Hook for checking/toggling per-service enabled state for the active profile.
export function useServiceEnabled() {
  const ctx = useContext(ServiceEnabledContext);
  if (!ctx) throw new Error('useServiceEnabled must be used within a ServiceEnabledProvider');
  return ctx;
}
