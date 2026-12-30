// Asking the server to play something. It searches the indexers, ranks what they have for this device, hands
// the best to InfiniDysk and moves on to the next if that one fails (server/src/services/playFlow.ts).
import { NzbRelease, SearchTarget } from '../api/newznab';
import { ServiceConfig, ServiceName } from '../api/types';
import { apiFetch } from './backendApi';
import { DeviceCaps } from './deviceCaps';
import { ParsedRelease, parseRelease } from './releaseParse';

type Servers = Partial<Record<ServiceName, ServiceConfig>>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A release with what the server thought of it for this device (server/src/shared/releaseScore.ts). */
export interface ScoredRelease {
  release: NzbRelease;
  parsed: ParsedRelease;
  /** Can't play properly here. */
  problems: string[];
  /** Plays, but not ideally here (bigger than the screen, say). */
  notes: string[];
  /** Estimated bitrate, when the runtime is known. */
  mbps?: number;
  failed?: Failed;
}

export interface StreamReady {
  url: string;
  fileName: string;
  size: number;
  release: NzbRelease;
  /** InfiniDysk's path for the file - the web player asks the server to convert it by this. */
  path: string;
  /** Whose InfiniDysk the server uses. */
  profileId: string;
}

export type StreamStep = 'sending' | 'importing' | 'finding' | 'linking';

/** A release that didn't work before (server/src/failedReleases.ts). */
export interface Failed {
  reason: string;
  at: number;
}
/** Choose release: the server searches and ranks, within what this account may play. */
export async function releasesOnServer(servers: Servers, body: { target: SearchTarget; caps: DeviceCaps; maxMbps?: number | null; runtimeMinutes?: number; converts?: boolean }) {
  const profileId = servers.infinidysk?.profileId;
  if (!profileId) throw new Error('InfiniDysk isn’t set up yet. Add it under Settings.');
  const r = await apiFetch<{ errors: string[]; releases: Omit<ScoredRelease, 'parsed'>[] }>(`/api/play/${profileId}/releases`, { method: 'POST', body });
  return { errors: r.errors, ranked: r.releases.map((x) => ({ ...x, parsed: parseRelease(x.release.title) })) };
}
/** What has failed before, looked up by release (and episode, for a season pack without it). */
export async function loadFailed(servers: Servers, episode?: { season: number; episode: number }): Promise<(r: NzbRelease) => Failed | undefined> {
  const id = servers.infinidysk?.profileId;
  const map = id ? await apiFetch<Record<string, Failed>>(`/api/play/${id}/failed`).catch(() => ({}) as Record<string, Failed>) : {};
  return (r) => {
    const key = `${r.title.toLowerCase()}|${Math.round(r.size / 1e6)}`;
    return map[key] ?? (episode ? map[`${key}|s${episode.season}e${episode.episode}`] : undefined);
  };
}
/** The player gave up on this one: Play passes over it from now on. */
export async function reportFailed(profileId: string, release: NzbRelease, reason: string): Promise<void> {
  await apiFetch(`/api/play/${profileId}/failed`, { method: 'POST', body: { release, reason } }).catch(() => {});
}

interface PlayJob {
  step: 'searching' | StreamStep;
  attempt: number;
  total?: number;
  title?: string;
  stream?: Omit<StreamReady, 'profileId'>;
  error?: string;
}
/** Play on the server, following it until there's a stream or it has run out of releases. */
export async function playOnServer(
  servers: Servers,
  body: { target: SearchTarget; caps: DeviceCaps; maxMbps?: number | null; runtimeMinutes?: number; release?: NzbRelease; fallback?: boolean; needAudio?: string; retry?: boolean; /** The web player already plays what the server converts to fit the account. */ converts?: boolean },
  opts: { onJob: (j: PlayJob) => void; signal: { cancelled: boolean } }
): Promise<StreamReady> {
  const profileId = servers.infinidysk?.profileId;
  if (!profileId) throw new Error('InfiniDysk isn’t set up yet. Add it under Settings.');
  const { id } = await apiFetch<{ id: string }>(`/api/play/${profileId}/start`, { method: 'POST', body });
  const path = `/api/play/${profileId}/start/${id}`;
  let lost = 0;
  for (;;) {
    if (opts.signal.cancelled) {
      void apiFetch(path, { method: 'DELETE' }).catch(() => {});
      throw new Error('Cancelled');
    }
    const j = await apiFetch<PlayJob>(path).catch((e) => {
      // A blip on the way there; the server is still working on it.
      if ((e as { status?: number }).status === 404 || ++lost > 5) throw e;
      return null;
    });
    if (j) {
      lost = 0;
      if (j.error) throw new Error(j.error);
      if (j.stream) return { ...j.stream, profileId };
      opts.onJob(j);
    }
    await sleep(700);
  }
}
