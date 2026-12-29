// Skip intro / skip recap / end credits (/api/segments). Times come from two free, community-run
// databases, asked by the server (no keys, nothing about the user sent - just the title's ids):
//   1. TheIntroDB  (api.theintrodb.org/v4/media) - TVDB/TMDB/IMDb ids, intro/recap/credits in ms
//   2. IntroDB     (api.introdb.app/segments)    - IMDb id, intro/recap/outro
// The first with an answer wins. Results (including "nothing known") are cached for a day so a
// binge doesn't ask again for every episode. Release cuts can differ by a few seconds; the player
// only offers a Skip button, it never jumps by itself.
import { Router } from 'express';

export const segmentsRouter = Router();

export interface Segment {
  start: number; // seconds
  end: number | null; // null = to the end
}
export interface Segments {
  intro?: Segment;
  recap?: Segment;
  credits?: Segment;
  source?: string;
}

const cache = new Map<string, { at: number; value: Segments }>();
const DAY = 24 * 3600_000;
/** One of them couldn't be reached: ask again sooner. */
const AGAIN = 10 * 60_000;
const int = (v: unknown) => (typeof v === 'string' && /^\d{1,9}$/.test(v) ? Number(v) : undefined);

type MsRange = { start_ms?: number | null; end_ms?: number | null };
const fromMs = (r?: MsRange | null): Segment | undefined =>
  r && (r.start_ms != null || r.end_ms != null) ? { start: (r.start_ms ?? 0) / 1000, end: r.end_ms == null ? null : r.end_ms / 1000 } : undefined;

/** Null when they don't have it. Throws when they couldn't say. */
async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { 'User-Agent': 'WalkerFlix', Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
  if (res.status >= 400 && res.status < 500 && res.status !== 429) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function theIntroDb(q: URLSearchParams): Promise<Segments | undefined> {
  const j = (await getJson(`https://api.theintrodb.org/v4/media?${q}`)) as { intro?: MsRange[]; recap?: MsRange[]; credits?: MsRange[] } | null;
  const s: Segments = { intro: fromMs(j?.intro?.[0]), recap: fromMs(j?.recap?.[0]), credits: fromMs(j?.credits?.[0]) };
  return s.intro || s.recap || s.credits ? { ...s, source: 'TheIntroDB' } : undefined;
}

async function introDb(imdb: string, season?: number, episode?: number): Promise<Segments | undefined> {
  const q = new URLSearchParams({ imdb_id: imdb });
  if (season !== undefined && episode !== undefined) {
    q.set('season', String(season));
    q.set('episode', String(episode));
  } else q.set('is_movie', 'true');
  const j = (await getJson(`https://api.introdb.app/segments?${q}`)) as { intro?: MsRange | null; recap?: MsRange | null; outro?: MsRange | null } | null;
  const s: Segments = { intro: fromMs(j?.intro), recap: fromMs(j?.recap), credits: fromMs(j?.outro) };
  return s.intro || s.recap || s.credits ? { ...s, source: 'IntroDB' } : undefined;
}

segmentsRouter.get('/', async (req, res) => {
  const tmdb = int(req.query.tmdb);
  const tvdb = int(req.query.tvdb);
  const imdb = typeof req.query.imdb === 'string' && /^tt\d{6,9}$/.test(req.query.imdb) ? req.query.imdb : undefined;
  const season = int(req.query.season);
  const episode = int(req.query.episode);
  const durationMs = int(req.query.durationMs);
  if (!tmdb && !tvdb && !imdb) {
    res.status(400).json({ error: 'tmdb, tvdb or imdb is required' });
    return;
  }
  const tv = season !== undefined && episode !== undefined;
  const key = [tmdb, tvdb, imdb, season, episode].join('|');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < DAY) {
    res.json(hit.value);
    return;
  }
  const q = new URLSearchParams();
  // TMDB ids aren't unique across movies and shows, so movies go by IMDb id when there is one.
  if (tvdb && tv) q.set('tvdb_id', String(tvdb));
  else if (imdb && !tv) q.set('imdb_id', imdb);
  else if (tmdb) q.set('tmdb_id', String(tmdb));
  else if (imdb) q.set('imdb_id', imdb);
  if (tv) {
    q.set('season', String(season));
    q.set('episode', String(episode));
  }
  if (durationMs) q.set('duration_ms', String(durationMs));
  let unsure = false;
  const ask = (p: Promise<Segments | undefined>) => p.catch(() => void (unsure = true));
  const value: Segments = (await ask(theIntroDb(q))) || (imdb && (await ask(introDb(imdb, season, episode)))) || {};
  if (cache.size > 5000) cache.clear();
  cache.set(key, { at: Date.now() - (unsure && !value.source ? DAY - AGAIN : 0), value });
  res.json(value);
});
