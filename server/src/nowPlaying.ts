// The details behind "Watching now" in Watch Stats: what each player says about itself (its "stats for
// nerds"), and what this server is sending it. Kept in memory only, and gone once it stops.
import type { Response } from 'express';
import { converting } from './convert';
import { limitsOf, limitText } from './limits';

export type Row = [string, string];
export type PlayState = 'playing' | 'paused' | 'loading';
interface Report {
  user: string;
  /** Which signed-in device, as the streams know it. */
  device: string;
  ip: string;
  state: PlayState | 'closed';
  position: number;
  duration: number;
  rows: Row[];
  at: number;
}

/** Players report every 15 s, or every 3 while someone's looking. */
const SLOW_MS = 15_000;
const FAST_MS = 3_000;
const FRESH_MS = 40_000;
const reports = new Map<string, Report>();
let looked = 0;

/** Someone has the details open: players should report more often. */
export const looking = () => void (looked = Date.now());

const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
const secs = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(0, v), 1e6) : 0);

/** One player's report. Says how many ms until it should send the next. `key` is history.ts's for the viewing. */
export function report(key: string, from: { user: string; device: string; ip: string }, body: Record<string, unknown>, now = Date.now()): number {
  const state = body.state === 'paused' || body.state === 'loading' || body.state === 'closed' ? body.state : 'playing';
  const rows = (Array.isArray(body.rows) ? body.rows.slice(0, 40) : [])
    .map((r): Row => (Array.isArray(r) ? [line(r[0], 40), line(r[1], 300)] : ['', '']))
    .filter(([k, v]) => k && v);
  for (const [k, r] of reports) if (now - r.at > FRESH_MS * 2) reports.delete(k);
  if (reports.size < 200 || reports.has(key)) reports.set(key, { ...from, state, position: secs(body.position), duration: secs(body.duration), rows, at: now });
  return now - looked < 20_000 ? FAST_MS : SLOW_MS;
}

/** The signed-in device a viewing is on, while its player says it's open. */
export const playerOf = (key: string, now = Date.now()) => ((r) => (r && r.state !== 'closed' && now - r.at <= FRESH_MS ? r.device : undefined))(reports.get(key));

/** What's known about a viewing now, or undefined for an app that doesn't report. */
export function detailsOf(key: string, showIp: boolean, now = Date.now()) {
  const r = reports.get(key);
  // Closed is remembered until the viewing's last save has gone quiet too.
  if (!r || now - r.at > (r.state === 'closed' ? FRESH_MS * 2 : FRESH_MS)) return undefined;
  if (r.state === 'closed') return { state: r.state, position: 0, duration: 0, rows: [] as Row[] };
  const rows = [...r.rows];
  const s = sent(r.device, now);
  if (s) {
    const work = converting(r.device);
    rows.push(['Server', work ? `${s.how}, ${work}` : s.how]);
    rows.push(['Server sending', `${mbit(s.rate)} now · ${mbit(s.average)} average · ${size(s.bytes)} so far`]);
  }
  const limit = limitText(limitsOf(r.user, r.device));
  if (limit) rows.push(['Limited to', limit]);
  if (showIp && r.ip) rows.push(['Address', r.ip.replace(/^::ffff:/, '')]);
  return { state: r.state, position: r.position + (r.state === 'playing' ? (now - r.at) / 1000 : 0), duration: r.duration, rows };
}

const mbit = (bitsPerSecond: number) => `${(bitsPerSecond / 1e6).toFixed(1)} Mbit/s`;
const size = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.round(b / 1e6)} MB`);

// ---- What the server is sending, by device ------------------------------------------------------
interface Meter {
  what: string;
  how: string;
  bytes: number;
  since: number;
  last: number;
  open: Map<Response, () => number>;
  /** Total bytes at a few recent moments, for the speed. */
  marks: [number, number][];
}
const meters = new Map<string, Meter>();
const total = (m: Meter) => m.bytes + [...m.open.values()].reduce((n, read) => n + read(), 0);

/** Counts a response to this device. `what` is the film: another one starts from zero. */
export function sending(res: Response, device: string, what: string, how: string) {
  const now = Date.now();
  let m = meters.get(device);
  if (!m || m.what !== what) meters.set(device, (m = { what, how, bytes: 0, since: now, last: now, open: new Map(), marks: [[now, 0]] }));
  const meter = m;
  meter.how = how;
  meter.last = now;
  const socket = res.socket;
  // A connection is used again for the next request, so only what's written from here on.
  const from = socket?.bytesWritten ?? 0;
  const read = () => Math.max(0, (socket?.bytesWritten ?? 0) - from);
  meter.open.set(res, read);
  let counted = false;
  const done = () => {
    if (counted) return;
    counted = true;
    meter.bytes += read();
    meter.open.delete(res);
    meter.last = Date.now();
  };
  // 'finish' comes first when all of it was sent; the connection may then start on something else.
  res.on('finish', done);
  res.on('close', done);
}

setInterval(() => {
  const now = Date.now();
  for (const [k, m] of meters) {
    if (!m.open.size && now - m.last > 10 * 60_000) meters.delete(k);
    else {
      m.marks.push([now, total(m)]);
      while (m.marks.length > 6) m.marks.shift();
    }
  }
}, 2000).unref();

export function sent(device: string, now = Date.now()) {
  const m = meters.get(device);
  if (!m || (!m.open.size && now - m.last > 60_000)) return undefined;
  const bytes = total(m);
  const [at, had] = m.marks[0];
  return { how: m.how, bytes, rate: ((bytes - had) * 8000) / Math.max(1000, now - at), average: (bytes * 8000) / Math.max(1000, now - m.since) };
}
