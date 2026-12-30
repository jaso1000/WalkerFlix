// Accounts that aren't the admin's can point the server at a service of their own. This keeps that to
// addresses out on the internet, so an account can't use the server to reach what's in the house: other
// computers, the router, the server itself. The admin can allow it for an account (Settings > Accounts).
//
// The address is checked where the connection is made, not beforehand: a name can lead somewhere else the
// second time it's looked up, and a redirect can lead anywhere.
import dns from 'dns';
import http from 'http';
import net, { LookupFunction } from 'net';
import os from 'os';
import { randomBytes } from 'crypto';
import { AddressInfo } from 'net';
import { Readable } from 'stream';
import { getUserById } from '../store';
import { openUrl } from './openUrl';

/** May this account use addresses in the house? */
export const mayReachHome = (userId: string) => {
  const u = getUserById(userId);
  return !!u && (u.role === 'admin' || u.home === true);
};

// One list each: in a shared one, an IPv6 range that carries IPv4 catches every IPv4 address.
const NOT_OUTSIDE = { ipv4: new net.BlockList(), ipv6: new net.BlockList() };
// This computer, home networks, carriers' and Tailscale's, link-local, and ones that aren't for anybody.
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) NOT_OUTSIDE.ipv4.addSubnet(a, n, 'ipv4');
// The same for IPv6, and the ranges that carry an IPv4 address inside.
for (const [a, n] of [['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2001::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]] as const) NOT_OUTSIDE.ipv6.addSubnet(a, n, 'ipv6');

/** Out on the internet, and not on this server's own network (where IPv6 gives everything a public address). */
export function isOutside(ip: string): boolean {
  const kind = net.isIP(ip);
  if (!kind) return false;
  const type = kind === 6 ? 'ipv6' : 'ipv4';
  if (NOT_OUTSIDE[type].check(ip, type)) return false;
  const ours = new net.BlockList();
  for (const n of Object.values(os.networkInterfaces()).flat()) {
    if (n?.family === 'IPv4') ours.addAddress(n.address, 'ipv4');
    else if (n?.family === 'IPv6' && !n.internal) ours.addSubnet(n.address.split('%')[0], 64, 'ipv6');
  }
  return !ours.check(ip, type);
}

export class HomeAddress extends Error {
  constructor() {
    super('This account can’t use addresses on the home network. The admin can allow it under Accounts.');
  }
}

const lookupOutside: LookupFunction = (host, options, done) =>
  dns.lookup(host, { ...options, all: true }, (e, found) => {
    if (e) return done(e, '', 0);
    if (!found.length || !found.every((f) => isOutside(f.address))) return done(new HomeAddress(), '', 0);
    if (options.all) return done(null, found);
    done(null, found[0].address, found[0].family);
  });

/** A lookup is only made for a name, so an address that's typed as one is checked here. */
function checkUrl(url: URL) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only http and https addresses work.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !isOutside(host)) throw new HomeAddress();
}

const REDIRECT = new Set([301, 302, 303, 307, 308]);
/** `openUrl` that stays out of the house, following redirects itself. */
export async function openOutside(address: string, headers: Record<string, string> = {}, signal?: AbortSignal, send?: { method: string; body?: Buffer }): Promise<http.IncomingMessage> {
  let url = new URL(address);
  for (let hops = 0; ; hops++) {
    checkUrl(url);
    const res = await openUrl(url.toString(), headers, signal, { lookup: lookupOutside, ...send });
    if (!REDIRECT.has(res.statusCode!) || !res.headers.location) return res;
    res.destroy();
    if (hops === 5) throw new Error('Too many redirects.');
    const next = new URL(res.headers.location, url);
    // The key is for the address it was given for.
    if (next.origin !== url.origin) headers = Object.fromEntries(Object.entries(headers).filter(([k]) => /^(accept|range|user-agent)$/i.test(k)));
    if (send && res.statusCode! < 307) {
      send = undefined;
      headers = Object.fromEntries(Object.entries(headers).filter(([k]) => !/^content-/i.test(k)));
    }
    url = next;
  }
}

/** `fetch` for an address somebody typed in. `home`: it may be one in the house. */
export async function fetchFor(home: boolean | undefined, address: string | URL, init: RequestInit = {}): Promise<Response> {
  if (home === true) return fetch(address, init);
  const { signal, ...rest } = init;
  const req = new Request(address, rest); // works out the body, and its type
  const body = req.body ? Buffer.from(await req.arrayBuffer()) : undefined;
  const headers = { ...Object.fromEntries(req.headers), ...(body ? { 'content-length': String(body.length) } : {}) };
  const res = await openOutside(req.url, headers, signal ?? undefined, req.method === 'GET' ? undefined : { method: req.method, body });
  const status = res.statusCode!;
  const empty = status === 204 || status === 205 || status === 304;
  if (empty) res.resume();
  return new Response(empty ? null : (Readable.toWeb(res) as ReadableStream), {
    status,
    statusText: res.statusMessage,
    headers: Object.entries(res.headers).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)] as [string, string]])),
  });
}

// ---- ffmpeg ------------------------------------------------------------------------------------
// It opens addresses itself, so for these accounts it's given one here that reads the real one for it.

const relayed = new Map<string, { url: string; until: number }>();
let relay: Promise<number> | undefined;
const startRelay = () =>
  new Promise<number>((ok, no) => {
    const server = http.createServer(async (req, res) => {
      const to = relayed.get(req.url?.slice(1) ?? '');
      if (!to || to.until < Date.now() || req.method !== 'GET') return void res.writeHead(404).end();
      const stop = new AbortController();
      res.on('close', () => stop.abort());
      try {
        const up = await openOutside(to.url, req.headers.range ? { Range: req.headers.range } : {}, stop.signal);
        const pass = ['content-type', 'content-length', 'content-range', 'accept-ranges'].flatMap((h) => (up.headers[h] ? [[h, up.headers[h]!]] : []));
        res.writeHead(up.statusCode!, Object.fromEntries(pass));
        up.on('error', () => res.destroy());
        up.pipe(res);
      } catch {
        if (!res.headersSent) res.writeHead(502).end();
        else res.destroy();
      }
    });
    server.on('error', no);
    server.listen(0, '127.0.0.1', () => ok((server.address() as AddressInfo).port));
    server.unref();
  });

/** An address for ffmpeg that leads to this one, for as long as the link lasts. */
export async function relayFor(url: string, until: number): Promise<string> {
  const port = await (relay ??= startRelay().catch((e) => ((relay = undefined), Promise.reject(e))));
  for (const [k, v] of relayed) if (v.until < Date.now()) relayed.delete(k);
  const id = randomBytes(24).toString('base64url');
  relayed.set(id, { url, until });
  return `http://127.0.0.1:${port}/${id}`;
}

/** Only real video files: a playlist could name other addresses for ffmpeg to open. */
const VIDEO_ONLY = ['-format_whitelist', 'matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,mpegts,mpeg,avi,asf,flv,ogg'];
/** How ffmpeg and ffprobe are told what to open. */
export const openArgs = (url: string) => [...(/^http:\/\/127\.0\.0\.1:\d+\/[\w-]{32}$/.test(url) && relayed.has(url.slice(-32)) ? VIDEO_ONLY : []), '-i', url];
