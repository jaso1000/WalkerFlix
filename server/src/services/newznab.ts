// Newznab indexer calls for server mode - the server's copy of the client's src/api/newznab.ts
// (search params and the regex XML parser mirror it; keep the two in step). The server is a
// standalone project, so it's duplicated rather than imported.
import { fetchFor } from './homeGuard';
import { IndexerService, noSlash, ServiceConfig } from '../types';

export interface NzbRelease {
  service: IndexerService;
  indexerName: string;
  title: string;
  size: number;
  link: string;
  guid: string;
  pubDate?: number;
  grabs?: number;
  password?: boolean;
}

export type SearchTarget =
  | { type: 'movie'; imdbId?: string; title: string; year?: number }
  | { type: 'tv'; tvdbId?: number; imdbId?: string; title: string; season: number; episode?: number };

const TIMEOUT_MS = 20_000;

export function apiBase(baseUrl: string): string {
  const b = noSlash(baseUrl);
  return /\/api$/i.test(b) ? b : `${b}/api`;
}

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function tag(block: string, name: string): string | undefined {
  const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]) : undefined;
}

function attrs(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /<(?:newznab|nntmux):attr\s+name="([^"]+)"\s+value="([^"]*)"\s*\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(block))) out[m[1].toLowerCase()] = decode(m[2]);
  return out;
}

function indexerError(xml: string): string | null {
  const err = xml.match(/<error\s+code="(\d+)"\s+description="([^"]*)"/i);
  return err ? `${decode(err[2])} (${err[1]})` : null;
}

export function parseNewznab(xml: string, service: IndexerService, indexerName: string): NzbRelease[] {
  const err = indexerError(xml);
  if (err) throw new Error(`${indexerName}: ${err}`);
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
  const out: NzbRelease[] = [];
  for (const item of items) {
    const a = attrs(item);
    const enclosure = item.match(/<enclosure[^>]*url="([^"]+)"[^>]*?(?:length="(\d+)")?/i);
    const title = tag(item, 'title');
    const link = enclosure ? decode(enclosure[1]) : tag(item, 'link');
    if (!title || !link) continue;
    const pub = tag(item, 'pubDate');
    out.push({
      service,
      indexerName,
      title,
      size: Number(a.size ?? enclosure?.[2] ?? 0),
      link,
      guid: tag(item, 'guid') ?? link,
      pubDate: pub ? Date.parse(pub) || undefined : undefined,
      grabs: a.grabs ? Number(a.grabs) : undefined,
      password: a.password === '1' || a.password === '2',
    });
  }
  return out;
}

export function searchParams(target: SearchTarget): Record<string, string> {
  if (target.type === 'movie') {
    const p: Record<string, string> = { t: 'movie', cat: '2000', extended: '1', limit: '100' };
    if (target.imdbId) p.imdbid = target.imdbId.replace(/^tt/i, '');
    else p.q = target.year ? `${target.title} ${target.year}` : target.title;
    return p;
  }
  const p: Record<string, string> = { t: 'tvsearch', cat: '5000', extended: '1', limit: '100', season: String(target.season) };
  if (target.episode !== undefined) p.ep = String(target.episode);
  if (target.tvdbId) p.tvdbid = String(target.tvdbId);
  else if (target.imdbId) p.imdbid = target.imdbId.replace(/^tt/i, '');
  else p.q = target.title;
  return p;
}

/** A search target from a request body, checked field by field (never passed through as-is). */
export function parseTarget(raw: unknown): SearchTarget | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  const title = typeof t.title === 'string' ? t.title.slice(0, 300) : '';
  const imdbId = typeof t.imdbId === 'string' && /^(tt)?\d{1,10}$/i.test(t.imdbId) ? t.imdbId : undefined;
  if (t.type === 'movie') {
    const year = typeof t.year === 'number' && Number.isInteger(t.year) ? t.year : undefined;
    return { type: 'movie', title, imdbId, year };
  }
  if (t.type === 'tv' && typeof t.season === 'number' && Number.isInteger(t.season) && t.season >= 0) {
    const episode = typeof t.episode === 'number' && Number.isInteger(t.episode) && t.episode >= 0 ? t.episode : undefined;
    const tvdbId = typeof t.tvdbId === 'number' && Number.isInteger(t.tvdbId) ? t.tvdbId : undefined;
    return { type: 'tv', title, imdbId, tvdbId, season: t.season, episode };
  }
  return null;
}

async function get(url: string, home: boolean | undefined): Promise<Response> {
  return fetchFor(home, url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'WalkerFlix' } });
}

/** Releases for a film or episode. */
export async function search(service: IndexerService, config: ServiceConfig, target: SearchTarget, name: string, words?: string): Promise<NzbRelease[]> {
  const url = new URL(apiBase(config.baseUrl));
  // `words`: by name instead, for an episode that's numbered differently.
  Object.entries(words ? { t: 'search', cat: '5000', extended: '1', limit: '100', q: words } : searchParams(target)).forEach(([k, v]) => url.searchParams.set(k, v));
  url.searchParams.set('apikey', config.apiKey);
  const res = await get(url.toString(), config.home);
  if (!res.ok) throw new Error(`${name}: search failed (${res.status})`);
  return parseNewznab(await res.text(), service, name);
}

export async function testIndexer(config: ServiceConfig): Promise<void> {
  const url = new URL(apiBase(config.baseUrl));
  url.searchParams.set('t', 'caps');
  url.searchParams.set('apikey', config.apiKey);
  const res = await get(url.toString(), config.home);
  const text = await res.text();
  if (!res.ok) throw new Error(`Indexer returned ${res.status}`);
  const err = indexerError(text);
  if (err) throw new Error(err);
  if (!/<caps[\s>]/i.test(text)) throw new Error('That address didn’t answer like a Newznab indexer.');
  // Caps alone doesn't check the key on every indexer - a tiny search does.
  url.searchParams.set('t', 'search');
  url.searchParams.set('q', 'test');
  url.searchParams.set('limit', '1');
  const e2 = indexerError(await (await get(url.toString(), config.home)).text());
  if (e2) throw new Error(e2);
}

// --- Keeping the key on the server ---------------------------------------
// Indexers put the API key inside every NZB link (as apikey=, r=, i=... it
// varies). Rather than guess the parameter, the key's own text is swapped for
// a placeholder before results leave the server, and put back only when the
// server itself fetches the NZB.

const KEY_PLACEHOLDER = '__WALKERPLAY_KEY__';

export function hideKey(text: string, apiKey: string): string {
  return apiKey ? text.split(apiKey).join(KEY_PLACEHOLDER).split(encodeURIComponent(apiKey)).join(KEY_PLACEHOLDER) : text;
}

/** Anyone can have a name under these, so sharing one says nothing about who runs it. */
const SHARED_BY_ALL = /(^|\.)((com?|net|org|edu|gov|ac)\.[a-z]{2}|duckdns\.org|ddns\.net|no-ip\.(org|com|biz)|dynu\.net|synology\.me|myqnapcloud\.com|ts\.net|trycloudflare\.com|ngrok\.(io|app)|github\.io|workers\.dev|pages\.dev)$/;
/** Who a host belongs to: api.example.com and dl.example.com are both example.com. Undefined for a bare name or an IP address. */
function siteOf(host: string): string | undefined {
  const parts = host.split('.');
  if (parts.length < 2 || /^[\d.]+$/.test(host) || host.includes(':')) return undefined;
  const two = parts.slice(-2).join('.');
  return SHARED_BY_ALL.test(two) ? parts.slice(-3).join('.') : two;
}

/**
 * The real NZB URL for a link from a search result - only if it points at the indexer's own host or site
 * (so a crafted link can't make the server send the key, or fetch, anywhere else).
 */
export function revealLink(link: string, config: ServiceConfig): string | null {
  let url: URL;
  let base: URL;
  try {
    url = new URL(link);
    base = new URL(config.baseUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.hostname !== base.hostname && (!siteOf(base.hostname) || siteOf(url.hostname) !== siteOf(base.hostname))) return null;
  return link.split(KEY_PLACEHOLDER).join(encodeURIComponent(config.apiKey));
}

/** The indexer has dropped this one; its others are fine. */
export class NzbGone extends Error {}

export async function fetchNzb(url: string, home: boolean | undefined): Promise<string> {
  const res = await get(url, home);
  if (res.status === 404 || res.status === 410) throw new NzbGone('No longer on the indexer');
  if (!res.ok) throw new Error(`Indexer refused the NZB (${res.status})`);
  const text = await res.text();
  if (!/<nzb[\s>]/i.test(text)) throw new Error('The indexer didn’t return an NZB (API limit reached?)');
  return text;
}
