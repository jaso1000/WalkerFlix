// Keep on server (server/src/keepRoutes.ts): titles saved to the server's own drive instead of streamed.
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from './backendApi';
import { formatBytes } from './format';
import type { NzbRelease } from '../api/newznab';
import { parseRelease } from './releaseParse';
import type { ScoredRelease } from './releaseScore';
import type { Failed } from './stream';

export interface KeptItem {
  key: string;
  season?: number;
  episode?: number;
  name?: string;
  airs?: string;
  state: 'waiting' | 'ready' | 'soon';
  /** Why it isn't here yet, or how swapping it for another release went. */
  reason?: string;
  /** The release someone chose didn't work, so it waits to be told what to do. */
  stopped?: boolean;
  /** The release it's from. */
  release?: string;
  size?: number;
  now?: { step: 'searching' | 'importing' | 'copying'; percent: number; bps: number };
}
export interface KeptTitle {
  key: string;
  type: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  poster?: string;
  quality: 720 | 1080 | 2160;
  seasons: number[];
  all: boolean;
  from?: string;
  /** Single episodes, as `1:2`. */
  episodes?: string[];
  ready: number;
  waiting: number;
  soon: number;
  size: number;
  items: KeptItem[];
}
export interface KeepInfo {
  canChange: boolean;
  driveReady?: boolean;
  title: KeptTitle | null;
}
export interface KeepAll {
  ready: { movie: boolean; tv: boolean };
  free: number;
  size: number;
  reserve: number;
  titles: KeptTitle[];
}

// The same choices and words as the apps (native/.../ui/Keep.kt).
export const KEEP_QUALITY = [
  { value: 1080 as const, label: '1080p', detail: 'About 2–4 GB an hour' },
  { value: 720 as const, label: '720p', detail: 'About 1–2 GB an hour' },
  { value: 2160 as const, label: '4K', detail: 'About 8–12 GB an hour' },
];

/** How a film or one episode is getting on. */
export function itemText(i: KeptItem): string {
  if (i.now) return i.now.step === 'copying' ? `Saving it · ${i.now.percent}%` : 'Finding it…';
  if (i.state === 'soon') return 'Saves when it comes out';
  if (i.state === 'ready') return [`Saved · ${formatBytes(i.size ?? 0)}`, i.reason].filter(Boolean).join('\n');
  return i.reason ? `${i.reason}. ${i.stopped ? 'Choose another.' : 'It keeps trying.'}` : 'Waiting its turn';
}

/** How one title is getting on. */
export function keepText(t: KeptTitle): string {
  const going = t.items.find((i) => i.now);
  if (going?.now) {
    const what = going.season !== undefined ? `S${going.season} E${going.episode}` : 'it';
    return going.now.step === 'copying' ? `Saving ${what} · ${going.now.percent}%` : `Finding ${what}…`;
  }
  const stuck = t.items.find((i) => i.reason);
  if (t.type === 'movie') return t.ready || t.soon || stuck ? itemText(t.items[0]) : 'Waiting its turn';
  const parts = [`${t.ready} of ${t.ready + t.waiting} saved`, t.size ? formatBytes(t.size) : '', t.soon ? `${t.soon} still to come` : ''].filter(Boolean).join(' · ');
  return stuck ? `${parts}\nS${stuck.season} E${stuck.episode}: ${stuck.reason}` : parts;
}

export const saveKeep = (key: string, body: { title: string; year?: number; poster?: string; quality: number; seasons?: number[]; all?: boolean; from?: string }) => apiFetch<KeptTitle>(`/api/keep/${key}`, { method: 'PUT', body });
/** Which part of a title: none for a film, a season of a show, or one episode. */
export interface KeepPart {
  season?: number;
  episode?: number;
}
/** What there is to choose from. For a season, only releases that have all of it. */
export const keepReleases = (key: string, part: KeepPart) =>
  apiFetch<{ errors: string[]; releases: (Pick<ScoredRelease<NzbRelease>, 'release' | 'problems' | 'notes' | 'mbps'> & { failed?: Failed })[] }>(`/api/keep/${key}/releases`, { method: 'POST', body: part }).then((r) => ({
    errors: r.errors,
    ranked: r.releases.map((x) => ({ ...x, parsed: parseRelease(x.release.title), key: [] as number[] })),
  }));
/** Keeps it as this release, or without one as whichever WalkerFlix picks. */
export const chooseKeep = (key: string, body: KeepPart & { title: string; year?: number; poster?: string; release?: NzbRelease }) => apiFetch<KeptTitle>(`/api/keep/${key}/choose`, { method: 'POST', body });
export const dropKeep = (key: string, o: { files?: boolean } & KeepPart = {}) => apiFetch(`/api/keep/${key}?${o.files ? 'files=1' : ''}${o.season !== undefined ? `&season=${o.season}` : ''}${o.episode !== undefined ? `&episode=${o.episode}` : ''}`, { method: 'DELETE' });
export const retryKeep = (key: string) => apiFetch(`/api/keep/${key}/retry`, { method: 'POST' });

/** One title's state, kept up to date while something is being fetched. */
export function useKeep(key: string | null) {
  const [info, setInfo] = useState<KeepInfo | null>(null);
  const load = useCallback(() => (key ? apiFetch<KeepInfo>(`/api/keep/${key}`).then((i) => setInfo(typeof i?.canChange === 'boolean' ? i : null), () => undefined) : Promise.resolve()), [key]);
  useEffect(() => {
    setInfo(null);
    void load();
  }, [load]);
  const waiting = !!info?.title?.waiting;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [waiting, load]);
  return { info, load };
}
