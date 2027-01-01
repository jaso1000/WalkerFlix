// The whole "Play" flow on the server, for the native Android/TV apps (and anything else that wants
// one call): search every indexer the profile has -> rank for the client's screen (it sends its
// DeviceCaps) -> hand the NZB to the profile's InfiniDysk -> wait for the import -> find the video ->
// a six-hour playback link. The same steps as the app's src/lib/stream.ts, which keep working for the
// Expo app; this copy keeps indexer and InfiniDysk keys on the server and the clients thin.
// A start runs in the background as a job the client polls (imports take seconds to a few minutes).
import { randomUUID } from 'crypto';
import { lacksLang, langName, sameLang, saysLang } from '../shared/audioLang';
import { EpisodeNames, episodeNames, judge, nameQuery, otherShows } from '../episodeNames';
import { DeviceCaps } from '../shared/deviceCaps';
import { parseRelease } from '../shared/releaseParse';
import { rankReleases, ScoredRelease, scoreRelease } from '../shared/releaseScore';
import { clearFailed, Failed, failedOf, failedReleases, markFailed } from '../failedReleases';
import { keptFor } from '../keepStore';
import { isLimited, isShared, limitsOf, limitText, mayOpen, onlyHere, overLimit, preferredOn, serviceFor } from '../limits';
import { getPlayerPrefs } from '../store';
import { fetchFor } from './homeGuard';
import { audioIn } from '../streamRoutes';
import { INDEXER_SERVICES, IndexerService, noSlash, ServiceConfig } from '../types';
import { fetchNzb, hideKey, NzbGone, NzbRelease, revealLink, search, SearchTarget } from './newznab';

/** Nobody has asked how a start is going for this long: the player was closed, so stop trying. */
const LEFT_MS = 2 * 60_000;
const IMPORT_TIMEOUT_MS = 3 * 60_000;
const VIDEO_EXT = /\.(mkv|mp4|m4v|avi|ts|m2ts|mov|webm|wmv)$/i;
const OWN = '/content/uncategorized/';
const KEEP_DAYS = 14;
/** Reading a file's sound tracks takes a second or two. Longer than this and it's played without checking. */
const LISTEN_MS = 12_000;
/** After this many without your language there probably isn't one that has it, so the best of them is played. */
const MAX_WRONG_LANG = 8;

// ---- What went wrong --------------------------------------------------------------------------
// bad: this release is no good, so remember it. pack: a season pack without this episode. slow: took
// too long. indexer / dysk: not the release's fault, so it isn't marked - and trying lots more would
// only use up the indexer's downloads. lang: it plays, but not in the profile's language.
type Fault = 'bad' | 'lang' | 'pack' | 'slow' | 'indexer' | 'dysk';
export class PlayError extends Error {
  constructor(message: string, readonly fault: Fault) {
    super(message);
  }
}

/** InfiniDysk's own words for a failed import, made short. */
export function importError(message: string): PlayError {
  if (/missing|lacks segments|article not found|taken down|expired/i.test(message)) return new PlayError('Missing pieces', 'bad');
  if (/password|encrypted/i.test(message)) return new PlayError('Password protected', 'bad');
  if (/connect|timed? ?out|auth|network|dns|resolve|unreachable/i.test(message)) return new PlayError(message, 'dysk');
  return new PlayError(message.split('\n')[0].slice(0, 160), 'bad');
}

// ---- InfiniDysk -------------------------------------------------------------------------------

interface QueueJob { id: string; name: string; attempts: number; last_error?: string | null }
interface HistoryJob { id: string; name: string; status: string; path?: string | null; fail_message?: string | null }
interface FileEntry { name: string; path: string; kind: string; item_id?: string; added?: number | string | null; size?: number | null }

async function idysk<T>(c: ServiceConfig, path: string, init: { method?: string; params?: Record<string, string>; body?: unknown } = {}): Promise<T> {
  const url = new URL(`${noSlash(c.baseUrl)}${path}`);
  Object.entries(init.params ?? {}).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetchFor(c.home, url, {
    method: init.method ?? 'GET',
    headers: { 'X-Api-Key': c.apiKey, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new PlayError(`InfiniDysk ${res.status} on ${path}`, 'dysk');
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}
const getQueue = (c: ServiceConfig) => idysk<QueueJob[]>(c, '/api/v1/queue').catch(() => [] as QueueJob[]);
const getHistory = (c: ServiceConfig) => idysk<HistoryJob[]>(c, '/api/v1/history', { params: { limit: '100' } });
const listFiles = (c: ServiceConfig, path: string) => idysk<{ entries: FileEntry[] }>(c, '/api/v1/files', { params: { path, limit: '1000' } });

async function queueNzb(c: ServiceConfig, nzb: string, title: string): Promise<string> {
  const form = new FormData();
  const fileName = `${title.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').trim().slice(0, 180) || 'release'}.nzb`;
  form.append('nzb', new Blob([nzb], { type: 'application/x-nzb' }), fileName);
  const res = await fetchFor(c.home, `${noSlash(c.baseUrl)}/api/v1/queue`, { method: 'POST', headers: { 'X-Api-Key': c.apiKey }, body: form, signal: AbortSignal.timeout(30_000) });
  const body = (await res.json().catch(() => null)) as { id?: string | number; error?: string; message?: string } | null;
  if (!res.ok || body?.id === undefined) {
    const why = body?.message ?? body?.error ?? `InfiniDysk refused the NZB (${res.status})`;
    throw res.status >= 500 || res.status === 401 || res.status === 403 || res.status === 429 ? new PlayError(why, 'dysk') : importError(why);
  }
  return String(body.id);
}

const norm = (s: string) => s.toLowerCase().replace(/\.nzb$/, '').replace(/\s\(\d+\)$/, '').replace(/[^a-z0-9]+/g, '');
const addedMs = (v: FileEntry['added']) => {
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : 0;
};

async function existingJob(c: ServiceConfig, title: string): Promise<{ jobId?: string; dir?: string } | null> {
  const want = norm(title);
  const history = await getHistory(c).catch(() => [] as HistoryJob[]);
  const done = history.find((j) => j.status === 'completed' && j.path?.startsWith(OWN) && norm(j.name) === want);
  if (done?.path) return { dir: done.path };
  const busy = (await getQueue(c)).find((j) => norm(j.name) === want);
  return busy ? { jobId: busy.id } : null;
}

async function tidyGrabs(c: ServiceConfig, keepDir: string) {
  const { entries } = await listFiles(c, OWN.replace(/\/$/, ''));
  const dirs = entries.filter((e) => e.kind === 'directory' && e.path.startsWith(OWN) && e.item_id).sort((a, b) => addedMs(b.added) - addedMs(a.added));
  const seen = new Set<string>([norm(keepDir.split('/').pop() ?? '')]);
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
  for (const d of dirs) {
    if (d.path === keepDir || keepDir.startsWith(`${d.path}/`)) continue;
    const name = norm(d.name);
    const duplicate = seen.has(name);
    seen.add(name);
    const old = addedMs(d.added) > 0 && addedMs(d.added) < cutoff;
    if (!duplicate && !old) continue;
    await idysk(c, `/api/v1/files/${encodeURIComponent(d.item_id!)}`, { method: 'DELETE', params: { forget_history: 'true' } }).catch(() => undefined);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForImport(c: ServiceConfig, jobId: string, left: () => boolean): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < IMPORT_TIMEOUT_MS) {
    if (left()) throw new Error('Cancelled');
    const queued = (await getQueue(c)).find((j) => j.id === jobId);
    if (queued?.last_error && queued.attempts >= 2) throw importError(queued.last_error);
    if (!queued) {
      const done = (await getHistory(c)).find((j) => j.id === jobId);
      if (done?.status === 'failed') throw importError(done.fail_message || 'InfiniDysk couldn’t import this release');
      if (done?.status === 'completed') {
        if (!done.path) throw new PlayError('The release imported but its folder is gone', 'bad');
        return done.path;
      }
    }
    await sleep(1500);
  }
  throw new PlayError('Took too long to import', 'slow');
}

/** The episode wanted. With the show's episode names it's told apart by those too; `picked`: chosen by hand, so it plays regardless. */
export interface Wanted { season: number; episode: number; names?: EpisodeNames | null; picked?: boolean }

async function findVideo(c: ServiceConfig, dir: string, episode?: Wanted): Promise<FileEntry> {
  const files: FileEntry[] = [];
  for (const e of (await listFiles(c, dir)).entries) {
    if (e.kind === 'directory') files.push(...(await listFiles(c, e.path).catch(() => ({ entries: [] as FileEntry[] }))).entries.filter((s) => s.kind !== 'directory'));
    else files.push(e);
  }
  let videos = files.filter((f) => VIDEO_EXT.test(f.name) && !/(^|[.\-_ ])sample([.\-_ ]|$)/i.test(f.name));
  if (episode) {
    const says = new Map(videos.map((v) => [v, episode.names ? judge(episode.names, v.name, episode) : { is: 'unknown' as const }]));
    const named = videos.filter((v) => { const s = says.get(v)!; return s.is === 'right' && s.sure; });
    const match = named.length ? named : videos.filter((v) => {
      const p = parseRelease(v.name);
      return says.get(v)!.is !== 'wrong' && p.episode === episode.episode && (p.season === undefined || p.season === episode.season);
    });
    const only = videos.length === 1 ? says.get(videos[0])! : undefined;
    if (only?.is === 'wrong' && !episode.picked) throw new PlayError(`It’s a different episode: ${only.name}`, 'pack');
    if (match.length) videos = match;
    else if (videos.length > 1) throw new PlayError(`Episode ${episode.episode} isn’t in this season pack`, 'pack');
  }
  videos.sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
  if (!videos.length) throw new PlayError(files.some((f) => /\.(rar|r\d\d|7z|zip)$/i.test(f.name)) ? 'Packed in an archive InfiniDysk couldn’t open' : 'No video file in this release', 'bad');
  return videos[0];
}

// ---- Search and rank --------------------------------------------------------------------------

function indexers(userId: string, profileId: string) {
  return INDEXER_SERVICES.flatMap((s) => {
    const config = serviceFor(userId, profileId, s);
    if (!config?.baseUrl || !config.apiKey) return [];
    let name: string = s;
    try {
      name = new URL(config.baseUrl).hostname.replace(/^(www|api)\./, '');
    } catch {
      /* keep the id */
    }
    return [{ service: s as IndexerService, config, name }];
  });
}

/** For working out a bit rate when the length isn't known. */
const minutesOf = (t: SearchTarget, o: RankOptions) => o.runtimeMinutes ?? (t.type === 'tv' ? 45 : 110);

/** In place of a link: the apps take this as "through the server" (native data/Routes.kt falls back to /api/stream/.../file). */
export const RELAY = 'http://127.0.0.1:9/film';

export interface RankOptions {
  runtimeMinutes?: number;
  maxMbps?: number | null;
  /** The app can play a film the server converts, so what's above the account's limits is still of use. */
  converts?: boolean;
  /** Asked often: only by number, never again by name, to go easy on the indexers' daily limits. */
  brief?: boolean;
}

/** None of the indexers answered, which says nothing about what there is. */
export class IndexersDown extends Error {}

/** What makes a good thing to convert from: the server reads anything, and there's no use fetching far more than is shown. */
const CONVERT_FROM: DeviceCaps = { maxHeight: 1080, hevc: true, av1: true, dolbyVision: false, hdr10: false, hdr10Plus: false, audio: { trueHd: true, dts: true, eac3: true, ac3: true }, isTV: true, source: 'device' };
const CONVERT_MBPS = 25;

/** Searches every indexer and ranks the results for these caps. Links come back with the keys taken out. */
export async function searchRanked(userId: string, device: string | undefined, profileId: string, target: SearchTarget, caps: DeviceCaps, opts: RankOptions) {
  const limits = limitsOf(userId, device);
  if (limits.maxHeight) caps = { ...caps, maxHeight: Math.min(caps.maxHeight, limits.maxHeight) };
  if (limits.maxMbps) opts = { ...opts, runtimeMinutes: minutesOf(target, opts), maxMbps: Math.min(opts.maxMbps ?? Infinity, limits.maxMbps * 0.8) };
  const like = preferredOn(device);
  if (like.maxHeight) caps = { ...caps, maxHeight: Math.min(caps.maxHeight, like.maxHeight) };
  if (like.maxMbps) opts = { ...opts, runtimeMinutes: minutesOf(target, opts), maxMbps: Math.min(opts.maxMbps ?? Infinity, like.maxMbps) };
  const list = indexers(userId, profileId);
  if (!list.length) throw new Error('No indexers set up yet. Add one in the web app under Settings > Indexers.');
  const naming = namesFor(userId, profileId, target);
  const errors: string[] = [];
  const seen = new Set<string>();
  const releases: NzbRelease[] = [];
  const ask = async (words?: string) => (await Promise.allSettled(list.map((i) => search(i.service, i.config, target, i.name, words)))).forEach((r, i) => {
    if (r.status === 'rejected') return words ? undefined : void errors.push(hideKey(r.reason instanceof Error ? r.reason.message : `${list[i].name} failed`, list[i].config.apiKey));
    for (const rel of r.value) {
      const key = `${rel.title.toLowerCase()}|${Math.round(rel.size / 1e6)}`;
      if (seen.has(key) || rel.password) continue;
      seen.add(key);
      releases.push({ ...rel, link: hideKey(rel.link, list[i].config.apiKey), guid: hideKey(rel.guid, list[i].config.apiKey) });
    }
  });
  await ask();
  if (!releases.length && errors.length === list.length) throw new IndexersDown(errors.join('\n'));
  const names = await naming;
  const episode = target.type === 'tv' && target.episode !== undefined ? { season: target.season, episode: target.episode } : undefined;
  const right = new Set<NzbRelease>();
  /** Numbered as this episode, but it's another one. */
  const wrong = new Set<string>();
  /** The numbers and the names don't go together for this show. */
  let shuffled = false;
  const sort = async (some: NzbRelease[], named: boolean) => {
    if (target.type !== 'tv') return some;
    const other = names ? await otherShows(names, some.map((r) => r.title)) : () => false;
    return some.filter((r) => {
      const p = parseRelease(r.title);
      const numbered = (p.season === undefined || p.season === target.season) && (target.episode === undefined || p.episode === undefined || p.episode === target.episode);
      if (other(r.title)) return false;
      const says = names && episode ? judge(names, r.title, episode) : { is: 'unknown' as const };
      if (says.is === 'right' && (says.sure || numbered)) {
        right.add(r);
        if (!numbered) shuffled = true;
        return true;
      }
      if (says.is === 'wrong') {
        if (numbered && p.episode !== undefined) {
          shuffled = true;
          wrong.add(says.name);
        }
        return false;
      }
      return numbered && !named;
    });
  };
  let forTarget = await sort(releases, false);
  // Nothing names it, and there isn't much: the good ones may be under another number.
  const words = names && !opts.brief && (shuffled || (!right.size && forTarget.length < 10)) ? nameQuery(names) : undefined;
  if (words) {
    const had = releases.length;
    await ask(words);
    forTarget = [...forTarget, ...(await sort(releases.slice(had), true))];
  }
  if (!forTarget.length && wrong.size) throw new Error(`Only other episodes were found under S${target.type === 'tv' ? target.season : ''} E${episode?.episode}: ${[...wrong].slice(0, 3).join(', ')}.`);
  const allowed = forTarget.filter((r) => !overLimit(limits, r, minutesOf(target, opts)));
  const above = opts.converts ? forTarget.filter((r) => !allowed.includes(r)) : [];
  if (forTarget.length && !allowed.length && !above.length) throw new Error(`Everything found is above what this account can play (${limitText(limits)}).`);
  const ranked: (ScoredRelease<NzbRelease> & { converted?: boolean })[] = rankReleases(allowed, caps, { runtimeMinutes: opts.runtimeMinutes, maxMbps: opts.maxMbps, episode });
  // Above the limits: after everything that fits.
  if (above.length) ranked.push(...rankReleases(above, CONVERT_FROM, { runtimeMinutes: opts.runtimeMinutes, maxMbps: CONVERT_MBPS, episode }).map((r) => ({ ...r, notes: ['Converted on the server to fit your limit'], converted: true })));
  // When the numbers can't be trusted, the ones that say they're the right episode go first.
  const place = (r: (typeof ranked)[number]) => (r.converted ? 3 : 0) + (r.problems.length ? 2 : right.has(r.release) ? 0 : 1);
  return { ranked: shuffled ? [...ranked].sort((a, b) => place(a) - place(b)) : ranked, errors, names };
}

/** Which indexers a profile searches, as one text. Empty with none set up. */
export const indexersOf = (userId: string, profileId: string) => indexers(userId, profileId).map((i) => `${i.config.baseUrl}|${i.config.apiKey}`).join(' ');

/** Whether Play would find something for this episode. A season pack counts only if it was posted `since` then: an older one can't have it. */
export async function copyExists(userId: string, profileId: string, target: SearchTarget & { type: 'tv' }, since: number): Promise<boolean> {
  try {
    const { ranked } = await searchRanked(userId, undefined, profileId, target, CONVERT_FROM, { converts: true, brief: true });
    const failed = failedReleases(userId);
    const episode = { season: target.season, episode: target.episode! };
    return ranked.some((r) => (!r.problems.length || r.lastResort) && !failedOf(failed, r.release, episode) && (r.parsed.episode !== undefined || (r.release.pubDate ?? 0) >= since));
  } catch (e) {
    if (e instanceof IndexersDown) throw e;
    return false;
  }
}

/** The show's episode names, for telling releases apart. TMDB's answers are kept a while, so asking again costs nothing. */
export async function namesFor(userId: string, profileId: string, target: SearchTarget) {
  return target.type === 'tv' ? episodeNames(serviceFor(userId, profileId, 'tmdb')?.apiKey, target) : null;
}

// ---- Jobs -------------------------------------------------------------------------------------

export type Step = 'searching' | 'sending' | 'importing' | 'finding' | 'linking';
/** `service: 'disk'`: the copy kept on this server (keepStore.ts), not a release from an indexer. */
export type Played = Omit<NzbRelease, 'service'> & { service: NzbRelease['service'] | 'disk' };
/** `convert`: above what the account may play, so the app asks for it converted (streamRoutes.ts, /hls). */
export interface StreamReady { url: string; fileName: string; size: number; path: string; release: Played; convert?: boolean }
interface Job {
  id: string;
  userId: string;
  step: Step;
  attempt: number;
  /** How many there are to try. */
  total?: number;
  title?: string;
  stream?: StreamReady;
  error?: string;
  cancelled: boolean;
  at: number;
  /** When the player last asked how it's going. */
  seen: number;
}
const gaveUp = (j: Job) => j.cancelled || Date.now() - j.seen > LEFT_MS;
const jobs = new Map<string, Job>();
setInterval(() => {
  for (const [k, j] of jobs) if (Date.now() - Math.max(j.at, j.seen) > 15 * 60_000) jobs.delete(k);
}, 60_000).unref();

export function jobView(userId: string, id: string) {
  const j = jobs.get(id);
  if (!j || j.userId !== userId) return null;
  j.seen = Date.now();
  return { step: j.step, attempt: j.attempt, total: j.total, title: j.title, stream: j.stream, error: j.error, done: !!(j.stream || j.error) };
}
export function cancelJob(userId: string, id: string) {
  const j = jobs.get(id);
  if (j && j.userId === userId) j.cancelled = true;
}

/** Gets a release into InfiniDysk (or finds it there) and picks out the video. */
export async function importRelease(userId: string, profileId: string, release: NzbRelease, episode: Wanted | undefined, left: () => boolean, onStep: (s: Step) => void = () => undefined) {
  const c = serviceFor(userId, profileId, 'infinidysk');
  if (!c?.baseUrl || !c.apiKey) throw new Error('InfiniDysk isn’t set up yet. Add it in the web app under Settings.');
  onStep('sending');
  const existing = await existingJob(c, release.title);
  let jobId = existing?.jobId;
  if (!existing?.dir && !jobId) {
    const indexer = serviceFor(userId, profileId, release.service);
    const url = indexer ? revealLink(release.link, indexer) : null;
    if (!url) throw new PlayError('That release isn’t from one of your indexers.', 'indexer');
    const nzb = await fetchNzb(url, indexer!.home).catch((e) => {
      throw e instanceof NzbGone ? new PlayError(e.message, 'bad') : new PlayError(hideKey(e instanceof Error ? e.message : 'The indexer didn’t answer', indexer!.apiKey), 'indexer');
    });
    jobId = await queueNzb(c, nzb, release.title);
  }
  onStep('importing');
  const dir = existing?.dir ?? (await waitForImport(c, jobId!, left));
  onStep('finding');
  return { c, dir, file: await findVideo(c, dir, episode) };
}

/** A playback link, good for six hours. */
export async function linkTo(c: ServiceConfig, path: string): Promise<string> {
  const link = await idysk<{ url: string }>(c, '/api/v1/links', { method: 'POST', body: { path } });
  return link.url.startsWith('http') ? link.url : `${noSlash(c.baseUrl)}${link.url}`;
}

async function streamOne(userId: string, device: string, profileId: string, release: NzbRelease, episode: Wanted | undefined, job: Job, tooMuch: (r: { title: string; size: number }) => boolean): Promise<StreamReady> {
  const { c, dir, file } = await importRelease(userId, profileId, release, episode, () => gaveUp(job), (s) => (job.step = s));
  job.step = 'linking';
  const link = await linkTo(c, file.path);
  void tidyGrabs(c, dir).catch(() => undefined);
  // Limits are applied as it passes through, a borrowed InfiniDysk's address isn't given out, and one on
  // this computer can't be reached from another.
  const relay = onlyHere(c) || isShared(userId) || isLimited(limitsOf(userId, device));
  return { url: relay ? RELAY : link, fileName: file.name, size: file.size ?? 0, path: file.path, release, ...(tooMuch({ title: file.path, size: file.size ?? 0 }) ? { convert: true } : {}) };
}

/** "11 × Missing pieces", "2 × Took too long to import"... most common first. */
function tally(reasons: string[]): string {
  const n = new Map<string, number>();
  for (const r of reasons) n.set(r, (n.get(r) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([r, k]) => `${k} × ${r}`).join('\n');
}

export interface PlayArgs {
  target: SearchTarget;
  caps: DeviceCaps;
  opts: RankOptions;
  release?: NzbRelease;
  /** `release` is the one played last time, not one picked by hand: if it's gone, find another. */
  fallback?: boolean;
  /** The profile's Audio language setting: pass over releases without it. 'any' = don't check. */
  needAudio?: string;
  /** Try again: have another go at the ones that failed before too. */
  retry?: boolean;
  /** On mobile data: last time's release, or the kept copy, only if it's within what's asked for. */
  fit?: boolean;
}

/**
 * Starts Play in the background and returns the job id. With `release` (Choose release) it streams
 * that one; otherwise it searches, ranks for `caps` and works down the list until one plays, passing
 * over the ones that have failed before.
 */
export function startPlay(userId: string, device: string, profileId: string, args: PlayArgs): string {
  const now = Date.now();
  const job: Job = { id: randomUUID(), userId, step: 'searching', attempt: 1, cancelled: false, at: now, seen: now };
  jobs.set(job.id, job);
  const episode: Wanted | undefined = args.target.type === 'tv' && args.target.episode !== undefined ? { season: args.target.season, episode: args.target.episode } : undefined;
  // Apps before 0.3.54 don't say.
  const lang = args.needAudio ?? getPlayerPrefs(userId, profileId)?.needAudio ?? 'en';
  /** The best one that plays but hasn't got the language, for when none has (a film that was never dubbed). */
  let other: StreamReady | null = null;
  const limits = limitsOf(userId, device);
  /** The file itself, once it's known: a season pack doesn't say how big one episode is. */
  const tooMuch = (r: { title: string; size: number }) => !!args.opts.converts && r.title.split('/').some((title) => overLimit(limits, { title, size: r.size }, minutesOf(args.target, args.opts)));
  const failedFor = (map: Record<string, Failed>, r: NzbRelease) => {
    const f = failedOf(map, r, episode);
    return f?.lang && !sameLang(f.lang, lang) ? undefined : f;
  };
  /** `listen`: it was picked for them, so it has to have their language. */
  const tryOne = async (release: NzbRelease, listen = false): Promise<PlayError | null> => {
    job.title = release.title;
    try {
      const stream = await streamOne(userId, device, profileId, release, episode, job, tooMuch);
      clearFailed(userId, release, episode);
      if (listen && lang !== 'any') {
        const audio = await audioIn(userId, profileId, serviceFor(userId, profileId, 'infinidysk')!, stream.path, LISTEN_MS).catch(() => []);
        if (gaveUp(job)) throw new Error('Cancelled');
        if (lacksLang(audio, lang)) {
          other ??= stream;
          throw new PlayError(`No ${langName(lang)} audio`, 'lang');
        }
      }
      job.stream = stream;
      return null;
    } catch (e) {
      if (gaveUp(job)) throw e;
      // Anything unexpected (InfiniDysk not answering) isn't the release's fault.
      const err = e instanceof PlayError ? e : new PlayError(e instanceof Error ? e.message : 'failed', 'dysk');
      if (err.fault === 'bad' || err.fault === 'slow' || err.fault === 'pack') markFailed(userId, release, { reason: err.message, slow: err.fault === 'slow' || undefined }, err.fault === 'pack' ? episode : undefined);
      if (err.fault === 'lang') markFailed(userId, release, { reason: err.message, lang });
      console.log(`[play] ${err.fault}: ${release.title}: ${err.message}`);
      return err;
    }
  };
  void (async () => {
    try {
      // Kept on the server: no need to go looking. Not when a release was picked by hand.
      const here = args.release && !args.fallback ? null : keptFor(userId, args.target);
      const tooBig = (r: { title: string; size: number }) => !!args.fit && overLimit({ maxHeight: args.caps.maxHeight, maxMbps: args.opts.maxMbps ?? undefined }, r, minutesOf(args.target, args.opts));
      if (here && !tooBig({ title: here.item.release ?? here.item.title, size: here.size }) && mayOpen(userId, device, here.path, args.opts.converts)) {
        const title = here.item.release ?? here.item.title;
        job.stream = { url: RELAY, fileName: here.item.file!.split(/[\\/]/).pop()!, size: here.size, path: here.path, release: { service: 'disk', indexerName: 'On your server', title, size: here.size, link: '', guid: here.path }, ...(tooMuch({ title, size: here.size }) ? { convert: true } : {}) };
        return;
      }
      const c = serviceFor(userId, profileId, 'infinidysk');
      if (!c?.baseUrl || !c.apiKey) throw new Error('InfiniDysk isn’t set up yet. Add it in the web app under Settings.');
      const over = !args.opts.converts && !!args.release && overLimit(limits, args.release, minutesOf(args.target, args.opts));
      if (over && !args.fallback) throw new Error(`That one is above what this account can play (${limitText(limits)}).`);
      if (episode) Object.assign(episode, { names: await namesFor(userId, profileId, args.target), picked: !!args.release && !args.fallback });
      // Last time's was another episode with this one's number.
      const mixedUp = !!args.release && !!args.fallback && !!episode?.names && judge(episode.names, args.release.title, episode).is === 'wrong';
      // Last time's was DTS and this device now avoids it: look for another.
      const avoid = !!args.release && !!args.fallback && !!scoreRelease(args.release, args.caps).lastResort;
      // One without your language was either picked by hand or all there was, so carry on with it.
      const broken = args.release && args.fallback ? failedOf(failedReleases(userId), args.release, episode) : undefined;
      const heavy = !!args.release && !!args.fallback && tooBig(args.release);
      if (args.release && !over && !avoid && !heavy && !mixedUp && !(broken && !broken.lang)) {
        const err = await tryOne(args.release);
        if (!err) return;
        if (!args.fallback) throw err;
        job.step = 'searching';
        job.title = undefined;
      }
      const { ranked } = await searchRanked(userId, device, profileId, args.target, args.caps, args.opts);
      const fine = [...ranked.filter((r: ScoredRelease<NzbRelease>) => !r.problems.length), ...ranked.filter((r) => r.lastResort)].map((r) => r.release);
      if (!fine.length) throw new Error(ranked.length ? 'Nothing found plays properly on this device. Try Choose release.' : 'No releases found.');
      const before = failedReleases(userId);
      const fresh = fine.filter((r) => !failedFor(before, r));
      const wrong = args.retry ? [] : fine.filter((r) => failedFor(before, r)?.lang);
      // Try again starts with any that are new, then the ones that failed.
      const todo = args.retry ? [...fresh, ...fine.filter((r) => !fresh.includes(r))] : fresh;
      if (!todo.length && !wrong.length) {
        const why = fine.map((r) => (failedOf(before, r, episode) as Failed).reason);
        throw new Error(`${fine.length === 1 ? 'The only release has' : `All ${fine.length} releases have`} already been tried and didn’t work:\n${tally(why)}`);
      }
      job.total = todo.length;
      const reasons: string[] = [];
      const indexerTrouble = new Map<string, number>();
      let dysk = 0;
      let slow = 0;
      let wrongs = wrong.length;
      // Once one has turned up without the language, those that say they have it go first.
      const left = [...todo];
      const next = () => left.splice(Math.max(0, wrongs ? left.findIndex((r) => saysLang(r.title, lang)) : 0), 1)[0];
      /** Nothing with the language: the best without it, or else why nothing plays. */
      const settle = async (why: string) => {
        if (other) return void (job.stream = other);
        for (const r of wrong.slice(0, 3)) if (!(await tryOne(r))) return;
        throw new Error(why);
      };
      while (left.length) {
        const release = next();
        if (wrongs >= MAX_WRONG_LANG && !saysLang(release.title, lang)) break;
        if (gaveUp(job)) throw new Error('Cancelled');
        // An indexer that has refused twice running (its daily limit, usually) will refuse the rest.
        if ((indexerTrouble.get(release.service) ?? 0) >= 2) continue;
        job.attempt = reasons.length + 1;
        const err = await tryOne(release, true);
        if (!err) return;
        reasons.push(err.message);
        if (err.fault === 'lang') wrongs++;
        indexerTrouble.set(release.service, err.fault === 'indexer' ? (indexerTrouble.get(release.service) ?? 0) + 1 : 0);
        dysk = err.fault === 'dysk' ? dysk + 1 : 0;
        slow = err.fault === 'slow' ? slow + 1 : 0;
        if (dysk >= 2) return await settle(`InfiniDysk isn’t answering properly: ${err.message}`);
        if (slow >= 3) return await settle('InfiniDysk is taking too long to import anything. Give it a few minutes, then try again.');
      }
      await settle(`Tried ${reasons.length === 1 ? 'the only release' : `${reasons.length} releases`} and ${reasons.length === 1 ? 'it didn’t work' : 'none worked'}:\n${tally(reasons)}`);
    } catch (e) {
      job.error = e instanceof Error ? e.message : 'Play failed';
    } finally {
      job.at = Date.now();
    }
  })();
  return job.id;
}
