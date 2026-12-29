// What the player screen is asked to play, and the hook that gets it from
// "a title" to "a URL the video player can open". Shared by the phone and TV
// player screens; only their UI differs.
//
// The request is handed over in memory (setPlayRequest, then navigate to
// /player): it carries objects - the chosen release - that don't fit in URL
// params. A player opened with no request (e.g. a reload on web) just shows
// "nothing to play".
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { NzbRelease, SearchTarget } from '../api/newznab';
import { ServiceConfig, ServiceName } from '../api/types';
import { capsWithLimit, getDeviceCaps } from './deviceCaps';
import { getPlaybackPrefs, lastRelease } from './playbackPrefs';
import { getPlayerPrefs } from './subtitlePrefs';
import { ScoredRelease } from './releaseScore';
import { usesServer } from './serverMode';
import { playOnServer, rank, releasesOnServer, searchAll, startStream, streamBest, StreamReady, StreamStep } from './stream';
import { MediaType } from './watchState';

export interface PlayRequest {
  type: MediaType;
  tmdbId: number;
  title: string;
  poster?: string | null;
  year?: number;
  imdbId?: string;
  tvdbId?: number;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  runtimeMinutes?: number;
  /** Set when picked in Choose release; otherwise Play picks the best. */
  release?: NzbRelease;
  /** `release` was picked by hand, so play that one or say why not. Otherwise it's the one played last time. */
  chosen?: boolean;
  /** Resume from here (seconds). */
  startAt?: number;
  /** Choose release is choosing one to save on the server, not to play. */
  keep?: { key: string; title: string; year?: number; poster?: string; season?: number; episode?: number };
}

let pending: PlayRequest | null = null;
export function setPlayRequest(r: PlayRequest) {
  pending = r;
}
export function takePlayRequest(): PlayRequest | null {
  return pending;
}

export function targetFor(r: Pick<PlayRequest, 'type' | 'title' | 'year' | 'imdbId' | 'tvdbId' | 'season' | 'episode'>): SearchTarget {
  return r.type === 'movie'
    ? { type: 'movie', imdbId: r.imdbId, title: r.title, year: r.year }
    : { type: 'tv', tvdbId: r.tvdbId, imdbId: r.imdbId, title: r.title, season: r.season ?? 1, episode: r.episode };
}

// For Choose release: search and rank, nothing streamed.
export async function findReleases(
  servers: Partial<Record<ServiceName, ServiceConfig>>,
  r: Pick<PlayRequest, 'type' | 'title' | 'year' | 'imdbId' | 'tvdbId' | 'season' | 'episode' | 'runtimeMinutes'>
): Promise<{ ranked: ScoredRelease<NzbRelease>[]; errors: string[] }> {
  const prefs = await getPlaybackPrefs();
  const caps = capsWithLimit(getDeviceCaps(), prefs.maxHeight);
  if (usesServer()) return releasesOnServer(servers, { target: targetFor(r), caps, maxMbps: prefs.maxMbps, runtimeMinutes: r.runtimeMinutes, converts: Platform.OS === 'web' });
  const { releases, errors } = await searchAll(servers, targetFor(r));
  const ranked = rank(releases, caps, {
    runtimeMinutes: r.runtimeMinutes,
    maxMbps: prefs.maxMbps,
    episode: r.type === 'tv' && r.season !== undefined && r.episode !== undefined ? { season: r.season, episode: r.episode } : undefined,
  });
  return { ranked, errors };
}

/** Play on the server with this profile's settings, until there's a stream or it runs out of releases. */
export async function playRequestOnServer(
  servers: Partial<Record<ServiceName, ServiceConfig>>,
  request: PlayRequest,
  opts: Parameters<typeof playOnServer>[2] & { retry?: boolean }
): Promise<StreamReady> {
  const [prefs, { needAudio }] = await Promise.all([getPlaybackPrefs(), getPlayerPrefs()]);
  if (opts.signal.cancelled) throw new Error('Cancelled');
  return playOnServer(
    servers,
    {
      target: targetFor(request),
      caps: capsWithLimit(getDeviceCaps(), prefs.maxHeight),
      maxMbps: prefs.maxMbps,
      runtimeMinutes: request.runtimeMinutes,
      release: lastRelease(request),
      fallback: !request.chosen,
      needAudio,
      retry: !!opts.retry,
      converts: Platform.OS === 'web',
    },
    opts
  );
}

export type PlayPhase =
  | { kind: 'searching' }
  | { kind: 'starting'; step: StreamStep; attempt: number; total?: number; title: string }
  | { kind: 'ready'; stream: StreamReady }
  | { kind: 'error'; message: string };

const STEP_TEXT: Record<StreamStep, string> = {
  sending: 'Sending to InfiniDysk',
  importing: 'Reading the release',
  finding: 'Finding the video',
  linking: 'Starting the stream',
};
export const stepText = (s: StreamStep) => STEP_TEXT[s];

export function usePlaySession(servers: Partial<Record<ServiceName, ServiceConfig>>, request: PlayRequest | null, attemptKey = 0): PlayPhase {
  const [phase, setPhase] = useState<PlayPhase>({ kind: 'searching' });
  const serversRef = useRef(servers);
  serversRef.current = servers;

  useEffect(() => {
    if (!request) {
      setPhase({ kind: 'error', message: 'Nothing to play.' });
      return;
    }
    const signal = { cancelled: false };
    const episode = request.type === 'tv' && request.season !== undefined && request.episode !== undefined ? { season: request.season, episode: request.episode } : undefined;
    (async () => {
      try {
        if (usesServer()) {
          setPhase({ kind: 'searching' });
          const ready = await playRequestOnServer(serversRef.current, request, {
            retry: attemptKey > 0,
            signal,
            onJob: (j) => {
              if (signal.cancelled) return;
              setPhase(j.step === 'searching' || !j.title ? { kind: 'searching' } : { kind: 'starting', step: j.step, attempt: j.attempt, total: j.total, title: j.title });
            },
          });
          if (!signal.cancelled) setPhase({ kind: 'ready', stream: ready });
          return;
        }
        let stream: StreamReady | null = null;
        if (request.release) {
          const rel = request.release;
          setPhase({ kind: 'starting', step: 'sending', attempt: 1, title: rel.title });
          try {
            stream = await startStream(serversRef.current, rel, {
              episode,
              signal,
              onStep: (step) => !signal.cancelled && setPhase({ kind: 'starting', step, attempt: 1, title: rel.title }),
            });
          } catch (e) {
            // A release picked by hand fails loudly. One remembered for a
            // resume (it may have been taken down since) falls back to Play's
            // own pick instead.
            if (signal.cancelled || !request.startAt) throw e;
          }
        }
        if (!stream) {
          setPhase({ kind: 'searching' });
          const { ranked } = await findReleases(serversRef.current, request);
          if (signal.cancelled) return;
          stream = await streamBest(serversRef.current, ranked, {
            episode,
            signal,
            onStep: (step, attempt, title) => !signal.cancelled && setPhase({ kind: 'starting', step, attempt, title }),
          });
        }
        if (!signal.cancelled) setPhase({ kind: 'ready', stream });
      } catch (e) {
        if (!signal.cancelled) setPhase({ kind: 'error', message: e instanceof Error ? e.message : 'Couldn’t start the stream.' });
      }
    })();
    return () => {
      signal.cancelled = true;
    };
  }, [request, attemptKey]);

  return phase;
}
