// Settings > Admin (server/src/adminRoutes.ts): what's going on, and every signed-in device.
import { apiFetch } from './backendApi';
import { formatRelativeTime } from './format';
import type { Limits } from './users';

export interface AdminDevice {
  id: string;
  /** What the admin calls it, or else what it says it is. */
  name: string;
  model: string;
  kind: 'tv' | 'phone' | 'tablet' | 'computer' | 'unknown';
  version?: string;
  seen?: number;
  away?: boolean;
  account: string;
  /** The one it last watched as. */
  profile?: string;
  profiles: { id: string; name: string }[];
  lock?: { id: string; name: string };
  limits: Limits;
  /** Used instead away from home. Anything missing is the same as at home. */
  awayLimits: Limits;
  /** "1080p and 20 Mbps", or empty. */
  limitText: string;
  /** The limits are a preference: something bigger still plays when that's all there is. */
  prefer: boolean;
  /** Always or never. Missing: up to the device. */
  noDts?: boolean;
  blocked: boolean;
  /** What's set on the device itself. `only`: for this device, not everywhere that profile is used. */
  own?: { known: boolean; noDts: boolean; /** What it goes by where the admin set nothing, as the profile using it. 0 = no limit, -1 = the same on mobile data. */ now?: Record<'maxHeight' | 'maxMbps' | 'cellHeight' | 'cellMbps', number>; profiles: { id: string; name: string; text: string; only: boolean }[] };
  /** The one you're using. */
  here: boolean;
  watching?: string;
  /** Left over from an earlier sign-in, or not used for a week (server/src/devices.ts). */
  old?: boolean;
}
export interface AdminState {
  watching: { key: string; who: string; title: string; type: string; season?: number; episode?: number; device: string; state?: 'playing' | 'paused' | 'loading'; percent: number; away: boolean }[];
  kept: { ready: { movie: boolean; tv: boolean }; free: number; size: number; titles: number; saving: number; stuck: number };
  accounts: number;
  devices: AdminDevice[];
  /** Only from a Windows server, which updates itself (server/src/selfUpdate.ts). */
  server?: ServerUpdate;
}
export interface ServerUpdate {
  version: string;
  /** One that's newer than this. */
  newest?: string;
  /** Does it by itself at night. */
  auto: boolean;
  busy: boolean;
  step?: 'downloading' | 'installing';
  /** Why the last try didn't work. */
  failed?: string;
  /** Why it couldn't look for one. */
  wrong?: string;
}
export interface DeviceChange {
  name?: string;
  limits?: Limits;
  awayLimits?: Limits;
  prefer?: boolean;
  noDts?: boolean | null;
  blocked?: boolean;
  /** A profile's id, or null to let it go. */
  lock?: string | null;
}

export const loadAdmin = () => apiFetch<AdminState>('/api/admin');
export const changeDevice = (id: string, body: DeviceChange) => apiFetch<AdminDevice[]>(`/api/admin/devices/${id}`, { method: 'PATCH', body });
export const signOutDevice = (id: string) => apiFetch<AdminDevice[]>(`/api/admin/devices/${id}`, { method: 'DELETE' });

export const lookForUpdate = () => apiFetch<ServerUpdate>('/api/admin/server/look', { method: 'POST' });
export const updateServer = () => apiFetch<ServerUpdate>('/api/admin/server/update', { method: 'POST' });
export const setAutoUpdate = (on: boolean) => apiFetch<ServerUpdate>('/api/admin/server/auto', { method: 'PUT', body: { on } });

export const signOutOld = () => apiFetch<AdminDevice[]>('/api/admin/devices/old', { method: 'DELETE' });

/** It has said what it is. The rest signed in before 0.3.81 and haven't been back. */
export const isKnown = (d: AdminDevice) => d.here || !!d.seen;
const WEEK = 7 * 86_400_000;
/** Not used for a week, so out of the way. */
export const isOld = (d: AdminDevice, now = Date.now()) => !d.here && (!d.seen || now - d.seen > WEEK);
export const seenText = (d: AdminDevice, now = Date.now()) => (!d.seen ? 'Not used lately' : now - d.seen < 120_000 ? 'Active now' : `Last used ${formatRelativeTime(new Date(d.seen).toISOString())}`);
/** What the admin set for it. */
export const rulesText = (d: AdminDevice) => [d.blocked && 'Playing is off', d.lock && `Locked to ${d.lock.name}`, d.limitText && `${d.prefer ? 'Prefers' : 'Limited to'} ${d.limitText}`, d.noDts !== undefined && (d.noDts ? 'Avoids DTS' : 'DTS allowed')].filter(Boolean).join(' · ');
