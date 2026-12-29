// Keeps chosen films, seasons and shows on this server's drive (keepStore.ts), in the same folders and
// with the same names as Sonarr and Radarr use, so other players see them too. New episodes are fetched
// as they come out. Each one goes through InfiniDysk like Play does, then is copied off it.
//
// Rules it never breaks: nothing already on the drive is written over; only files it saved itself are
// deleted; and it stops while the drive is nearly full. It works on one thing at a time, and slows
// right down while anyone is watching.
import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream/promises';
import { failedOf, failedReleases, markFailed } from '../failedReleases';
import { watchingNow } from '../history';
import { itemsOf, kept, KeptItem, KeptTitle, saveKept } from '../keepStore';
import { anyStreams, Pace, serviceFor } from '../limits';
import { parseRelease } from '../shared/releaseParse';
import type { DeviceCaps } from '../shared/deviceCaps';
import type { NzbRelease, SearchTarget } from './newznab';
import { openUrl } from './openUrl';
import { tmdb } from './tmdbClient';
import { importRelease, linkTo, PlayError, searchRanked, Wanted } from './playFlow';

const MOVIES = () => process.env.WALKERFLIX_MOVIES_DIR ?? '/media/movies';
const TV = () => process.env.WALKERFLIX_TV_DIR ?? '/media/tv';
const GB = 2 ** 30;
/** Left free on the drive, always. */
const RESERVE = (Number(process.env.WALKERFLIX_KEEP_FREE_GB) || 20) * GB;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Megabits a second: normally, and while someone's watching. */
const SPEED = Number(process.env.WALKERFLIX_KEEP_MBPS) || 300;
const SPEED_BUSY = 40;
/** The bit rate to look for at each quality, to go easy on the drive. */
const RATE: Record<KeptTitle['quality'], number> = { 720: 4, 1080: 10, 2160: 28 };
const VIDEO = /\.(mkv|mp4|m4v|avi|ts|m2ts|mov|webm|wmv)$/i;

const today = () => new Date().toISOString().slice(0, 10);

// ---- The drive --------------------------------------------------------------------------------

function usable(dir: string) {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}
export function drive() {
  const ready = { movie: usable(MOVIES()), tv: usable(TV()) };
  const dir = ready.tv ? TV() : ready.movie ? MOVIES() : null;
  let free = 0;
  let size = 0;
  if (dir) {
    const s = fs.statfsSync(dir);
    free = s.bavail * s.bsize;
    size = s.blocks * s.bsize;
  }
  return { ready, free, size, reserve: RESERVE };
}

/** Safe as a file name on any system. */
const safe = (s: string) => s.replace(/:\s/g, ' - ').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 120) || 'Untitled';
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
const two = (n = 0) => String(n).padStart(2, '0');
const list = (dir: string) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

/** The title's folder: the one that's there already, whichever way it was named, or a new name. */
function folderOf(t: KeptTitle): string {
  const root = t.type === 'movie' ? MOVIES() : TV();
  const named = t.year ? `${t.title} (${t.year})` : t.title;
  const dirs = list(root).filter((d) => d.isDirectory()).map((d) => d.name);
  // A film needs its year: remakes share a title. A show without one could be either, so it only counts alone.
  const withYear = dirs.find((d) => plain(d) === plain(named));
  const bare = t.type === 'tv' ? dirs.find((d) => plain(d) === plain(t.title)) : undefined;
  return path.join(root, withYear ?? bare ?? safe(t.type === 'movie' ? named : t.title));
}
const seasonFolder = (dir: string, n: number) => list(dir).find((d) => d.isDirectory() && (n === 0 ? /^(season 0+|specials)$/i : new RegExp(`^season 0*${n}$`, 'i')).test(d.name))?.name ?? `Season ${n}`;

/** Already on the drive (Sonarr, Radarr or a person put it there)? */
function alreadyThere(t: KeptTitle, i: KeptItem): string | null {
  const dir = folderOf(t);
  if (t.type === 'movie') {
    const films = list(dir).filter((f) => f.isFile() && VIDEO.test(f.name) && !/\b(sample|trailer)\b/i.test(f.name)).map((f) => path.join(dir, f.name));
    return films.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0] ?? null;
  }
  const inside = [dir, path.join(dir, seasonFolder(dir, i.season!))];
  for (const d of inside)
    for (const f of list(d)) {
      if (!f.isFile() || !VIDEO.test(f.name)) continue;
      // S01E01, and S01E01E02 or S01E01-E02 for two in one file.
      const m = f.name.match(/s(\d{1,2})((?:[ ._-]*e\d{1,3})+)/i);
      if (m && Number(m[1]) === i.season && [...m[2].matchAll(/e(\d{1,3})/gi)].some((e) => Number(e[1]) === i.episode)) return path.join(d, f.name);
    }
  return null;
}

function placeFor(t: KeptTitle, i: KeptItem, ext: string): string {
  const dir = folderOf(t);
  if (t.type === 'movie') return path.join(dir, `${safe(t.year ? `${t.title} ${t.year}` : t.title)}${ext}`);
  return path.join(dir, seasonFolder(dir, i.season!), `${safe(t.title)} - S${two(i.season)}E${two(i.episode)}${i.name ? ` - ${safe(i.name)}` : ''}${ext}`);
}

// ---- What's out -------------------------------------------------------------------------------

interface TmdbTitle {
  title?: string; name?: string; release_date?: string; first_air_date?: string; runtime?: number; poster_path?: string; episode_run_time?: number[];
  external_ids?: { imdb_id?: string; tvdb_id?: number }; seasons?: { season_number: number }[];
}

const wants = (t: KeptTitle, season: number, airs?: string, episode?: number) => !!t.episodes?.includes(`${season}:${episode}`) || (season > 0 && !!t.all) || t.seasons.includes(season) || (!!t.from && season > 0 && !!airs && airs >= t.from);

/** Works out which films and episodes a title means today. */
async function look(t: KeptTitle) {
  const key = serviceFor(t.by, 'default', 'tmdb')?.apiKey;
  if (!key) throw new Error('TMDB isn’t set up');
  const d = await tmdb.get<TmdbTitle>(key, `/${t.type}/${t.tmdbId}`, { append_to_response: 'external_ids' });
  const { items } = kept();
  const name = d.title ?? d.name;
  const year = Number((d.release_date ?? d.first_air_date ?? '').slice(0, 4)) || undefined;
  Object.assign(t, { title: name ?? t.title, year: year ?? t.year, imdbId: d.external_ids?.imdb_id || t.imdbId, tvdbId: d.external_ids?.tvdb_id || t.tvdbId, poster: d.poster_path ?? t.poster, runtime: d.runtime || d.episode_run_time?.[0] || t.runtime });
  const add = (id: string, more: Partial<KeptItem>) => {
    const old = items[id];
    const out = !more.airs ? t.type === 'movie' : more.airs <= today();
    items[id] = { ...(old ?? { tries: 0, nextTry: 0, state: 'soon' }), ...more, key: id, title: t.title };
    if (items[id].state !== 'ready') items[id].state = out ? 'waiting' : 'soon';
  };
  if (t.type === 'movie') add(t.key, { airs: d.release_date || undefined, runtime: d.runtime || undefined });
  else {
    const seen = new Set<string>();
    for (const s of d.seasons ?? []) {
      const some = t.episodes?.some((e) => e.startsWith(`${s.season_number}:`));
      if (s.season_number === 0 && !t.seasons.includes(0) && !some) continue;
      if (!t.all && !t.from && !t.seasons.includes(s.season_number) && !some) continue;
      const { episodes } = await tmdb.get<{ episodes?: { episode_number: number; name?: string; air_date?: string; runtime?: number }[] }>(key, `/tv/${t.tmdbId}/season/${s.season_number}`);
      for (const e of episodes ?? []) {
        if (!wants(t, s.season_number, e.air_date || undefined, e.episode_number)) continue;
        const id = `${t.key}:${s.season_number}:${e.episode_number}`;
        seen.add(id);
        add(id, { season: s.season_number, episode: e.episode_number, name: e.name, airs: e.air_date || undefined, runtime: e.runtime || undefined });
      }
    }
    // Not asked for any more (or renumbered), and nothing was fetched for it.
    for (const i of itemsOf(t.key)) if (!seen.has(i.key) && i.state !== 'ready') delete items[i.key];
  }
  t.checkedAt = Date.now();
}

/** A new episode is looked for often at first (releases turn up hours after it airs), then less and less. */
function later(i: KeptItem) {
  const age = i.airs ? Date.now() - Date.parse(i.airs) : Infinity;
  return Date.now() + (age < 3 * DAY ? HOUR / 2 : age < 14 * DAY ? 6 * HOUR : Math.min(i.tries, 7) * DAY);
}

// ---- Fetching ---------------------------------------------------------------------------------

export const progress: { key?: string; step?: 'searching' | 'importing' | 'copying'; done: number; size: number; bps: number } = { done: 0, size: 0, bps: 0 };
let stopKey: string | null = null;
const cancelled = (key: string) => stopKey === key || !kept().items[key];
class Stopped extends Error {}
/** Fetched, but the old copy can't be swapped out yet. */
class Later extends Error {}

const pace = new Pace(() => (anyStreams() || watchingNow() ? SPEED_BUSY : SPEED));

/** Plays on more or less anything: no Dolby Vision without a normal picture underneath, no AV1. */
const caps = (h: number): DeviceCaps => ({ maxHeight: h, hevc: true, av1: false, dolbyVision: false, hdr10: h >= 2160, hdr10Plus: h >= 2160, audio: { trueHd: true, dts: true, eac3: true, ac3: true }, isTV: true, source: 'estimate' });

async function copy(link: () => Promise<string>, to: string, size: number, key: string) {
  let got = fs.existsSync(to) ? fs.statSync(to).size : 0;
  if (got > size) {
    fs.unlinkSync(to);
    got = 0;
  }
  let stuck = 0;
  while (got < size) {
    if (cancelled(key)) throw new Stopped();
    const before = got;
    const stop = new AbortController();
    let last = Date.now();
    const watch = setInterval(() => {
      if (cancelled(key) || Date.now() - last > 90_000) stop.abort();
    }, 1000);
    try {
      const up = await openUrl(await link(), got ? { Range: `bytes=${got}-` } : {}, stop.signal);
      if (up.statusCode !== (got ? 206 : 200)) {
        up.destroy();
        throw new Error(`InfiniDysk answered ${up.statusCode}`);
      }
      let mark = Date.now();
      let since = 0;
      up.on('data', (d: Buffer) => {
        last = Date.now();
        since += d.length;
        progress.done += d.length;
        if (last - mark > 2000) {
          progress.bps = (since * 8000) / (last - mark);
          mark = last;
          since = 0;
        }
      });
      await pipeline([up, pace.through(), fs.createWriteStream(to, { flags: got ? 'a' : 'w' })]);
    } catch (e) {
      if (cancelled(key)) throw new Stopped();
      if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw new PlayError('The drive is full', 'dysk');
    } finally {
      clearInterval(watch);
    }
    got = fs.existsSync(to) ? fs.statSync(to).size : 0;
    progress.done = got;
    // Stopping at the same place again and again is a hole in the file.
    stuck = got > before + 1e6 ? 0 : stuck + 1;
    if (stuck >= 4) throw new PlayError('Missing pieces', 'bad');
    if (got < size) await new Promise((r) => setTimeout(r, Number(process.env.WALKERFLIX_KEEP_WAIT_MS ?? 5000) * stuck));
  }
  if (got !== size) throw new PlayError('Came out the wrong size', 'bad');
}

// ---- Picked by hand ----------------------------------------------------------------------------

const pickId = (r: NzbRelease) => `${r.title}|${r.size}`;
const scopesOf = (i: KeptItem) => (i.season === undefined ? [''] : [`${i.season}:${i.episode}`, `${i.season}`]);
const pickOf = (t: KeptTitle, i: KeptItem) => scopesOf(i).map((s) => t.picks?.[s]).find(Boolean);
/** The release picked for this that hasn't been fetched (or given up on) yet. */
export function pickDue(t: KeptTitle, i: KeptItem): NzbRelease | undefined {
  const r = pickOf(t, i);
  return r && i.state !== 'soon' && i.picked !== pickId(r) && !(i.state === 'ready' && i.release === r.title) ? r : undefined;
}
const OTHERS = 'There’s already a copy on the drive that WalkerFlix didn’t save, so it’s left alone';

/** Fetches the picked release. False: there's nothing in it for this one, so go on as usual. */
async function fetchPicked(t: KeptTitle, i: KeptItem, release: NzbRelease, episode?: Wanted): Promise<boolean> {
  const own = !!t.picks?.[scopesOf(i)[0]];
  try {
    await save(t, i, release, episode && { ...episode, picked: own });
    Object.assign(i, { picked: pickId(release), pickFail: undefined });
    return true;
  } catch (e) {
    if (e instanceof Stopped || e instanceof Later || !(e instanceof PlayError) || (e.fault !== 'bad' && e.fault !== 'pack')) throw e;
    console.log(`[keep] picked, ${e.fault}: ${release.title}: ${e.message}`);
    markFailed(t.by, release, { reason: e.message, playing: e.fault === 'bad' && progress.step === 'copying' ? true : undefined }, e.fault === 'pack' ? episode : undefined);
    i.picked = pickId(release);
    const had = i.state === 'ready';
    if (e.fault === 'pack' && !own) {
      if (had) i.reason = 'It isn’t in the pack you chose, so the copy you had stays';
      return had;
    }
    const why = `The release you chose didn’t work: ${e.message}`;
    // A pack that won't open is no good for the rest of the season either.
    const same = progress.step === 'copying' ? [i] : itemsOf(t.key).filter((o) => o === i || pickDue(t, o) === release);
    for (const o of same) {
      o.picked = pickId(release);
      if (o.state === 'ready') o.reason = `${why}. The copy you had stays`;
      else Object.assign(o, { pickFail: why, reason: why });
    }
    if (had) return true;
    throw new Error(why);
  }
}

async function fetchOne(t: KeptTitle, i: KeptItem): Promise<void> {
  const pick = pickDue(t, i);
  const mine = i.state === 'ready' && i.mine === true;
  const found = mine ? null : i.state === 'ready' ? i.file : alreadyThere(t, i);
  if (found) {
    Object.assign(i, { state: 'ready', file: found, size: fs.statSync(found).size, release: path.basename(found), mine: false, at: Date.now(), reason: pick ? OTHERS : undefined, picked: pick ? pickId(pick) : i.picked });
    return;
  }
  if (i.pickFail) throw new Error(i.pickFail);
  const target: SearchTarget = t.type === 'movie' ? { type: 'movie', title: t.title, year: t.year, imdbId: t.imdbId } : { type: 'tv', title: t.title, imdbId: t.imdbId, tvdbId: t.tvdbId, season: i.season!, episode: i.episode };
  const episode: Wanted | undefined = target.type === 'tv' ? { season: target.season, episode: target.episode! } : undefined;
  Object.assign(progress, { key: i.key, step: 'searching', done: 0, size: 0, bps: 0 });
  if (pick && (await fetchPicked(t, i, pick, episode))) return;
  const minutes = i.runtime || t.runtime || (t.type === 'tv' ? 45 : 110);
  const { ranked, names } = await searchRanked(t.by, undefined, 'default', target, caps(t.quality), { runtimeMinutes: minutes, maxMbps: RATE[t.quality] });
  if (episode) episode.names = names;
  const before = failedReleases(t.by);
  // Right quality first; a lower one is better than nothing, a bigger one isn't.
  const fine = ranked.filter((r) => !r.problems.length && r.parsed.resolution <= t.quality && (r.mbps ?? 0) <= RATE[t.quality] * 1.5).map((r) => r.release);
  // One that only lacks a language still plays, so it's kept if there's nothing else.
  const todo = [...fine.filter((r) => !failedOf(before, r, episode)), ...fine.filter((r) => failedOf(before, r, episode)?.lang)].slice(0, 12);
  if (!todo.length) throw new Error(fine.length ? 'Nothing found so far has all its pieces' : ranked.length ? 'Nothing suitable found yet' : 'No releases found yet');
  let slow = 0;
  let why = '';
  for (const release of todo) {
    if (cancelled(i.key)) throw new Stopped();
    try {
      await save(t, i, release, episode);
      return;
    } catch (e) {
      if (e instanceof Stopped) throw e;
      const err = e instanceof PlayError ? e : new PlayError(e instanceof Error ? e.message : 'failed', 'dysk');
      console.log(`[keep] ${err.fault}: ${release.title}: ${err.message}`);
      why = err.message;
      if (err.fault === 'bad' || err.fault === 'pack') markFailed(t.by, release, { reason: err.message, playing: err.fault === 'bad' && progress.step === 'copying' ? true : undefined }, err.fault === 'pack' ? episode : undefined);
      // Not the release's fault: leave the rest for later.
      if (err.fault !== 'bad' && err.fault !== 'pack' && ++slow >= 2) break;
    }
  }
  throw new Error(why || 'None of the releases worked');
}

async function save(t: KeptTitle, i: KeptItem, release: NzbRelease, episode?: Wanted) {
  progress.step = 'importing';
  const { c, file } = await importRelease(t.by, 'default', release, episode, () => cancelled(i.key));
  const size = file.size ?? 0;
  if (!size) throw new PlayError('InfiniDysk didn’t say how big it is', 'bad');
  if (drive().free - size < RESERVE) throw new PlayError(`Not enough space: it needs ${(size / GB).toFixed(1)} GB, and ${Math.round(RESERVE / GB)} GB is always left free`, 'dysk');
  const to = placeFor(t, i, path.extname(file.name).toLowerCase() || '.mkv');
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const part = `${to}.partial`;
  // What's there from an earlier go only counts if it was the same file.
  const tag = `${release.title}|${size}`;
  if (parts.get(part) !== tag) fs.rmSync(part, { force: true });
  parts.set(part, tag);
  Object.assign(progress, { step: 'copying', size, done: 0 });
  try {
    await copy(() => linkTo(c, file.path), part, size, i.key);
  } catch (e) {
    if (e instanceof Stopped || (e instanceof PlayError && e.fault === 'bad')) fs.rmSync(part, { force: true });
    tidyFolders(path.dirname(to));
    throw e;
  }
  // A better copy of one it saved before takes its place, but not under someone who's watching.
  const old = i.state === 'ready' && i.mine ? i.file : undefined;
  if (old && (anyStreams() || watchingNow())) throw new Later('Fetched. It swaps over when nobody’s watching');
  if (to !== old && fs.existsSync(to)) {
    fs.rmSync(part, { force: true });
    throw new Error('A file with that name turned up meanwhile');
  }
  fs.renameSync(part, to);
  if (old && old !== to) fs.rmSync(old, { force: true });
  Object.assign(i, { state: 'ready', file: to, size, release: release.title, mine: true, at: Date.now(), reason: undefined });
  console.log(`[keep] saved ${path.basename(to)} (${Math.round(size / 1e6)} MB)`);
}
const parts = new Map<string, string>();

/** Removes the folder, and the title's, if nothing's left in them. */
function tidyFolders(dir: string) {
  for (let d = path.resolve(dir), n = 0; n < 2; d = path.dirname(d), n++) {
    if ([MOVIES(), TV()].some((r) => path.resolve(r) === d)) return;
    try {
      fs.rmdirSync(d);
    } catch {
      return; // something's in it
    }
  }
}

// ---- The worker -------------------------------------------------------------------------------

let busy = false;
let again = false;
/** Does whatever is due, one at a time. */
export async function work(now = Date.now()): Promise<void> {
  if (busy) return void (again = true);
  busy = true;
  try {
    const { titles, items } = kept();
    for (const t of Object.values(titles)) {
      if (t.checkedAt && now - t.checkedAt < 6 * HOUR) continue;
      await look(t).catch((e) => {
        console.error(`[keep] ${t.title}:`, e instanceof Error ? e.message : e);
        t.checkedAt = now - 5 * HOUR; // in an hour
      });
      if (!titles[t.key]) for (const i of itemsOf(t.key)) if (i.state !== 'ready') delete items[i.key];
    }
    for (const i of Object.values(items)) {
      // Deleted by hand, or by Sonarr upgrading it: get it again.
      if (i.state === 'ready' && i.file && !fs.existsSync(i.file) && fs.existsSync(i.key.startsWith('movie') ? MOVIES() : TV()) && drive().size) Object.assign(i, { state: 'waiting', file: undefined, size: undefined, mine: undefined, picked: undefined, nextTry: 0 });
      if (i.state === 'soon' && i.airs && i.airs <= today()) Object.assign(i, { state: 'waiting', nextTry: 0 });
    }
    saveKept();
    const tried = new Set<string>();
    for (;;) {
      const next = Object.values(items)
        .filter((i) => i.nextTry <= Date.now() && !tried.has(i.key) && titleOf(i) && (i.state === 'waiting' || pickDue(titleOf(i)!, i)))
        .sort((a, b) => titleOf(a)!.addedAt - titleOf(b)!.addedAt || (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0))[0];
      if (!next) break;
      const t = titleOf(next)!;
      if (!drive().ready[t.type]) break;
      tried.add(next.key);
      stopKey = null;
      try {
        await fetchOne(t, next);
      } catch (e) {
        if (!(e instanceof Stopped)) {
          next.tries++;
          next.reason = e instanceof Error ? e.message.split('\n')[0] : 'Something went wrong';
          next.nextTry = e instanceof Later ? Date.now() + 5 * 60_000 : later(next);
        }
      }
      delete progress.key;
      if (items[next.key]) saveKept();
    }
  } catch (e) {
    console.error('[keep]', e);
  } finally {
    delete progress.key;
    busy = false;
    if (again) {
      again = false;
      setImmediate(() => void work());
    }
  }
}
export const titleOf = (i: KeptItem): KeptTitle | undefined => kept().titles[i.key.split(':').slice(0, 2).join(':')];
export const startKeeper = () => {
  setTimeout(() => void work(), 20_000).unref();
  setInterval(() => void work(), 5 * 60_000).unref();
};

// ---- Changes from the apps --------------------------------------------------------------------

/** Adds a title, or changes what's kept of it. Files already here stay. */
export function keepTitle(t: KeptTitle) {
  const { titles, items } = kept();
  titles[t.key] = { ...titles[t.key], ...t, addedAt: titles[t.key]?.addedAt ?? t.addedAt, checkedAt: undefined };
  if (t.type === 'movie') items[t.key] ??= { key: t.key, title: t.title, state: 'waiting', tries: 0, nextTry: 0 };
  // What's no longer wanted stops now rather than after the next look.
  else for (const i of itemsOf(t.key)) if (i.state !== 'ready' && !wants(titles[t.key], i.season!, i.airs, i.episode)) delete items[i.key];
  saveKept();
  void work();
}
/** Everything the indexers have for a film, season (whole packs) or episode, to pick one to keep. */
export async function releasesFor(by: string, type: KeptTitle['type'], tmdbId: number, season?: number, episode?: number) {
  const key = serviceFor(by, 'default', 'tmdb')?.apiKey;
  if (!key) throw new Error('TMDB isn’t set up');
  const d = await tmdb.get<TmdbTitle>(key, `/${type}/${tmdbId}`, { append_to_response: 'external_ids' });
  const title = d.title ?? d.name ?? '';
  const imdbId = d.external_ids?.imdb_id || undefined;
  const target: SearchTarget = type === 'movie' ? { type, title, year: Number(d.release_date?.slice(0, 4)) || undefined, imdbId } : { type, title, imdbId, tvdbId: d.external_ids?.tvdb_id || undefined, season: season!, episode };
  const { ranked, errors } = await searchRanked(by, undefined, 'default', target, caps(2160), { runtimeMinutes: d.runtime || d.episode_run_time?.[0] || (type === 'tv' ? 45 : 110) });
  return { errors, ranked: type === 'tv' && episode === undefined ? ranked.filter((r) => r.parsed.seasonPack && r.parsed.season === season) : ranked };
}

/** Keeps a film, season or episode, as this release - or, with none, whichever one WalkerFlix thinks best. */
export function chooseFor(t: KeptTitle, release: NzbRelease | null, season?: number, episode?: number) {
  const { titles, items } = kept();
  const scope = season === undefined ? '' : episode === undefined ? `${season}` : `${season}:${episode}`;
  const had = titles[t.key];
  const now: KeptTitle = { ...t, ...had, by: t.by, picks: { ...had?.picks }, checkedAt: undefined };
  if (season !== undefined && episode === undefined && !(now.all && season > 0)) now.seasons = [...new Set([...now.seasons, season])].sort((a, b) => a - b);
  if (episode !== undefined && !items[`${t.key}:${scope}`]) now.episodes = [...new Set([...(now.episodes ?? []), scope])];
  // The last word on a season is also the last word on each of its episodes.
  for (const s of Object.keys(now.picks!)) if (s === scope || (episode === undefined && s.startsWith(`${season}:`))) delete now.picks![s];
  if (release) now.picks![scope] = release;
  titles[t.key] = now;
  if (t.type === 'movie') items[t.key] ??= { key: t.key, title: t.title, state: 'waiting', tries: 0, nextTry: 0 };
  for (const i of itemsOf(t.key)) {
    if (!(season === undefined || (i.season === season && (episode === undefined || i.episode === episode)))) continue;
    Object.assign(i, { picked: undefined, pickFail: undefined, reason: undefined, nextTry: 0 });
    if (progress.key === i.key) stopKey = i.key;
  }
  saveKept();
  void work();
}
/** Stops keeping it. `files`: also deletes the ones WalkerFlix saved - never anyone else's. */
export function dropTitle(key: string, files: boolean, season?: number, episode?: number) {
  const { titles, items } = kept();
  let left = 0;
  for (const i of itemsOf(key)) {
    if (season !== undefined && (i.season !== season || (episode !== undefined && i.episode !== episode))) continue;
    if (files && i.mine && i.file) {
      try {
        fs.rmSync(i.file, { force: true });
        tidyFolders(path.dirname(i.file));
      } catch (e) {
        console.error('[keep] could not delete a file', e instanceof Error ? e.message : e);
        left++;
        continue;
      }
    }
    delete items[i.key];
  }
  if (season === undefined && !left) delete titles[key];
  else if (titles[key] && season !== undefined) {
    const t = titles[key];
    const going = (scope: string) => (episode === undefined ? scope.split(':')[0] === `${season}` : scope === `${season}:${episode}`);
    if (episode === undefined) t.seasons = t.seasons.filter((s) => s !== season);
    t.episodes = t.episodes?.filter((e) => !going(e));
    for (const s of Object.keys(t.picks ?? {})) if (going(s)) delete t.picks![s];
  }
  const t = titles[key];
  if (t?.type === 'tv' && !t.seasons.length && !t.all && !t.from && !t.episodes?.length) delete titles[key];
  if (progress.key && !items[progress.key]) stopKey = progress.key;
  saveKept();
  return left;
}
/** Looks again now for everything of a title that isn't here. */
export function retryTitle(key: string) {
  for (const i of itemsOf(key)) if (i.state === 'waiting') Object.assign(i, { nextTry: 0, ...(i.pickFail ? { picked: undefined, pickFail: undefined } : {}) });
  if (kept().titles[key]) kept().titles[key].checkedAt = undefined;
  saveKept();
  void work();
}
export const qualityOfFile = (i: KeptItem) => parseRelease(i.release ?? '').resolution;
