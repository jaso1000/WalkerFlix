// Video above what an account may play, made to fit for the phone and TV apps: HLS, converted as it's
// watched. (The browser has its own way, /play in streamRoutes.ts.) The playlists list the whole film in
// six-second parts from the start, so the player skips, resumes and shows the time as with any file; a part
// that isn't made yet is waited for, and jumping further than that starts ffmpeg again from there.
//
// One conversion per device. Parts sit in the temporary folder: a little way ahead of what's being watched
// (ffmpeg is paused beyond that) and a little behind it, and all of it goes when they stop.
import { ChildProcess, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { openArgs } from './services/homeGuard';
import type { Limits } from './types';

const PART = 6;
/** Parts made beyond the last one asked for. */
const AHEAD = 12;
/** A part this far past what's made is worth waiting for, rather than starting again. */
const WAIT_FOR = 6;
const BEHIND = 8;
const WAIT_MS = 45_000;
/** Nothing asked for in this long: stop reading. The parts stay a while, for a film that's paused. */
const IDLE_MS = 90_000;
const GONE_MS = 15 * 60_000;
const ROOT = path.join(os.tmpdir(), 'walkerflix-parts');
/** Windows can't pause a program. There ffmpeg reads little faster than it's watched, and stops if it still gets far ahead. */
const NO_PAUSE = process.platform === 'win32';
const EASY = NO_PAUSE ? ['-readrate', '1.2', '-readrate_initial_burst', String(AHEAD * PART)] : [];
/** Windows won't delete a file that ffmpeg is still letting go of. */
const GONE = { recursive: true, force: true, maxRetries: 10, retryDelay: 200 };

/** Source codecs the GPU decodes too (UHD 630 era); anything else is decoded on the CPU and uploaded. */
export const GPU_DECODES = new Set(['h264', 'hevc', 'mpeg2video', 'vc1', 'vp9']);

export interface Source {
  url: string;
  duration: number;
  video?: { codec: string; width?: number; height?: number; hdr?: boolean };
  audio: { index: number; language?: string; title?: string; default: boolean }[];
  subs: { index: number; language?: string; title?: string; default: boolean; forced: boolean; image: boolean }[];
}

/** The picture an account's limits leave room for: its height, and its bit rate with the sound and the peaks allowed for. */
export function fitting(l: Limits): { height: number; kbps: number } {
  const mbps = l.maxMbps ?? 0;
  const height = Math.min(l.maxHeight || 1080, mbps && mbps < 3 ? 480 : mbps && mbps < 8 ? 720 : 1080);
  const most = height > 720 ? 8000 : height > 480 ? 4000 : 1800;
  return { height, kbps: Math.round(Math.min(most, mbps ? Math.max(300, mbps * 800 - 200) : Infinity)) };
}

export const countParts = (duration: number) => Math.max(1, Math.ceil(duration / PART - 0.02));
const q = (s: string) => s.replace(/["\r\n]/g, "'");
const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]+)*$/;
const MAX_AUDIO = 8;
const MAX_SUBS = 20;
export const soundOf = (s: Source) => s.audio.slice(0, MAX_AUDIO);
/** Picture subtitles (from discs) can't be sent this way. */
export const wordsOf = (s: Source) => s.subs.filter((x) => !x.image).slice(0, MAX_SUBS);

/** `pick`: what it should start with, for a player that can't be told afterwards (a Chromecast). `only`: and nothing else, for one that goes by its own language settings (AirPlay). */
export function master(s: Source, l: Limits, pick: { audio?: number; sub?: number; only?: boolean } = {}): string {
  const { height, kbps } = fitting(l);
  const name = (x: { language?: string; title?: string }, i: number, taken: Set<string>) => {
    let n = q(x.title || x.language || `Track ${i + 1}`);
    if (taken.has(n)) n += ` (${i + 1})`; // two the same would count as one
    taken.add(n);
    return n;
  };
  const lang = (x: { language?: string }) => (x.language && LANG.test(x.language) && x.language !== 'und' ? `,LANGUAGE="${x.language}"` : '');
  const out = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-INDEPENDENT-SEGMENTS'];
  const a = new Set<string>();
  const t = new Set<string>();
  const sound = soundOf(s);
  const chosen = sound.findIndex((x) => x.index === pick.audio);
  const main = chosen >= 0 ? chosen : Math.max(0, sound.findIndex((x) => x.default));
  sound.forEach((x, i) => (!pick.only || i === main) && out.push(`#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="sound",NAME="${name(x, i, a)}"${lang(x)},DEFAULT=${i === main ? 'YES' : 'NO'},AUTOSELECT=YES,CHANNELS="2",URI="a${x.index}.m3u8"`));
  const words = wordsOf(s).filter((x) => !pick.only || x.index === pick.sub);
  words.forEach((x, i) => out.push(`#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="words",NAME="${name(x, i, t)}"${lang(x)},DEFAULT=${x.index === pick.sub ? 'YES' : 'NO'},AUTOSELECT=${x.forced ? 'YES,FORCED=YES' : x.index === pick.sub ? 'YES' : 'NO'},URI="s${x.index}.m3u8"`));
  const w = s.video?.width && s.video.height ? s.video.width / s.video.height : 16 / 9;
  // The height is of a 16:9 picture: a wide film is less tall.
  const tall = Math.min(height, Math.round((height * 16) / 9 / w), s.video?.height ?? height);
  out.push(
    `#EXT-X-STREAM-INF:BANDWIDTH=${Math.round(kbps * 1250 + (sound.length ? 192_000 : 0))},RESOLUTION=${Math.round((tall * w) / 2) * 2}x${Math.round(tall / 2) * 2},CODECS="avc1.640028${sound.length ? ',mp4a.40.2' : ''}"${sound.length ? ',AUDIO="sound"' : ''}${words.length ? ',SUBTITLES="words"' : ''}`,
    'v.m3u8'
  );
  return out.join('\n') + '\n';
}

export function playlist(track: string, duration: number): string {
  const n = countParts(duration);
  const out = ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${PART + 1}`, '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-PLAYLIST-TYPE:VOD'];
  for (let i = 0; i < n; i++) out.push(`#EXTINF:${(i === n - 1 ? Math.max(0.1, duration - i * PART) : PART).toFixed(3)},`, `${track}-${i}.${track[0] === 's' ? 'vtt' : 'ts'}`);
  return out.concat('#EXT-X-ENDLIST').join('\n') + '\n';
}

const stamp = (t: number) => {
  const ms = Math.max(0, Math.round(t * 1000));
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`;
};
const seconds = (s: string) => s.split(':').reduce((t, x) => t * 60 + Number(x), 0);
/** The lines showing during one part, at the film's own times. `from`: where in the film the text's zero is. */
export function wordsDuring(text: string, from: number, part: number): string {
  const a = part * PART;
  const cues: string[] = [];
  for (const block of text.replace(/\r/g, '').split('\n\n')) {
    const m = /^(?:[^\n]*\n)?((?:\d+:)?\d\d:\d\d\.\d{3}) --> ((?:\d+:)?\d\d:\d\d\.\d{3})[^\n]*\n([\s\S]+)$/.exec(block.trim());
    if (!m) continue;
    const s = seconds(m[1]) + from;
    const e = seconds(m[2]) + from;
    if (s < a + PART && e > a) cues.push(`${stamp(s)} --> ${stamp(e)}\n${m[3].trim()}`);
  }
  return `WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:0,LOCAL:00:00:00.000\n\n${cues.join('\n\n')}\n`;
}

/** `parked`: stopped reading because nobody was; what it made is still there. */
interface Run { proc: ChildProcess; from: number; dir: string; ended: boolean; parked?: boolean; failed?: string; stopped: boolean }
interface Session { key: string; source: Source; limits: Limits; gpu: string | null; dir: string; run?: Run; at: number; want: number; made: number }
const sessions = new Map<string, Session>();

try {
  fs.rmSync(ROOT, GONE); // left from before a restart
} catch (e) {
  console.error('[convert] old parts', (e as Error).message);
}

function halt(s: Session) {
  const r = s.run;
  s.run = undefined;
  if (!r) return;
  r.proc.kill('SIGKILL');
  fs.rm(r.dir, GONE, () => undefined);
}
/** What's being made for this device, in words; '' for nothing. */
export function converting(device: string): string {
  const s = sessions.get(device);
  if (!s) return '';
  const f = fitting(s.limits);
  const ahead = Math.max(0, s.made - s.want) * PART;
  return `${f.height}p at up to ${(f.kbps / 1000).toFixed(1)} Mbit/s on the ${s.gpu ? 'Intel GPU' : 'CPU'}, ${ahead} s ahead`;
}
/** `key`: only if it's still that film, and not one started since. */
export function stopConverting(device: string, key?: string) {
  const s = sessions.get(device);
  if (!s || (key && s.key !== key)) return;
  sessions.delete(device);
  halt(s);
  fs.rm(s.dir, GONE, () => undefined);
}

export function videoArgs(s: Source, l: Limits, gpu: string | null): { input: string[]; output: string[] } {
  const { height, kbps } = fitting(l);
  const wide = Math.round((height * 16) / 9);
  const rate = ['-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.2)}k`, '-bufsize', `${kbps * 2}k`, '-force_key_frames', `expr:gte(t,n_forced*${PART})`];
  const w = s.video?.width || 1920;
  const h = s.video?.height || 1080;
  // Within the box, never bigger than it was, and even both ways.
  const by = Math.min(1, wide / w, height / h);
  const size = [Math.round((w * by) / 2) * 2, Math.round((h * by) / 2) * 2];
  const decodes = gpu && GPU_DECODES.has(s.video?.codec ?? '');
  if (gpu)
    return {
      input: decodes ? ['-hwaccel', 'vaapi', '-hwaccel_output_format', 'vaapi', '-hwaccel_device', gpu] : ['-vaapi_device', gpu],
      output: [
        '-vf',
        !decodes ? `scale=${size.join(':')},format=nv12,hwupload` : s.video?.hdr ? `scale_vaapi=w=${size[0]}:h=${size[1]}:format=p010,tonemap_vaapi=format=nv12:t=bt709:m=bt709:p=bt709` : `scale_vaapi=w=${size[0]}:h=${size[1]}:format=nv12`,
        '-c:v', 'h264_vaapi', '-bf', '0', '-g', '250', ...rate,
      ],
    };
  return { input: [], output: ['-vf', `scale=${size.join(':')}`, '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-bf', '0', '-sc_threshold', '0', '-g', '250', ...rate] };
}

let runs = 0;
function begin(s: Session, from: number) {
  halt(s);
  const dir = path.join(s.dir, String(++runs));
  fs.mkdirSync(dir, { recursive: true });
  const v = videoArgs(s.source, s.limits, s.gpu);
  // temp_file: a part has its name only once it's whole.
  const hls = (t: string) => ['-muxdelay', '0', '-muxpreload', '0', '-output_ts_offset', String(from * PART), '-f', 'hls', '-hls_time', String(PART), '-hls_list_size', '2', '-hls_segment_type', 'mpegts', '-hls_flags', 'temp_file', '-start_number', String(from), '-hls_segment_filename', path.join(dir, `${t}-%d.ts`), path.join(dir, `${t}.m3u8`)];
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', ...v.input, ...EASY, '-ss', String(from * PART), ...openArgs(s.source.url), '-map', '0:v:0', ...v.output, '-an', '-sn', '-dn', '-map_chapters', '-1', ...hls('v')];
  for (const a of soundOf(s.source)) args.push('-map', `0:a:${a.index}`, '-vn', '-sn', '-dn', '-map_chapters', '-1', '-af', 'aresample=async=1:first_pts=0', '-c:a', 'aac', '-ac', '2', '-ar', '48000', '-b:a', '160k', ...hls(`a${a.index}`));
  for (const x of wordsOf(s.source)) args.push('-map', `0:s:${x.index}`, '-c:s', 'webvtt', '-flush_packets', '1', '-f', 'webvtt', path.join(dir, `s${x.index}.vtt`));
  const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const run: Run = { proc, from, dir, ended: false, stopped: false };
  let err = '';
  proc.stderr!.on('data', (d) => (err = (err + d).slice(-1500)));
  proc.on('error', (e) => Object.assign(run, { ended: true, failed: e.message }));
  proc.on('close', (code) => {
    run.ended = true;
    if (code !== 0 && !run.parked && s.run === run) {
      run.failed = err.trim().split('\n').pop()?.replace(/https?:\/\/\S+/g, '…') || `ffmpeg stopped (${code})`;
      console.error(`[convert] ${run.failed}`);
    }
  });
  s.run = run;
  s.made = from - 1;
  s.want = from;
  const f = fitting(s.limits);
  console.log(`[convert] from ${from * PART}s, ${f.height}p at up to ${f.kbps} kbit/s${s.gpu ? ' on GPU' : ' on CPU'}`);
}

/** Stops reading. What's made can still be watched: going on past it starts again from there. */
function park(r: Run) {
  r.ended = r.parked = true;
  r.proc.kill('SIGKILL');
}

const here = (r: Run, track: string, n: number) => fs.existsSync(path.join(r.dir, `${track}-${n}.ts`));
/** How far it has got, keeping it to a little way ahead and tidying up behind. */
function look(s: Session) {
  const r = s.run;
  if (!r) return;
  while (here(r, 'v', s.made + 1)) s.made++;
  if (NO_PAUSE) {
    if (!r.ended && s.made >= s.want + AHEAD * 4) park(r);
    return;
  }
  const far = s.made >= s.want + AHEAD;
  if (!r.ended && far !== r.stopped && (far || s.made < s.want + AHEAD - 3)) {
    r.proc.kill(far ? 'SIGSTOP' : 'SIGCONT');
    r.stopped = far;
  }
}

export interface Part { file?: string; text?: string }
/** One part of one track ("v", "a0", "s2"), made if need be. */
export async function part(device: string, key: string, source: Source, limits: Limits, gpu: string | null, track: string, n: number, gone: () => boolean): Promise<Part> {
  let s = sessions.get(device);
  const same = s && s.key === key && s.limits.maxMbps === limits.maxMbps && s.limits.maxHeight === limits.maxHeight;
  if (!s || !same) {
    stopConverting(device);
    s = { key, source, limits, gpu, dir: path.join(ROOT, `${Date.now().toString(36)}-${++runs}`), at: Date.now(), want: n, made: n - 1 };
    sessions.set(device, s);
  }
  s.source.url = source.url;
  s.at = Date.now();
  const file = track[0] === 's' ? 'v' : track;
  const reach = (r: Run) => n >= r.from && n <= Math.max(s!.made, r.from) + WAIT_FOR;
  look(s);
  // Sound and subtitles follow the picture: it alone decides where to be, or two parts a jump apart would fight over it.
  const start = Date.now();
  let tried = 0;
  for (;;) {
    if (sessions.get(device) !== s || gone()) throw Object.assign(new Error('Stopped'), { status: 410 });
    const r = s.run;
    if (r && here(r, file, n) && (track[0] !== 's' || (r.ended && !r.parked) || here(r, 'v', n + 1))) {
      if (track === 'v') tidy(s, r, n);
      if (track[0] !== 's') return { file: path.join(r.dir, `${track}-${n}.ts`) };
      const text = await fs.promises.readFile(path.join(r.dir, `${track}.vtt`), 'utf8').catch(() => '');
      return { text: wordsDuring(text, r.from * PART, n) };
    }
    const lead = track === 'v' || Date.now() - start > 1500;
    if (!r || (lead && (!reach(r) || r.failed || r.parked))) {
      if (r?.failed && ++tried > 2) throw Object.assign(new Error('This one couldn’t be converted.'), { status: 502 });
      begin(s, n);
    } else if (r.ended && !r.failed && !r.parked) {
      // Past the end of this track: the sound can be a little shorter than the picture.
      return { text: '' };
    }
    if (Date.now() - start > WAIT_MS) throw Object.assign(new Error('Converting is taking too long.'), { status: 504 });
    s.at = Date.now();
    s.want = track === 'v' ? n : Math.max(s.want, n);
    look(s);
    await new Promise((ok) => setTimeout(ok, 120));
  }
}

function tidy(s: Session, r: Run, n: number) {
  s.want = n;
  const old = n - BEHIND;
  if (old < r.from) return;
  for (const t of ['v', ...soundOf(s.source).map((a) => `a${a.index}`)]) fs.rm(path.join(r.dir, `${t}-${old}.ts`), { force: true }, () => undefined);
}

setInterval(() => {
  for (const [device, s] of sessions) {
    look(s);
    const idle = Date.now() - s.at;
    if (idle > GONE_MS) stopConverting(device);
    else if (idle > IDLE_MS && s.run && !s.run.ended) park(s.run);
  }
}, 1000).unref();
