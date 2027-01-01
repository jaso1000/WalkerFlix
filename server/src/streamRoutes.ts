// Browser playback (/api/stream/:profileId/...). Browsers can't decode the audio in most Usenet
// releases (TrueHD, DTS, Dolby Digital) and don't play MKV reliably, so for the web player the
// server repackages the stream on the fly: the video is copied untouched (or, for heavy files,
// re-encoded to 1080p/720p H.264 - on the Intel GPU when available), the chosen audio track
// is converted to stereo AAC, and it's sent as fragmented MP4. Nothing is written to disk.
//
// The InfiniDysk file is named by its path (as InfiniDysk's own /api/v1/files lists it); the
// server makes the playback link itself with the profile's stored key, so the browser never sends
// a URL for the server to fetch. A live stream can't be seeked, so the player asks again with
// ?start= when you jump. Phones and TVs don't use any of this - they play InfiniDysk's link
// directly with their own decoders (and pass Atmos/DTS through to a receiver), or the same file
// through /file when they're away from home.
import { ChildProcess, spawn } from 'child_process';
import { createReadStream, existsSync, statSync } from 'fs';
import { pipeline } from 'stream/promises';
import { Request, Response, Router } from 'express';
import { requestSessionId, validateIdParam } from './auth';
import { castFor, deviceFrom, endCast, isSmartDisplay, startCast } from './castStore';
import { handOver, limitsOf, mayOpen, paceFor, startStream, tighter, tooMany, serviceFor } from './limits';
import { countParts, GPU_DECODES, master, part, playlist, soundOf, stopConverting, wordsOf } from './convert';
import { mayPlay } from './devices';
import { hold, used } from './hold';
import { pickQuality, tallOf, typeOf, VideoInfo } from './webVideo';
import { keptFile } from './keepStore';
import { sending } from './nowPlaying';
import { fetchFor, openArgs, openOutside, relayFor } from './services/homeGuard';
import { openUrl } from './services/openUrl';
import { noSlash, ServiceConfig } from './types';

export const streamRouter = Router();

// Intel Quick Sync (VAAPI): when the host's /dev/dri is passed in (docker-compose.yml) and a test
// encode works, re-encoding runs on the GPU - about 8x real time for a 1080p remux on a UHD 630,
// versus ~3x on the CPU with libx264 - and leaves the CPU free. Checked once at startup;
// WALKERPLAY_HWACCEL=off forces the CPU.
const RENDER_NODE = '/dev/dri/renderD128';
const gpuReady: Promise<boolean> =
  process.env.WALKERPLAY_HWACCEL === 'off' || !existsSync(RENDER_NODE)
    ? Promise.resolve(false)
    : new Promise((resolve) => {
        const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-vaapi_device', RENDER_NODE, '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24', '-t', '1', '-vf', 'format=nv12,hwupload', '-c:v', 'h264_vaapi', '-f', 'null', '-'], { stdio: 'ignore' });
        p.on('error', () => resolve(false));
        p.on('close', (code) => {
          console.log(code === 0 ? '[stream] Intel GPU encoding available' : '[stream] no GPU encoding, using the CPU');
          resolve(code === 0);
        });
      });
streamRouter.param('profileId', validateIdParam);

interface Probe {
  duration: number;
  /** Whole-file bit rate, bits/s. */
  bitrate: number;
  video?: VideoInfo;
  audio: { index: number; codec: string; channels?: number; language?: string; title?: string; default: boolean }[];
  chapters?: { start: number; end: number; title: string }[];
  /** Subtitle tracks. `image` ones (Blu-ray PGS, DVD) can only be burned into the picture. */
  subs: { index: number; codec: string; language?: string; title?: string; default: boolean; forced: boolean; image: boolean }[];
}

const IMAGE_SUBS = new Set(['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'xsub']);
const TEXT_SUBS = new Set(['subrip', 'ass', 'ssa', 'webvtt', 'mov_text', 'text']);

interface CacheEntry {
  url: string;
  /** What ffmpeg is given: the same, or one that keeps it out of the house (homeGuard.ts). */
  input: string;
  /** The link may lead into the house. */
  home: boolean;
  expires: number;
  probe?: Probe;
}

// Keyed by user + profile + path. InfiniDysk links last ~6 h; reuse one for 5 h.
const cache = new Map<string, CacheEntry>();
const LINK_TTL_MS = 5 * 60 * 60 * 1000;

function validPath(p: unknown): p is string {
  return typeof p === 'string' && p.length > 0 && p.length < 2000 && !p.includes('\0');
}

async function linkFor(idysk: ServiceConfig | null, key: string, path: string): Promise<CacheEntry> {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now() && (!idysk || hit.home === !!idysk.home)) return hit;
  if (!idysk) {
    // Kept on this server: ffmpeg reads the file itself. Looked up by setup() for this account.
    const file = keptFile(key.split(':')[0], path)?.file;
    if (!file) throw Object.assign(new Error('That’s no longer on the server.'), { status: 404 });
    const entry = { url: file, input: file, home: true, expires: Date.now() + LINK_TTL_MS };
    cache.set(key, entry);
    return entry;
  }
  const base = noSlash(idysk.baseUrl);
  const res = await fetchFor(idysk.home, `${base}/api/v1/links`, {
    method: 'POST',
    headers: { 'X-Api-Key': idysk.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => null)) as { url?: string } | null;
  if (!res.ok || !body?.url) throw new Error(`InfiniDysk couldn’t make a playback link (${res.status})`);
  const url = body.url.startsWith('http') ? body.url : `${base}${body.url}`;
  const expires = Date.now() + LINK_TTL_MS;
  const entry: CacheEntry = { url, input: idysk.home ? url : await relayFor(url, expires), home: !!idysk.home, expires };
  if (cache.size > 200) cache.clear();
  cache.set(key, entry);
  return entry;
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args);
    let out = '';
    let err = '';
    const timer = setTimeout(() => proc.kill('SIGKILL'), timeoutMs);
    // As text here, so a letter split between two pieces stays whole.
    proc.stdout!.setEncoding('utf8').on('data', (d) => (out += d));
    proc.stderr!.on('data', (d) => (err += d));
    proc.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error(err.trim().split('\n').pop() || `${cmd} exited with ${code}`));
    });
  });
}

async function probe(entry: CacheEntry, timeoutMs = 60_000): Promise<Probe> {
  if (entry.probe) return entry.probe;
  const json = JSON.parse(await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', '-show_chapters', ...openArgs(entry.input)], timeoutMs)) as {
    format?: { duration?: string; bit_rate?: string };
    chapters?: { start_time?: string; end_time?: string; tags?: { title?: string } }[];
    streams?: { codec_type?: string; codec_name?: string; width?: number; height?: number; color_transfer?: string; profile?: string; level?: number; side_data_list?: { dv_profile?: number }[]; channels?: number; tags?: Record<string, string>; disposition?: { default?: number; forced?: number } }[];
  };
  const streams = json.streams ?? [];
  const v = streams.find((s) => s.codec_type === 'video' && s.codec_name !== 'mjpeg' && s.codec_name !== 'png');
  const result: Probe = {
    duration: Number(json.format?.duration ?? 0) || 0,
    bitrate: Number(json.format?.bit_rate ?? 0) || 0,
    video: v ? { codec: v.codec_name ?? '', width: v.width, height: v.height, hdr: v.color_transfer === 'smpte2084' || v.color_transfer === 'arib-std-b67', ...(v.codec_name === 'hevc' ? { profile: v.profile === 'Main' ? 1 : v.profile === 'Main 10' ? 2 : undefined, level: v.level, dolbyOnly: v.side_data_list?.some((d) => d.dv_profile === 5) } : {}) } : undefined,
    audio: streams
      .filter((s) => s.codec_type === 'audio')
      .map((s, index) => ({
        index,
        codec: s.codec_name ?? '',
        channels: s.channels,
        language: s.tags?.language,
        title: s.tags?.title,
        default: s.disposition?.default === 1,
      })),
    subs: streams
      .filter((s) => s.codec_type === 'subtitle')
      .map((s, index) => ({
        index,
        codec: s.codec_name ?? '',
        language: s.tags?.language,
        title: s.tags?.title,
        default: s.disposition?.default === 1,
        forced: s.disposition?.forced === 1 || /forced/i.test(s.tags?.title ?? ''),
        image: IMAGE_SUBS.has(s.codec_name ?? ''),
      }))
      .filter((s) => s.image || TEXT_SUBS.has(s.codec)),
  };
  // Chapters (Blu-ray remuxes and many WEB-DLs have them): the player marks them on the timeline and
  // lists them. One "chapter" covering the whole file is no use, so fewer than two means none.
  const chapters = (json.chapters ?? [])
    .map((c, i) => ({ start: Number(c.start_time) || 0, end: Number(c.end_time) || 0, title: c.tags?.title?.trim() || `Chapter ${i + 1}` }))
    .filter((c) => c.end > c.start)
    .slice(0, 200);
  result.chapters = chapters.length >= 2 ? chapters : [];
  entry.probe = result;
  return result;
}

/** The sound tracks in a file, for playFlow's language check. The web player's probe reuses the answer. */
export async function audioIn(userId: string, profileId: string, idysk: ServiceConfig, path: string, timeoutMs: number) {
  return (await probe(await linkFor(idysk, `${userId}:${profileId}:${path}`, path), timeoutMs)).audio;
}

function setup(req: { userId?: string; device?: string; params: { profileId: string }; query: Record<string, unknown> }) {
  const path = req.query.path;
  if (!validPath(path)) throw Object.assign(new Error('A file path is required.'), { status: 400 });
  // Everything that comes this way is converted to fit, or only looks at the file. /file sends it as it is, and checks for itself.
  if (!mayOpen(req.userId!, req.device!, path, true)) throw Object.assign(new Error('This account can’t play that one.'), { status: 403 });
  const key = `${req.userId}:${req.params.profileId}:${path}`;
  if (path.startsWith('disk:')) {
    if (!keptFile(req.userId!, path)) throw Object.assign(new Error('That’s no longer on the server.'), { status: 404 });
    return { path, idysk: null, key };
  }
  const idysk = serviceFor(req.userId!, req.params.profileId, 'infinidysk');
  if (!idysk?.baseUrl || !idysk.apiKey) throw Object.assign(new Error("InfiniDysk isn't configured for this profile."), { status: 400 });
  return { path, idysk, key };
}

const fail = (res: import('express').Response, e: unknown) => {
  const status = (e as { status?: number }).status ?? 502;
  console.error(`[stream] failed (${status}): ${e instanceof Error ? e.message : String(e)}`);
  if (!res.headersSent) res.status(status).json({ error: e instanceof Error ? e.message : 'Stream failed.' });
  else res.destroy();
};

// The file exactly as it is, for the apps when they're away from home and can't reach InfiniDysk
// themselves (native data/Routes.kt). Ranges are passed on, so seeking works.
streamRouter.get('/:profileId/file', (req, res) => void sendFile({ userId: req.userId!, device: req.device!, profileId: req.params.profileId, path: req.query.path, saving: req.query.save === '1' }, req, res));
async function sendFile({ userId, device, profileId, path, saving }: { userId: string; device: string; profileId: string; path: unknown; saving?: boolean }, req: Request, res: Response) {
  const local = validPath(path) && path.startsWith('disk:') ? keptFile(userId, path) : null;
  if (validPath(path) && path.startsWith('disk:') && !local) return void res.status(404).json({ error: 'That’s no longer on the server.' });
  const idysk = serviceFor(userId, profileId, 'infinidysk');
  if (!validPath(path) || (!local && (!idysk?.baseUrl || !idysk.apiKey))) {
    res.status(400).json({ error: 'path is required.' });
    return;
  }
  if (!mayOpen(userId, device, path)) return void res.status(403).json({ error: 'This account can’t play that one.' });
  // Saving to a phone isn't watching, but keeps to the same speed.
  const done = saving ? () => undefined : startStream(userId, device);
  if (!done) return void res.status(429).json({ error: tooMany(userId) });
  res.on('close', done);
  if (!saving) sending(res, device, path, local ? 'Sending the copy kept on the server, as it is' : 'Sending the file as it is');
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  const key = `${userId}|${profileId}|${path}`;
  const range = req.get('range');
  const paces = () => paceFor(userId, saving ? `${device}|save` : device);
  if (local) {
    try {
      const size = statSync(local.file).size;
      const m = range?.match(/^bytes=(\d*)-(\d*)$/);
      let from = 0;
      let to = size - 1;
      if (m && (m[1] || m[2])) {
        from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
        if (m[1] && m[2]) to = Math.min(to, Number(m[2]));
        if (from > to) return void res.status(416).setHeader('Content-Range', `bytes */${size}`).end();
        res.status(206).setHeader('Content-Range', `bytes ${from}-${to}/${size}`);
      }
      res.setHeader('Content-Type', /\.(mp4|m4v)$/i.test(local.file) ? 'video/mp4' : 'video/x-matroska');
      res.setHeader('Content-Length', to - from + 1);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'no-store');
      await pipeline([createReadStream(local.file, { start: from, end: to, highWaterMark: 512 * 1024 }), ...paces(), res]);
    } catch (e) {
      if (!stop.signal.aborted) fail(res, e);
    }
    return;
  }
  const ask = async () => {
    const { url, home } = await linkFor(idysk!, key, path);
    return (home ? openUrl : openOutside)(url, range ? { Range: range } : {}, stop.signal);
  };
  try {
    let up = await ask();
    // The kept link ran out: make another.
    if ([401, 403, 404, 410].includes(up.statusCode!)) {
      up.destroy();
      cache.delete(key);
      up = await ask();
    }
    res.status(up.statusCode!);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const v = up.headers[h];
      if (v) res.setHeader(h, v);
    }
    res.setHeader('Cache-Control', 'no-store');
    await pipeline([up, ...paces(), res]);
  } catch (e) {
    if (stop.signal.aborted) return; // they stopped watching, or jumped
    console.error('[stream] file', e instanceof Error ? e.message : e);
    if (!res.headersSent) res.status(502).json({ error: 'InfiniDysk couldn’t be reached.' });
    else res.destroy();
  }
}

streamRouter.get('/:profileId/probe', async (req, res) => {
  try {
    const { path, idysk, key } = setup(req);
    res.json({ ...(await probe(await linkFor(idysk, key, path))), gpu: await gpuReady });
  } catch (e) {
    fail(res, e);
  }
});

// For the phone and TV apps when a file is above what the account may play: converted to fit (convert.ts).
// The file's path is part of the address, so the playlists' relative addresses keep it.
interface Asked { userId: string; profileId: string; device: string; path: string; audio?: number; sub?: number; small?: boolean; only?: boolean }
async function sendHls(who: Asked, name: string, res: Response, how: string) {
  const { userId, device } = who;
  try {
    const { path, idysk, key } = setup({ userId, device, params: { profileId: who.profileId }, query: { path: who.path } });
    const m = /^(?:(master)|(v|a\d{1,2}|s\d{1,2})(?:-(\d{1,5}))?)\.(m3u8|ts|vtt)$/.exec(name);
    if (!m) return void res.status(404).json({ error: 'No such part.' });
    const entry = await linkFor(idysk, key, path);
    const info = await probe(entry);
    if (!info.duration || !info.video) throw new Error('This file can’t be read.');
    const source = { ...info, url: entry.input };
    const own = limitsOf(userId, device);
    const limits = who.small ? { ...own, maxHeight: Math.min(own.maxHeight || 720, 720) } : own;
    const track = m[2];
    if (track && track !== 'v' && !(track[0] === 'a' ? soundOf(source) : wordsOf(source)).some((x) => x.index === Number(track.slice(1)))) return void res.status(404).json({ error: 'No such track.' });
    res.setHeader('Cache-Control', 'no-store');
    if (m[4] === 'm3u8') return void res.type('application/vnd.apple.mpegurl').send(m[1] ? master(source, limits, who) : playlist(track, info.duration));
    const n = Number(m[3]);
    if (!m[3] || n >= countParts(info.duration)) return void res.status(404).json({ error: 'No such part.' });
    if (res.closed) return; // left meanwhile: nothing would say when it's done
    const done = startStream(userId, device);
    if (!done) throw Object.assign(new Error(tooMany(userId)), { status: 429 });
    res.on('close', done);
    let gone = false;
    res.on('close', () => (gone = true));
    const p = await part(device, key, source, limits, (await gpuReady) ? RENDER_NODE : null, track, n, () => gone);
    if (gone) return;
    if (!p.file) return void res.type(track[0] === 's' ? 'text/vtt' : 'video/mp2t').send(p.text ?? '');
    sending(res, device, path, how);
    res.type('video/mp2t');
    res.setHeader('Content-Length', statSync(p.file).size);
    await pipeline([createReadStream(p.file), ...paceFor(userId, device), res]).catch(() => res.destroy());
  } catch (e) {
    if ((e as { status?: number }).status === 410) return void res.destroy(); // they jumped, or left
    fail(res, e);
  }
}
streamRouter.get('/:profileId/hls/:file/:name', (req, res) =>
  sendHls({ userId: req.userId!, profileId: req.params.profileId, device: req.device!, path: Buffer.from(req.params.file, 'base64url').toString('utf8') }, req.params.name, res, 'Converting')
);

// ---- Casting (see castStore.ts) ----
/** The app wants this film on a Chromecast, or over AirPlay: an address for it that needs no sign-in. */
streamRouter.post('/:profileId/cast', (req, res) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const { path } = setup({ userId: req.userId, device: req.device, params: { profileId: req.params.profileId }, query: b });
    const index = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : undefined);
    const token = startCast({ userId: req.userId!, profileId: req.params.profileId, path, audio: index(b.audio), sub: index(b.sub), small: b.small === true, air: b.air === true }, requestSessionId(req)!);
    if (b.air !== true) handOver(req.userId!, req.device!);
    res.json({ token, url: `/api/cast/${token}/master.m3u8` });
  } catch (e) {
    fail(res, e);
  }
});
/** A Samsung or LG TV's own player, for the picture and sound just as they are (src/tv/direct.ts). */
streamRouter.post('/:profileId/direct', (req, res) => {
  try {
    const path = req.body?.path as unknown;
    if (!validPath(path)) throw Object.assign(new Error('A file path is required.'), { status: 400 });
    if (!mayOpen(req.userId!, req.device!, path)) throw Object.assign(new Error('This account can’t play that one.'), { status: 403 });
    // Nothing shrinks it on the way, so with a limit on speed it goes the other way (/play), which fits it in.
    if (limitsOf(req.userId!, req.device).maxMbps) throw Object.assign(new Error('This account has a speed limit.'), { status: 403 });
    const token = startCast({ userId: req.userId!, profileId: req.params.profileId, path, direct: true }, requestSessionId(req)!);
    res.json({ token, url: `/api/cast/${token}/file` });
  } catch (e) {
    fail(res, e);
  }
});
streamRouter.delete('/:profileId/cast/:token', (req, res) => {
  const c = endCast(req.params.token, req.device!);
  if (c?.direct) stopReading(c.device);
  else if (c) {
    stopConverting(c.device, `${c.userId}:${c.profileId}:${c.path}`);
    if (c.air) handOver(c.userId, c.device); // it carries on where it was sent from
  }
  res.json({ ok: !!c });
});
/** Not behind the sign-in: the address itself is the key. */
export const castRouter = Router();
castRouter.use((req, res, next) => {
  // The Chromecast's player is a web page of Google's, reading ours.
  res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range, Content-Type, Accept-Encoding', 'Access-Control-Expose-Headers': 'Content-Length, Content-Range', 'Cross-Origin-Resource-Policy': 'cross-origin' });
  if (req.method === 'OPTIONS') return void res.status(204).end();
  next();
});
castRouter.get('/:token/:name', (req, res) => {
  const c = castFor(req.params.token);
  if (!c) return void res.status(404).json({ error: 'That’s no longer being cast.' });
  if (!mayPlay(c.device, res)) return;
  if (c.direct) return void (req.params.name === 'file' ? sendFile(c, req, res) : res.status(404).json({ error: 'No such part.' }));
  if (req.params.name === 'master.m3u8') {
    // The web app can't tell what it's casting to, but the device itself says.
    if (isSmartDisplay(req.get('user-agent'), req.get('cast-device-capabilities'))) c.small = true;
    console.log(`[cast] fetched by ${/CrKey\/[\d.]+( DeviceType\/\w+)?/.exec(req.get('user-agent') ?? '')?.[0] ?? 'something else'}, ${c.small ? '720p' : '1080p'} at most`);
  }
  if (!c.air) return void sendHls(c, req.params.name, res, 'Converting for a Chromecast');
  // The track numbers come with the address: they can change without asking for another.
  const index = (v: unknown) => (typeof v === 'string' && /^\d{1,2}$/.test(v) ? Number(v) : undefined);
  if (req.params.name === 'master.m3u8') handOver(c.userId, deviceFrom(c));
  void sendHls({ ...c, audio: index(req.query.audio), sub: index(req.query.sub), only: true }, req.params.name, res, 'Converting for AirPlay');
});

/** The player closed: nothing more to make. */
streamRouter.delete('/:profileId/hls/:file', (req, res) => {
  stopConverting(req.device!, `${req.userId}:${req.params.profileId}:${Buffer.from(req.params.file, 'base64url').toString('utf8')}`);
  res.json({ ok: true });
});

// Seek preview thumbnails: one small JPEG of the nearest keyframe at ?t= (rounded to 10 s), made on
// demand while you scrub (reading a few MB around that point - making a full set up front would read
// the whole file from Usenet). ~2-3 s each for parts InfiniDysk has to fetch first. Cached in memory;
// one at a time per device, a newer request replaces an older one still running.
const thumbCache = new Map<string, Buffer>();
const thumbBusy = new Map<string, ChildProcess>();
streamRouter.get('/:profileId/thumb', async (req, res) => {
  try {
    const { path, idysk, key } = setup(req);
    const t = Math.max(0, Math.round((Number(req.query.t) || 0) / 10) * 10);
    const ck = `${key}|${t}`;
    const send = (img: Buffer) => {
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      // Kept for a day, and what the admin set may have changed by then.
      for (const h of ['X-WalkerFlix-Limits', 'X-WalkerFlix-No-DTS']) res.removeHeader(h);
      res.end(img);
    };
    const hit = thumbCache.get(ck);
    if (hit) return send(hit);
    const entry = await linkFor(idysk, key, path);
    if (res.closed) return;
    thumbBusy.get(req.device!)?.kill('SIGKILL');
    const proc = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-probesize', '1000000', '-analyzeduration', '0', '-noaccurate_seek', '-skip_frame', 'nokey', '-ss', String(t), ...openArgs(entry.input), '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=320:-2', '-c:v', 'mjpeg', '-q:v', '6', '-f', 'image2', 'pipe:1'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    thumbBusy.set(req.device!, proc);
    const parts: Buffer[] = [];
    proc.stdout!.on('data', (d: Buffer) => parts.push(d));
    const timer = setTimeout(() => proc.kill('SIGKILL'), 10_000);
    res.on('close', () => proc.kill('SIGKILL'));
    proc.on('error', (e) => fail(res, e));
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (thumbBusy.get(req.device!) === proc) thumbBusy.delete(req.device!);
      const img = Buffer.concat(parts);
      if (code !== 0 || !img.length) {
        if (!res.headersSent) res.status(404).end();
        return;
      }
      thumbCache.set(ck, img);
      if (thumbCache.size > 600) thumbCache.delete(thumbCache.keys().next().value!);
      send(img);
    });
  } catch (e) {
    fail(res, e);
  }
});

// Text subtitles come out of the same ffmpeg run as the video (a second output, WebVTT, on fd 3),
// so nothing extra is read from Usenet. They're kept here per playback session and the player
// fetches what's arrived so far. Times are relative to the stream's start, like the video's.
interface SubSession {
  userId: string;
  text: string;
  done: boolean;
  at: number;
}
const subSessions = new Map<string, SubSession>();
const validSid = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{6,40}$/.test(v);

/** The browser player says how many bytes of its stream it has used (see hold.ts). */
streamRouter.post('/:profileId/used', (req, res) => {
  const { sid, bytes } = (req.body ?? {}) as { sid?: unknown; bytes?: unknown };
  if (!validSid(sid) || typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return void res.status(400).json({ error: 'Which stream, and how much?' });
  res.json({ ok: used(req.userId!, sid, bytes) });
});

function keepWords(userId: string, sid: string, out: NodeJS.ReadableStream): SubSession {
  if (subSessions.size > 100) {
    const cutoff = Date.now() - 6 * 3600_000;
    for (const [k, v] of subSessions) if (v.at < cutoff) subSessions.delete(k);
  }
  const session: SubSession = { userId, text: '', done: false, at: Date.now() };
  subSessions.set(sid, session);
  out.setEncoding('utf8');
  out.on('data', (d: string) => {
    if (session.text.length < 3_000_000) session.text += d;
  });
  out.on('end', () => (session.done = true));
  out.on('error', () => (session.done = true));
  return session;
}
streamRouter.get('/:profileId/subs', (req, res) => {
  const sid = req.query.sid;
  const from = Math.max(0, Number(req.query.from) || 0);
  const s = validSid(sid) ? subSessions.get(sid) : undefined;
  if (!s || s.userId !== req.userId) {
    res.json({ text: '', next: from, done: false });
    return;
  }
  s.at = Date.now();
  res.json({ text: s.text.slice(from), next: s.text.length, done: s.done });
});

/**
 * Subtitles by themselves, for a film the TV's own player has (/direct): read out of the file a little faster than
 * it's watched, and fetched from /subs like any others. One at a time for each device.
 */
const reading = new Map<string, { proc: ChildProcess; session: SubSession }>();
const stopReading = (device: string) => {
  reading.get(device)?.proc.kill('SIGKILL');
  reading.delete(device);
};
setInterval(() => {
  // Nobody has asked for more in a while: they've gone.
  for (const [device, r] of reading) if (Date.now() - r.session.at > 30_000) stopReading(device);
}, 10_000).unref();
streamRouter.post('/:profileId/words', async (req, res) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const { path, idysk, key } = setup({ userId: req.userId, device: req.device, params: { profileId: req.params.profileId }, query: b });
    const from = Math.max(0, Number(b.start) || 0);
    const sid = b.sid;
    const entry = await linkFor(idysk, key, path);
    const sub = (await probe(entry)).subs.find((x) => x.index === b.sub && !x.image);
    if (!validSid(sid) || !sub) return void res.status(400).json({ error: 'Which subtitles?' });
    const device = req.device!;
    stopReading(device);
    const proc = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-readrate', '1.5', '-readrate_initial_burst', '90', '-ss', String(from), ...openArgs(entry.input), '-map', `0:s:${sub.index}`, '-c:s', 'webvtt', '-flush_packets', '1', '-f', 'webvtt', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
    const session = keepWords(req.userId!, sid, proc.stdout!);
    reading.set(device, { proc, session });
    proc.on('error', () => (session.done = true));
    proc.on('close', () => reading.get(device)?.proc === proc && reading.delete(device));
    res.json({ from });
  } catch (e) {
    fail(res, e);
  }
});

// One live conversion per device: jumping in the timeline (or switching audio) starts a new one,
// so the old one is stopped straight away instead of reading on in the background.
// Keyed by device (people on one account can watch at the same time); remembers which request it's
// serving so the browser asking again for the same stream (some mobile browsers open it twice)
// doesn't kill the copy that's playing.
const running = new Map<string, { proc: ChildProcess; want: string }>();

// The keyframe at or before `t`. A copied video can only start on one, and the fragmented MP4 starts
// every track's clock at zero on its own - so if the audio began at `t` and the video at the
// keyframe a few seconds earlier, the sound would play that far ahead of the picture. Starting both
// exactly here keeps them together.
function keyframeBefore(url: string, t: number): Promise<number> {
  return new Promise((resolve) => {
    const p = spawn('ffprobe', ['-v', 'error', '-probesize', '1000000', '-analyzeduration', '0', '-select_streams', 'v:0', '-read_intervals', `${t}%+#1`, '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', ...openArgs(url)]);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    const timer = setTimeout(() => p.kill('SIGKILL'), 8000);
    p.on('error', () => resolve(t));
    p.on('close', () => {
      clearTimeout(timer);
      const kf = parseFloat(out.trim().split('\n')[0]);
      resolve(Number.isFinite(kf) && kf <= t + 0.5 && kf > t - 30 ? kf : t);
    });
  });
}

streamRouter.get('/:profileId/play', async (req, res) => {
  try {
    const { path, idysk, key } = setup(req);
    const start = Math.max(0, Number(req.query.start) || 0);
    const audio = Math.max(0, Math.floor(Number(req.query.audio) || 0));
    const asked = String(req.query.q ?? 'auto');
    // Audio delay (ms, + = later): the audio is re-encoded anyway, so shift it in the same pass.
    const adelay = Math.max(-10_000, Math.min(10_000, Math.round(Number(req.query.adelay) || 0)));
    // Sound must start FIRST and be gap-free. In this fragmented MP4 the browser plays audio
    // samples back to back (it positions video frames by timestamp, not audio), and the muxer
    // squashes a late-starting track's lead-in into its first sample - so audio that began after
    // the picture (always the case when copying from a keyframe) played early by that gap,
    // seconds after a skip. Half a second of real silence in front (plus any delay), then
    // aresample fills any gaps the source has.
    const delayS = adelay / 1000;
    const padS = 0.5 + Math.max(0, delayS);
    const audioFilter = ['-af', `adelay=${Math.round(padS * 1000)}:all=1,asetpts=PTS-${(padS - delayS).toFixed(3)}/TB,aresample=async=1`];

    const entry = await linkFor(idysk, key, path);
    const info = await probe(entry).catch(() => undefined);
    const subIndex = Number.isInteger(Number(req.query.sub)) ? Number(req.query.sub) : -1;
    const sub = info?.subs.find((x) => x.index === subIndex);
    const sid = validSid(req.query.sid) ? req.query.sid : undefined;

    // Quality: browsers on phones/Wi-Fi can't keep up with a 40 Mbit/s remux (the picture freezes
    // while it waits), and many can't decode HEVC (webVideo.ts). "auto" shrinks those to 1080p at 8 Mbit/s;
    // lighter H.264 files are sent as they are. 'original' / '1080' / '720' force a choice.
    // On Wi-Fi/Ethernet ("net=fast") only what the browser can't decode is converted.
    const fast = req.query.net === 'fast';
    // On mobile data the browser passes on the profile's limits for it, unless a quality was picked by hand.
    const own = (v: unknown, most: number) => (Number(v) > 0 && Number(v) <= most ? Math.round(Number(v)) : undefined);
    const mine = asked === 'auto' ? { maxHeight: own(req.query.maxh, 4320), maxMbps: own(req.query.mbps, 1000) } : {};
    const limits = tighter(limitsOf(req.userId!, req.device), mine);
    let quality = pickQuality(asked, info?.video, info?.bitrate ?? 0, fast, req.query.hevc === '1', { tall: req.query.tall === '1', hdr: req.query.hdr === '1' });
    // TVs take Dolby Digital, so surround stays surround. Anything else gets stereo.
    const dolby = (req.query.sound === 'ac3' || req.query.sound === 'eac3') && (info?.audio[audio]?.channels ?? 2) > 2;
    // Picture subtitles have to be drawn into the video, so that means re-encoding.
    if (sub?.image && quality === 'original') quality = '1080';
    // What this account is allowed: a file above it is converted down to fit.
    const tall = tallOf(info?.video);
    if (quality === 'original' && ((limits.maxHeight && (!tall || tall > limits.maxHeight * 1.1)) || (limits.maxMbps && (!info?.bitrate || info.bitrate > limits.maxMbps * 1e6)))) quality = '1080';
    if (quality !== 'original' && ((limits.maxHeight && limits.maxHeight < 1080) || (limits.maxMbps && limits.maxMbps < 10))) quality = '720';
    const height = Math.min(quality === '720' ? 720 : 1080, limits.maxHeight || 1080);
    // Leaves room for the sound, and for the peaks.
    const kbps = Math.min(quality === '720' ? 4000 : 8000, limits.maxMbps ? Math.max(300, limits.maxMbps * 800 - 200) : Infinity);
    const rate = ['-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.25)}k`, '-bufsize', `${kbps * 2}k`];
    // GPU path (not used for burned-in picture subtitles, which are drawn on the CPU).
    const gpu = quality !== 'original' && !sub?.image && (await gpuReady);
    const gpuDecode = gpu && GPU_DECODES.has(info?.video?.codec ?? '');
    const inputArgs = gpu
      ? gpuDecode
        ? ['-hwaccel', 'vaapi', '-hwaccel_output_format', 'vaapi', '-hwaccel_device', RENDER_NODE]
        : ['-vaapi_device', RENDER_NODE]
      : [];
    // Usenet copies can have a damaged frame here and there. TVs and phones shrug it off, but a
    // browser gives up on the whole film ("HTMLMediaElement.error attribute is not null"). Splitting
    // each frame into its units (removing only filler) makes ffmpeg drop the ones that don't add up.
    const filler = { h264: 12, hevc: 38 }[info?.video?.codec ?? ''];
    const dropDamaged = filler ? ['-bsf:v', `filter_units=remove_types=${filler}`] : [];
    const videoArgs =
      quality === 'original'
        ? ['-c:v', 'copy', ...dropDamaged, ...(info?.video?.codec === 'hevc' ? ['-tag:v', 'hvc1'] : [])]
        : gpu
          ? [
              // HDR (HDR10/HLG) is tone-mapped to normal SDR on the GPU - browsers on SDR screens
              // otherwise show it grey and washed out.
              '-vf',
              gpuDecode
                ? info?.video?.hdr
                  ? `scale_vaapi=w=-2:h='min(${height},ih)':format=p010,tonemap_vaapi=format=nv12:t=bt709:m=bt709:p=bt709`
                  : `scale_vaapi=w=-2:h='min(${height},ih)':format=nv12`
                : `scale=-2:'min(${height},ih)',format=nv12,hwupload`,
              '-c:v', 'h264_vaapi', ...rate, '-g', '48',
            ]
          : [
            '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
            ...(sub?.image
              ? ['-filter_complex', `[0:s:${sub.index}][0:v:0]scale2ref[s][v];[v][s]overlay=eof_action=pass,scale=-2:'min(${height},ih)'[vout]`]
              : ['-vf', `scale=-2:'min(${height},ih)'`]),
            ...rate,
            '-g', '48', '-keyint_min', '48', '-sc_threshold', '0',
          ];
    // Copying: begin on the keyframe, with nothing trimmed (ffmpeg seeks a little before what it's
    // asked for when the video has B-frames, so ask for just after the keyframe to land on it).
    const copying = quality === 'original' && start > 0;
    const begin = copying ? await keyframeBefore(entry.input, start) : start;
    const seekAt = copying && begin !== start ? begin + 0.2 : start;
    // Dolby the TV takes as it is goes untouched, Atmos and all. Nothing can be padded then, so everything keeps
    // the film's own times instead.
    const codec = info?.audio[audio]?.codec;
    const keepSound = quality === 'original' && !adelay && ((codec === 'eac3' && req.query.sound === 'eac3') || (codec === 'ac3' && dolby));
    const soundNow = keepSound ? codec! : dolby ? 'ac3' : 'aac';
    // Where the stream's time 0 is in the film: the start of the padded sound.
    const zeroAt = keepSound ? 0 : begin - 0.5 - Math.max(0, -delayS);
    const want = `${key}|${start}|${audio}|${quality}|${subIndex}|${adelay}|${soundNow}`;
    const textSub = sub && !sub.image && sid ? sub : undefined;
    // Closed, or jumped again, while this was getting ready. Going on would stop the newer one, and leave
    // ffmpeg and this device's place in the count behind for good.
    if (res.closed) return;
    // Saving it in the browser to watch offline isn't watching: it has its own place.
    const saving = req.query.save === '1';
    const device = saving ? `${req.device}|save` : req.device!;
    const prev = running.get(device);
    if (prev && prev.want !== want) prev.proc.kill('SIGKILL');
    const args = [
      '-hide_banner', '-loglevel', 'error',
      ...inputArgs,
      ...(copying ? ['-noaccurate_seek'] : []),
      '-ss', String(seekAt),
      ...openArgs(entry.input),
      '-map', sub?.image && quality !== 'original' ? '[vout]' : '0:v:0', '-map', `0:a:${audio}?`,
      ...videoArgs,
      ...(keepSound ? ['-c:a', 'copy', '-copyts'] : audioFilter),
      ...(keepSound ? [] : dolby ? ['-c:a', 'ac3', '-ac', '6', '-ar', '48000', '-b:a', '640k'] : ['-c:a', 'aac', '-ac', '2', '-b:a', '192k']),
      '-sn', '-dn', '-map_chapters', '-1',
      '-avoid_negative_ts', keepSound ? 'disabled' : 'make_zero',
      '-f', 'mp4', '-movflags', keepSound ? 'frag_keyframe+delay_moov+default_base_moof+frag_discont' : 'frag_keyframe+empty_moov+default_base_moof',
      'pipe:1',
      ...(textSub ? ['-map', `0:s:${textSub.index}`, '-c:s', 'webvtt', '-f', 'webvtt', 'pipe:3'] : []),
    ];
    const done = saving ? () => undefined : startStream(req.userId!, req.device!);
    if (!done) throw Object.assign(new Error(tooMany(req.userId!)), { status: 429 });
    res.on('close', done);
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
    if (textSub && sid) keepWords(req.userId!, sid, proc.stdio[3] as NodeJS.ReadableStream);
    if (!saving) sending(res, req.device!, path, quality === 'original' ? `Copying the video${keepSound ? ' and the sound' : `, sound converted to ${dolby ? 'Dolby Digital 5.1' : 'AAC stereo'}`}` : `Converting to ${height}p at up to ${(kbps / 1000).toFixed(1)} Mbit/s on the ${gpu ? 'Intel GPU' : 'CPU'}${info?.video?.hdr && gpuDecode ? ', HDR to SDR' : ''}${sub?.image ? ', subtitles drawn in' : ''}`);
    running.set(device, { proc, want });
    // A player that reports what it has used is never sent much more than that.
    const held = !saving && sid && req.query.hold === '1' ? hold(req.userId!, sid) : null;
    const through = [...paceFor(req.userId!, device), ...(held ? [held.through] : [])];
    let err = '';
    proc.stderr!.on('data', (d) => (err = (err + d).slice(-2000)));
    proc.on('error', (e) => fail(res, e));
    proc.on('close', (code) => {
      if (running.get(device)?.proc === proc) running.delete(device);
      if (code && code !== 255) console.error(`[stream] ffmpeg exited ${code}: ${err.trim().split('\n').pop() ?? ''}`);
      if (code && code !== 255 && !res.headersSent) fail(res, new Error(err.trim().split('\n').pop() || 'Conversion failed.'));
      else if (!through.length) res.end(); // otherwise it ends when the last of it has gone through
    });
    res.on('close', () => proc.kill('SIGKILL'));

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Accept-Ranges', 'none');
    res.setHeader('X-Stream-Quality', quality);
    res.setHeader('X-Stream-Type', typeOf(quality === 'original' ? info?.video : undefined, soundNow));
    res.setHeader('X-Stream-Sound', keepSound ? 'same' : soundNow);
    res.setHeader('X-Stream-Start', String(zeroAt));
    // Subtitle times count from the seek point.
    res.setHeader('X-Subs-Start', String(keepSound ? 0 : seekAt));
    const began = Date.now();
    let sent = 0;
    proc.stdout!.on('data', (d: Buffer) => (sent += d.length));
    proc.stdout!.once('data', () =>
      console.log(`[stream] web ${saving ? 'download' : 'playback'} started at ${Math.round(start)}s (audio ${audio}, ${quality}${gpu ? ' on GPU' : quality !== 'original' ? ' on CPU' : ''}${sub ? `, subs ${sub.index}${sub.image ? ' burned in' : ''}` : ''}${info ? `, source ${Math.round(info.bitrate / 1e6)} Mbit/s ${info.video?.codec}` : ''})`)
    );
    res.on('close', () => {
      const secs = (Date.now() - began) / 1000;
      console.log(`[stream] closed after ${Math.round(secs)}s, sent ${Math.round(sent / 1e6)} MB (${secs ? Math.round((sent * 8) / secs / 1e5) / 10 : 0} Mbit/s)`);
    });
    if (held) res.on('close', held.close);
    through.reduce<NodeJS.ReadableStream>((from, t) => from.pipe(t), proc.stdout!).pipe(res);
  } catch (e) {
    fail(res, e);
  }
});
