// Settings > Accounts: other sign-ins on this server, and what the admin allows them (server/src/limits.ts).
import { apiFetch } from './backendApi';

/** Anything missing isn't limited. */
export interface Limits {
  maxHeight?: number;
  /** For each device playing. */
  maxMbps?: number;
  /** Devices playing at once. */
  maxStreams?: number;
}

export interface AppUser {
  id: string;
  username: string;
  role: 'admin' | 'user';
  createdAt: string;
  /** Uses the admin's services. */
  shared: boolean;
  /** May use addresses on the home network. */
  home: boolean;
  limits: Limits;
}

// The same choices as the apps (native/.../ui/UsersScreen.kt).
type Choice = { value: number | undefined; label: string };
export const LIMIT_HEIGHTS: Choice[] = [
  { value: undefined, label: 'No limit' },
  { value: 1080, label: '1080p' },
  { value: 720, label: '720p' },
  { value: 480, label: '480p' },
];
export const LIMIT_MBPS: Choice[] = [{ value: undefined, label: 'No limit' }, ...[40, 25, 15, 10, 8, 5, 3].map((n) => ({ value: n, label: `${n} Mbps` }))];
export const LIMIT_STREAMS: Choice[] = [{ value: undefined, label: 'No limit' }, ...[1, 2, 3, 4, 5].map((n) => ({ value: n, label: n === 1 ? '1 device' : `${n} devices` }))];
const labelOf = (list: Choice[], v: number | undefined, unit: string) => list.find((o) => o.value === v)?.label ?? `${v} ${unit}`;
export const heightLabel = (l: Limits) => labelOf(LIMIT_HEIGHTS, l.maxHeight, 'p');
export const mbpsLabel = (l: Limits) => labelOf(LIMIT_MBPS, l.maxMbps, 'Mbps');
export const streamsLabel = (l: Limits) => labelOf(LIMIT_STREAMS, l.maxStreams, 'devices');

/** "1080p · 15 Mbps · 2 devices" */
export const limitsText = (l: Limits) => [l.maxHeight && heightLabel(l), l.maxMbps && mbpsLabel(l), l.maxStreams && streamsLabel(l)].filter(Boolean).join(' · ');

export const listUsers = () => apiFetch<AppUser[]>('/api/auth/users');
export const createUser = (body: { username: string; password: string; shared: boolean; home: boolean; limits: Limits }) => apiFetch<AppUser>('/api/auth/users', { method: 'POST', body });
export const changeUser = (id: string, body: { password?: string; shared?: boolean; home?: boolean; limits?: Limits }) => apiFetch<AppUser>(`/api/auth/users/${id}`, { method: 'PATCH', body });
export const deleteUser = (id: string) => apiFetch<void>(`/api/auth/users/${id}`, { method: 'DELETE' });
