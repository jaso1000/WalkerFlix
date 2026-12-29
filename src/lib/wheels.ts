// Spin's wheels: named sets of titles to pick from at random (app/spin.tsx, app/spin/*), kept on the
// server per profile (server/src/configRoutes.ts "Spin wheels"), and the rules of a spin itself.
// The native apps have the same rules in native/.../data/Wheels.kt - change both together.
import { apiFetch } from './backendApi';
import type { MediaType } from './watchState';

export interface WheelItem {
  /** `movie-603`: unique within a wheel. */
  id: string;
  mediaType: MediaType;
  tmdbId: number;
  title: string;
  posterUrl?: string;
}

export interface Wheel {
  id: string;
  name: string;
  items: WheelItem[];
  removeAfterSpin: boolean;
  /** The account's other profiles can see, change and delete it. Never shown on kids profiles. */
  shared: boolean;
  createdAt: string;
  updatedAt: string;
}

export const wheelItem = (x: { type: MediaType; tmdbId: number; title: string; poster?: string | null }): WheelItem => ({
  id: `${x.type}-${x.tmdbId}`,
  mediaType: x.type,
  tmdbId: x.tmdbId,
  title: x.title,
  posterUrl: x.poster ?? undefined,
});

export const wheelItemHref = (item: WheelItem) => `/discover/${item.mediaType}/${item.tmdbId}`;

/** A shared wheel could hold anything, so a kids profile only gets its own. */
export async function getWheels(profileId: string, kids: boolean): Promise<Wheel[]> {
  const all = await apiFetch<Wheel[]>(`/api/wheels/${profileId}`);
  return kids ? all.filter((w) => !w.shared) : all;
}

export async function saveWheel(profileId: string, wheel: Wheel): Promise<void> {
  await apiFetch(`/api/wheels/${profileId}/${wheel.id}`, { method: 'PUT', body: wheel });
}

export async function deleteWheel(profileId: string, wheelId: string): Promise<void> {
  await apiFetch(`/api/wheels/${profileId}/${wheelId}`, { method: 'DELETE' });
}

export const newWheelId = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// --- The spin -------------------------------------------------------------
// A strip of the wheel's posters, repeated for some laps, slides under a pointer and slows to a stop
// on a title picked beforehand. 45% of the time (3 titles or more) it's one of four near misses.
export const SPIN_MS = 5200;
const MAX_LAPS = 16;
const MIN_LAPS = 6;

export const lapsFor = (n: number) => Math.max(MIN_LAPS, Math.min(MAX_LAPS, Math.floor((MAX_LAPS * 30) / Math.max(1, n))));

/** One move of the strip: to the tile `to` (counted over all laps). */
export interface SpinMove {
  to: number;
  ms: number;
  ease: 'out' | 'inOut' | 'inOutQuad';
}

export function planSpin(count: number, target: number, random: () => number = Math.random): SpinMove[] {
  const upTo = (n: number) => Math.floor(random() * n);
  const laps = lapsFor(count);
  const end = (laps - 3 - upTo(2)) * count + target;
  const kind = count >= 3 && random() < 0.45 ? 1 + upTo(4) : 0;
  const move = (to: number, share: number, ease: SpinMove['ease']): SpinMove => ({ to: Math.max(0, Math.min(laps * count - 1, to)), ms: SPIN_MS * share, ease });
  switch (kind) {
    case 1: {
      // Brakes hard at a wrong one, then carries on.
      const near = end - (2 + upTo(3));
      const share = 0.55 + random() * 0.15;
      return [move(near, share, 'out'), move(end, 1 - share, 'inOut')];
    }
    case 2: {
      // Two wrong ones.
      const first = end - (7 + upTo(3));
      const second = end - (2 + upTo(3));
      return [move(first, 0.42, 'out'), move(second, 0.33, 'inOut'), move(end, 0.25, 'inOut')];
    }
    case 3:
      // Rolls past, then back.
      return [move(end + 1 + upTo(2), 0.85, 'out'), move(end, 0.15, 'inOutQuad')];
    case 4:
      // Almost stops one short, then creeps on.
      return [move(end - 1, 0.82, 'out'), move(end, 0.18, 'inOut')];
    default:
      return [move(end, 1, 'out')];
  }
}
