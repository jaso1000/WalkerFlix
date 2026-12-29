// Limits for what Play picks (Settings > Playback & Quality). Part of the profile's player settings,
// unless the profile has its own for this device: those stay here and win.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { NzbRelease } from '../api/newznab';
import { deviceUnit } from './unit';
import { adminLimits, apiFetch, onAdminLimits } from './backendApi';
import { onMobileData } from './mobileData';
import { usesServer } from './serverMode';
import { getPlayerPrefs, prefsProfile, readJson, usePlayerPrefs } from './subtitlePrefs';

export interface PlaybackPrefs {
  /** Never auto-pick above this height (null = whatever the screen supports). */
  maxHeight: number | null;
  /** Skip releases above this average bitrate when auto-picking (null = no limit). */
  maxMbps: number | null;
}

type Four = { maxHeight: number; maxMbps: number; cellHeight: number; cellMbps: number };
const KEYS = ['maxHeight', 'maxMbps', 'cellHeight', 'cellMbps'] as const;
const limits = (p: { maxHeight: number; maxMbps: number }): PlaybackPrefs => ({ maxHeight: p.maxHeight || null, maxMbps: p.maxMbps || null });

/** What a profile has for this device only. 0 = no limit; missing = whatever the profile has everywhere. */
export type LimitsHere = Partial<Four>;
const hereKey = (id: string) => `walkerflix_device_limits_${id}`;
export async function limitsHere(id: string | null): Promise<LimitsHere | null> {
  const p = id ? await readJson<LimitsHere>(hereKey(id)) : null;
  const out: LimitsHere = {};
  for (const k of KEYS) if (Number.isFinite(p?.[k])) out[k] = p![k];
  return Object.keys(out).length ? out : null;
}
export const setLimitsHere = async (id: string, p: LimitsHere | null) => {
  await (p && KEYS.some((k) => p[k] !== undefined) ? AsyncStorage.setItem(hereKey(id), JSON.stringify(p)) : AsyncStorage.removeItem(hereKey(id)));
  void tellOwn();
};
/** Tells the server what's set here, so the admin can see it (Settings > Admin). */
export async function tellOwn() {
  if (!usesServer()) return;
  try {
    const ids = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(hereKey(''))).map((k) => k.slice(hereKey('').length));
    const all = await Promise.all(ids.map(async (id) => [id, await limitsHere(id)] as const));
    await apiFetch('/api/device/own', { method: 'PUT', body: { device: deviceUnit(), limits: Object.fromEntries(all.filter(([, l]) => l)) } });
  } catch {
    // Only for show; it's sent again next time.
  }
}
const together = (p: Four, here: LimitsHere | null): Four => ({
  maxHeight: here?.maxHeight ?? p.maxHeight,
  maxMbps: here?.maxMbps ?? p.maxMbps,
  cellHeight: here?.cellHeight ?? p.cellHeight,
  cellMbps: here?.cellMbps ?? p.cellMbps,
});

/** What the admin set for this device wins. Its own on mobile data stays, unless the admin set that too. */
const withAdmin = (p: Four): Four => {
  const a = adminLimits();
  return { maxHeight: a.maxHeight || p.maxHeight, maxMbps: a.maxMbps || p.maxMbps, cellHeight: a.onMobile.height ? -1 : p.cellHeight, cellMbps: a.onMobile.mbps ? -1 : p.cellMbps };
};

/** Set while the mobile data limits are what counts: the player passes them on, so what's sent is shrunk to fit. */
let mobile: PlaybackPrefs | null = null;
export const mobileLimits = () => mobile;

/** The limits to play by just now. */
export const getPlaybackPrefs = async (): Promise<PlaybackPrefs> => {
  const [everywhere, here] = await Promise.all([getPlayerPrefs(), prefsProfile().then(limitsHere)]);
  const p = withAdmin(together(everywhere, here));
  const own = p.cellHeight >= 0 || p.cellMbps >= 0;
  mobile = own && (await onMobileData()) ? limits({ maxHeight: p.cellHeight >= 0 ? p.cellHeight : p.maxHeight, maxMbps: p.cellMbps >= 0 ? p.cellMbps : p.maxMbps }) : null;
  return mobile ?? limits(p);
};

/** The release to carry on with. One picked for mobile data isn't what anyone wants back on Wi-Fi. */
export const lastRelease = (r: { release?: NzbRelease; chosen?: boolean }) => (r.chosen || mobile || !r.release?.small ? r.release : undefined);
/** The one to save with the progress. On mobile data a better one from before is kept for next time. */
export const releaseToKeep = (r: { release?: NzbRelease; chosen?: boolean }, played: NzbRelease): NzbRelease =>
  r.chosen || !mobile ? played : r.release && !r.release.small ? r.release : { ...played, small: true };

/** `here`: this device has its own. `setHere(true)` starts from what the profile has; false goes back to that. */
export function usePlaybackPrefs() {
  const [saved, update] = usePlayerPrefs();
  const [own, setOwn] = useState<LimitsHere | null>(null);
  useEffect(() => {
    void prefsProfile().then(limitsHere).then(setOwn);
  }, []);
  const all = together(saved, own);
  const keep = (p: LimitsHere | null) => {
    setOwn(p);
    void prefsProfile().then((id) => (id ? setLimitsHere(id, p) : undefined));
  };
  const change = (p: Partial<Four>) => (own ? keep({ ...all, ...p }) : update(p));
  return {
    prefs: limits(all),
    setPrefs: (p: PlaybackPrefs) => change({ maxHeight: p.maxHeight ?? 0, maxMbps: p.maxMbps ?? 0 }),
    /** On mobile data: 0 = no limit, -1 = as on Wi-Fi. */
    cell: { height: all.cellHeight, mbps: all.cellMbps },
    setCell: (p: { height: number; mbps: number }) => change({ cellHeight: p.height, cellMbps: p.mbps }),
    here: !!own,
    setHere: (on: boolean) => keep(on ? all : null),
  };
}

/** What the admin set for this device, in words, for Settings to show in place of its own. Undefined where it's up to the device. */
export const useAdminSet = () => {
  const a = useSyncExternalStore(onAdminLimits, adminLimits, adminLimits);
  return {
    height: a.maxHeight ? (a.maxHeight >= 2160 ? '4K' : `${a.maxHeight}p`) : undefined,
    mbps: a.maxMbps ? `${a.maxMbps} Mbps` : undefined,
    onMobile: a.onMobile,
  };
};

export const HEIGHT_OPTIONS: { label: string; value: number | null }[] = [
  { label: 'Best for this screen', value: null },
  { label: '4K', value: 2160 },
  { label: '1080p', value: 1080 },
  { label: '720p', value: 720 },
];

export const MBPS_OPTIONS: { label: string; value: number | null }[] = [
  { label: 'No limit', value: null },
  { label: '80 Mbps (most 4K remuxes)', value: 80 },
  { label: '40 Mbps (4K encodes, 1080p remuxes)', value: 40 },
  { label: '20 Mbps (1080p Blu-ray encodes)', value: 20 },
  { label: '10 Mbps (1080p web)', value: 10 },
  { label: '5 Mbps (720p, mobile data)', value: 5 },
];

/** What a limit for mobile data can be: any of those, or as on Wi-Fi. */
export const SAME_AS_WIFI = 'Same as Wi-Fi';
export const forMobile = (options: typeof HEIGHT_OPTIONS) => [{ label: SAME_AS_WIFI, value: -1 }, ...options.map((o) => ({ label: o.label, value: o.value ?? 0 }))];
