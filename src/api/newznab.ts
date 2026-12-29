// Newznab indexer search (NZBGeek, DrunkenSlug, NZBFinder...). Up to three
// indexers (services indexer1-3) are searched together for a title.
//
// On the phone/TV app talking to services directly, this calls the indexer
// itself. Through a WalkerFlix server (web, or an app in server mode) the
// server does the search instead, so the indexer API key never reaches the
// browser: it returns the same parsed releases with the key stripped from
// each NZB link, and does the grab itself (see server/src/playRoutes.ts).
import { usesServer } from '../lib/serverMode';
import { apiFetch } from '../lib/backendApi';
import { IndexerService, ServiceConfig } from './types';

export interface NzbRelease {
  /** Picked to suit mobile data: not carried on with once it's back on Wi-Fi (lib/playbackPrefs.ts). */
  small?: boolean;
  service: IndexerService;
  indexerName: string;
  title: string;
  size: number;
  /** NZB download link. Through a server it has no apikey - the server adds it back when grabbing. */
  link: string;
  guid: string;
  pubDate?: number;
  grabs?: number;
  /** Passworded archive - can't be streamed. */
  password?: boolean;
}

export type SearchTarget =
  | { type: 'movie'; imdbId?: string; title: string; year?: number }
  | { type: 'tv'; tvdbId?: number; imdbId?: string; title: string; season: number; episode?: number };

export function apiBase(baseUrl: string): string {
  const b = baseUrl.replace(/\/+$/, '');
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

// Newznab's RSS-style XML. Every indexer speaks it the same way (their JSON
// flavours differ), so parse it with plain regexes - no XML dependency.
export function parseNewznab(xml: string, service: IndexerService, indexerName: string): NzbRelease[] {
  const err = xml.match(/<error\s+code="(\d+)"\s+description="([^"]*)"/i);
  if (err) throw new Error(`${indexerName}: ${decode(err[2])} (${err[1]})`);
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
  const out: NzbRelease[] = [];
  for (const item of items) {
    const a = attrs(item);
    const enclosure = item.match(/<enclosure[^>]*url="([^"]+)"[^>]*?(?:length="(\d+)")?/i);
    const title = tag(item, 'title');
    const link = enclosure ? decode(enclosure[1]) : tag(item, 'link');
    if (!title || !link) continue;
    const size = Number(a.size ?? enclosure?.[2] ?? 0);
    const pub = tag(item, 'pubDate');
    out.push({
      service,
      indexerName,
      title,
      size,
      link,
      guid: tag(item, 'guid') ?? link,
      pubDate: pub ? Date.parse(pub) || undefined : undefined,
      grabs: a.grabs ? Number(a.grabs) : undefined,
      password: a.password === '1' || a.password === '2',
    });
  }
  return out;
}

// Search query parameters for a target - shared by the direct path here and
// the server's own copy (server/src/services/newznab.ts mirrors this).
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

async function directSearch(service: IndexerService, config: ServiceConfig, target: SearchTarget, name: string): Promise<NzbRelease[]> {
  const url = new URL(apiBase(config.baseUrl));
  Object.entries(searchParams(target)).forEach(([k, v]) => url.searchParams.set(k, v));
  url.searchParams.set('apikey', config.apiKey);
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`${name}: search failed (${res.status})`);
  return parseNewznab(await res.text(), service, name);
}

export async function searchIndexer(service: IndexerService, config: ServiceConfig, target: SearchTarget, name: string): Promise<NzbRelease[]> {
  return directSearch(service, config, target, name);
}

// Checks the URL and key with the indexer's capabilities call (Settings' Test button).
export async function testIndexer(service: IndexerService, config: ServiceConfig): Promise<void> {
  if (usesServer()) {
    if (!config.profileId) throw new Error('Missing profileId for a server test - this is a bug.');
    await apiFetch(`/api/play/${config.profileId}/test-indexer`, { method: 'POST', body: { service, baseUrl: config.baseUrl, apiKey: config.apiKey } });
    return;
  }
  const url = new URL(apiBase(config.baseUrl));
  url.searchParams.set('t', 'caps');
  url.searchParams.set('apikey', config.apiKey);
  const res = await fetch(url.toString());
  const text = await res.text();
  if (!res.ok) throw new Error(`Indexer returned ${res.status}`);
  const err = text.match(/<error\s+code="(\d+)"\s+description="([^"]*)"/i);
  if (err) throw new Error(decode(err[2]));
  if (!/<caps[\s>]/i.test(text)) throw new Error('That address didn’t answer like a Newznab indexer.');
  // Caps alone doesn't check the key on every indexer - a tiny search does.
  url.searchParams.set('t', 'search');
  url.searchParams.set('q', 'test');
  url.searchParams.set('limit', '1');
  const s = await (await fetch(url.toString())).text();
  const e2 = s.match(/<error\s+code="(\d+)"\s+description="([^"]*)"/i);
  if (e2) throw new Error(decode(e2[2]));
}
