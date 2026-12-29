// The play flow: search the indexers -> rank for this device -> hand the
// chosen NZB to InfiniDysk -> wait for its import (seconds: it only reads the
// NZB's structure, nothing is downloaded) -> find the video file -> get a
// six-hour playback link -> the player streams it.
//
// If a release fails (dead articles, passworded, no video inside) "Play"
// moves on to the next-best one by itself. With a server (always, on the web)
// the whole thing runs there - `playOnServer` - and it keeps going until one
// works; the steps below are for the app on its own, and stop at MAX_ATTEMPTS.
import { infinidyskApi, InfiniDyskFileEntry } from '../api/infinidysk';
import { NzbRelease, SearchTarget, searchIndexer } from '../api/newznab';
import { INDEXER_SERVICES, IndexerService, ServiceConfig, ServiceName } from '../api/types';
import { apiFetch } from './backendApi';
import { DeviceCaps } from './deviceCaps';
import { parseRelease } from './releaseParse';
import { rankReleases, ScoredRelease, ScoreOptions } from './releaseScore';
import { usesServer } from './serverMode';

type Servers = Partial<Record<ServiceName, ServiceConfig>>;

const MAX_ATTEMPTS = 3;
const IMPORT_TIMEOUT_MS = 3 * 60_000;
const VIDEO_EXT = /\.(mkv|mp4|m4v|avi|ts|m2ts|mov|webm|wmv)$/i;

export function configuredIndexers(servers: Servers): { service: IndexerService; config: ServiceConfig; name: string }[] {
  return INDEXER_SERVICES.filter((s) => servers[s]?.baseUrl).map((s) => {
    const config = servers[s]!;
    let name = s as string;
    try {
      name = new URL(config.baseUrl).hostname.replace(/^(www|api)\./, '');
    } catch {
      /* keep the service id */
    }
    return { service: s, config, name };
  });
}

export interface SearchOutcome {
  releases: NzbRelease[];
  /** Indexers that failed, with why - shown, but not fatal when another one answered. */
  errors: string[];
}

export async function searchAll(servers: Servers, target: SearchTarget): Promise<SearchOutcome> {
  const indexers = configuredIndexers(servers);
  if (!indexers.length) throw new Error('No indexers set up yet. Add one under Settings > Indexers.');
  const results = await Promise.allSettled(indexers.map((i) => searchIndexer(i.service, i.config, target, i.name)));
  const errors: string[] = [];
  const seen = new Set<string>();
  const releases: NzbRelease[] = [];
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      errors.push(r.reason instanceof Error ? r.reason.message : `${indexers[i].name} failed`);
      return;
    }
    for (const rel of r.value) {
      // The same release often sits on several indexers - keep the first.
      const key = `${rel.title.toLowerCase()}|${Math.round(rel.size / 1e6)}`;
      if (seen.has(key) || rel.password) continue;
      seen.add(key);
      releases.push(rel);
    }
  });
  if (!releases.length && errors.length === indexers.length) throw new Error(errors.join('\n'));
  return { releases: filterForTarget(releases, target), errors };
}

// Indexer search by id is good but not perfect - drop results that are
// clearly for a different episode or season.
function filterForTarget(releases: NzbRelease[], target: SearchTarget): NzbRelease[] {
  if (target.type !== 'tv') return releases;
  return releases.filter((r) => {
    const p = parseRelease(r.title);
    if (p.season !== undefined && p.season !== target.season) return false;
    if (target.episode !== undefined && p.episode !== undefined && p.episode !== target.episode) return false;
    return true;
  });
}

export function rank(releases: NzbRelease[], caps: DeviceCaps, opts: ScoreOptions): ScoredRelease<NzbRelease>[] {
  return rankReleases(releases, caps, opts);
}

// --- Grabbing -----------------------------------------------------------

async function grabDirect(release: NzbRelease, idysk: ServiceConfig): Promise<string> {
  const nzbRes = await fetch(release.link);
  if (!nzbRes.ok) throw new Error(`Indexer refused the NZB (${nzbRes.status})`);
  const nzb = await nzbRes.text();
  if (!/<nzb[\s>]/i.test(nzb)) throw new Error('The indexer didn’t return an NZB (API limit reached?)');
  const form = new FormData();
  const fileName = `${release.title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 180)}.nzb`;
  // React Native's FormData takes a Blob built from a string.
  form.append('nzb', new Blob([nzb], { type: 'application/x-nzb' }) as unknown as Blob, fileName);
  const res = await fetch(`${idysk.baseUrl.replace(/\/+$/, '')}/api/v1/queue`, {
    method: 'POST',
    headers: { 'X-Api-Key': idysk.apiKey },
    body: form,
  });
  const body = (await res.json().catch(() => null)) as { id?: string; error?: string; message?: string } | null;
  if (!res.ok || !body?.id) throw new Error(body?.message ?? body?.error ?? `InfiniDysk refused the NZB (${res.status})`);
  return body.id;
}

async function grab(release: NzbRelease, idysk: ServiceConfig): Promise<string> {
  return grabDirect(release, idysk);
}

// --- Reusing and tidying WalkerFlix's grabs ----------------------------
// Play grabs into InfiniDysk's "uncategorized" category (Radarr/Sonarr use movies/tv, which this
// never touches). Playing the same release again reuses the copy that's already there, and
// after each play the older copies are removed so it doesn't keep growing.

const OWN = '/content/uncategorized/';
const KEEP_DAYS = 14;
const norm = (s: string) => s.toLowerCase().replace(/\.nzb$/, '').replace(/\s\(\d+\)$/, '').replace(/[^a-z0-9]+/g, '');

/** A finished or in-progress import of this exact release, if InfiniDysk has one. */
async function existingJob(idysk: ServiceConfig, release: NzbRelease): Promise<{ jobId?: string; dir?: string } | null> {
  const want = norm(release.title);
  const history = await infinidyskApi.getHistory(idysk).catch(() => []);
  const done = history.find((j) => j.status === 'completed' && j.path?.startsWith(OWN) && norm(j.name) === want);
  if (done?.path) return { dir: done.path };
  const queue = await infinidyskApi.getQueue(idysk).catch(() => []);
  const busy = queue.find((j) => norm(j.name) === want);
  return busy ? { jobId: busy.id } : null;
}

const addedMs = (v: InfiniDyskFileEntry['added']) => {
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : 0;
};

/**
 * Removes WalkerFlix's older grabs: duplicate copies of the same release (keeps the newest) and
 * anything not played in the last two weeks - but never the one playing now. Only folders under
 * /content/uncategorized. Best effort; failures are ignored.
 */
export async function tidyGrabs(idysk: ServiceConfig, keepDir: string): Promise<number> {
  const { entries } = await infinidyskApi.listFiles(idysk, OWN.replace(/\/$/, ''));
  const dirs = entries.filter((e) => e.kind === 'directory' && e.path.startsWith(OWN) && e.item_id);
  const newestFirst = [...dirs].sort((a, b) => addedMs(b.added) - addedMs(a.added));
  const seen = new Set<string>([norm(keepDir.split('/').pop() ?? '')]);
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
  let removed = 0;
  for (const d of newestFirst) {
    if (d.path === keepDir || keepDir.startsWith(`${d.path}/`)) continue;
    const name = norm(d.name);
    const duplicate = seen.has(name);
    seen.add(name);
    const old = addedMs(d.added) > 0 && addedMs(d.added) < cutoff;
    if (!duplicate && !old) continue;
    try {
      await infinidyskApi.removeItem(idysk, d.item_id!);
      removed++;
    } catch {
      // leave it
    }
  }
  return removed;
}

// --- Waiting for the import ---------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForImport(idysk: ServiceConfig, jobId: string, signal: { cancelled: boolean }): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < IMPORT_TIMEOUT_MS) {
    if (signal.cancelled) throw new Error('Cancelled');
    const queue = await infinidyskApi.getQueue(idysk).catch(() => []);
    const queued = queue.find((j) => j.id === jobId);
    if (queued?.last_error && queued.attempts >= 2) throw new Error(queued.last_error);
    if (!queued) {
      const history = await infinidyskApi.getHistory(idysk);
      const done = history.find((j) => j.id === jobId);
      if (done?.status === 'failed') throw new Error(done.fail_message || 'InfiniDysk couldn’t import this release');
      if (done?.status === 'completed') {
        if (!done.path) throw new Error('The release imported but its folder is gone');
        return done.path;
      }
    }
    await sleep(1500);
  }
  throw new Error('InfiniDysk took too long to import this release');
}

// The video inside the job's folder: the biggest video file, or for a
// season pack the one for the wanted episode. Looks one level of
// subfolders deep (some releases nest the file).
async function findVideo(idysk: ServiceConfig, dir: string, episode?: { season: number; episode: number }): Promise<InfiniDyskFileEntry> {
  const files: InfiniDyskFileEntry[] = [];
  const top = await infinidyskApi.listFiles(idysk, dir);
  for (const e of top.entries) {
    if (e.kind === 'directory') {
      const sub = await infinidyskApi.listFiles(idysk, e.path).catch(() => ({ entries: [] as InfiniDyskFileEntry[] }));
      files.push(...sub.entries.filter((s) => s.kind !== 'directory'));
    } else files.push(e);
  }
  let videos = files.filter((f) => VIDEO_EXT.test(f.name) && !/(^|[.\-_ ])sample([.\-_ ]|$)/i.test(f.name));
  if (episode) {
    const match = videos.filter((v) => {
      const p = parseRelease(v.name);
      return p.episode === episode.episode && (p.season === undefined || p.season === episode.season);
    });
    if (match.length) videos = match;
    else if (videos.length > 1) throw new Error(`Episode ${episode.episode} isn’t in this season pack`);
  }
  videos.sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
  if (!videos.length) throw new Error(files.some((f) => /\.(rar|r\d\d|7z|zip)$/i.test(f.name)) ? 'Packed in an archive InfiniDysk couldn’t open' : 'No video file in this release');
  return videos[0];
}

export interface StreamReady {
  url: string;
  fileName: string;
  size: number;
  release: NzbRelease;
  /** InfiniDysk's path for the file - the web player asks the server to convert it by this. */
  path: string;
  /** Set in server mode: which profile's InfiniDysk the server should use. */
  profileId?: string;
}

export type StreamStep = 'sending' | 'importing' | 'finding' | 'linking';

// Streams one release. Throws with a readable reason on failure.
export async function startStream(
  servers: Servers,
  release: NzbRelease,
  opts: { episode?: { season: number; episode: number }; onStep?: (s: StreamStep) => void; signal?: { cancelled: boolean } } = {}
): Promise<StreamReady> {
  const idysk = servers.infinidysk;
  if (!idysk?.baseUrl) throw new Error('InfiniDysk isn’t set up yet. Add it under Settings.');
  const signal = opts.signal ?? { cancelled: false };
  opts.onStep?.('sending');
  // Already in InfiniDysk (played before, or still importing)? Use that instead of grabbing again.
  const existing = await existingJob(idysk, release);
  const jobId = existing?.dir ? undefined : (existing?.jobId ?? (await grab(release, idysk)));
  opts.onStep?.('importing');
  const dir = existing?.dir ?? (await waitForImport(idysk, jobId!, signal));
  opts.onStep?.('finding');
  const file = await findVideo(idysk, dir, opts.episode);
  opts.onStep?.('linking');
  const link = await infinidyskApi.createLink(idysk, file.path);
  void tidyGrabs(idysk, dir).catch(() => {});
  const base = idysk.baseUrl.replace(/\/+$/, '');
  return {
    url: link.url.startsWith('http') ? link.url : `${base}${link.url}`,
    fileName: file.name,
    size: file.size ?? 0,
    release,
    path: file.path,
    profileId: usesServer() ? idysk.profileId : undefined,
  };
}

// --- With a server ------------------------------------------------------

/** A release that didn't work before (server/src/failedReleases.ts). */
export interface Failed {
  reason: string;
  at: number;
}
/** Choose release: the server searches and ranks, within what this account may play. */
export async function releasesOnServer(servers: Servers, body: { target: SearchTarget; caps: DeviceCaps; maxMbps?: number | null; runtimeMinutes?: number; converts?: boolean }) {
  const profileId = servers.infinidysk?.profileId;
  if (!profileId) throw new Error('InfiniDysk isn’t set up yet. Add it under Settings.');
  const r = await apiFetch<{ errors: string[]; releases: (Pick<ScoredRelease<NzbRelease>, 'release' | 'problems' | 'notes' | 'mbps'> & { failed?: Failed })[] }>(`/api/play/${profileId}/releases`, { method: 'POST', body });
  return { errors: r.errors, ranked: r.releases.map((x) => ({ ...x, parsed: parseRelease(x.release.title), key: [] as number[] })) };
}
/** What has failed before, looked up by release (and episode, for a season pack without it). */
export async function loadFailed(servers: Servers, episode?: { season: number; episode: number }): Promise<(r: NzbRelease) => Failed | undefined> {
  const id = servers.infinidysk?.profileId;
  const map = usesServer() && id ? await apiFetch<Record<string, Failed>>(`/api/play/${id}/failed`).catch(() => ({}) as Record<string, Failed>) : {};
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

// "Play": the best release first, then the next ones if it fails.
export async function streamBest(
  servers: Servers,
  ranked: ScoredRelease<NzbRelease>[],
  opts: { episode?: { season: number; episode: number }; onStep?: (s: StreamStep, attempt: number, title: string) => void; signal?: { cancelled: boolean } } = {}
): Promise<StreamReady> {
  const candidates = ranked.filter((r) => !r.problems.length).slice(0, MAX_ATTEMPTS);
  if (!candidates.length) {
    if (ranked.length) throw new Error('Nothing found plays properly on this device. Try Choose release.');
    throw new Error('No releases found.');
  }
  const failures: string[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const r = candidates[i];
    try {
      return await startStream(servers, r.release, {
        episode: opts.episode,
        signal: opts.signal,
        onStep: (s) => opts.onStep?.(s, i + 1, r.release.title),
      });
    } catch (e) {
      if (opts.signal?.cancelled) throw e;
      failures.push(`${r.release.title}: ${e instanceof Error ? e.message : 'failed'}`);
    }
  }
  throw new Error(`Couldn’t stream the top ${candidates.length} releases:\n${failures.join('\n')}`);
}
