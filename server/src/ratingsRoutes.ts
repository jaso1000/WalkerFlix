// A title's scores (/api/ratings/:profileId/:type/:tmdbId): from MDBList if there's a key for it, which has them
// all, and from OMDb for what's missing. Asked for here so the keys stay here, and kept for a day: MDBList's free
// key is good for 1,000 questions a day.
import { createHash } from 'crypto';
import { Router } from 'express';
import { validateIdParam } from './auth';
import { serviceFor } from './limits';
import { omdbProxyRequest } from './services/queryKeyProxy';
import { mdblist, MdblistBusy } from './services/mdblist';
import { getServiceEnabledOverrides } from './store';

export const ratingsRouter = Router();
ratingsRouter.param('profileId', validateIdParam);

export interface Scores {
  /** Out of 10. */
  imdb?: number;
  /** Rotten Tomatoes: critics and audience, out of 100. */
  tomatoes?: number;
  popcorn?: number;
  metacritic?: number;
  /** Some of them came from MDBList, which asks to be named. */
  mdblist?: boolean;
}
type Score = Exclude<keyof Scores, 'mdblist'>;

const DAY = 24 * 3600_000;
const MOST = 3000;
const kept = new Map<string, { at: number; scores: Scores }>(); // oldest first
const asking = new Map<string, Promise<Scores>>();

const within = (v: unknown, max: number) => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
};
/** Only the ones that are there. */
const some = (s: Scores): Scores => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined));

const SOURCES: Record<string, Score> = { imdb: 'imdb', tomatoes: 'tomatoes', popcorn: 'popcorn', tomatoesaudience: 'popcorn', audience: 'popcorn', metacritic: 'metacritic' };
/** MDBList's list of them: `value` is the source's own, `score` the same out of 100. */
export function fromMdblist(reply: unknown): Scores {
  const list = (reply as { ratings?: unknown } | null)?.ratings;
  const out: Scores = {};
  for (const r of Array.isArray(list) ? (list as { source?: unknown; value?: unknown; score?: unknown }[]) : []) {
    const what = typeof r?.source === 'string' ? SOURCES[r.source.toLowerCase()] : undefined;
    if (!what || out[what] !== undefined) continue;
    const score = within(r.score, 100);
    const v = what === 'imdb' ? (within(r.value, 10) ?? (score && score / 10)) : (within(r.value, 100) ?? score);
    if (v !== undefined) out[what] = what === 'imdb' ? Math.round(v * 10) / 10 : Math.round(v);
  }
  return out;
}
export function fromOmdb(reply: unknown): Scores {
  const r = reply as { Response?: string; imdbRating?: string; Ratings?: { Source?: string; Value?: string }[] } | null;
  if (!r || r.Response === 'False') return {};
  const of = (source: string) => (Array.isArray(r.Ratings) ? r.Ratings.find((x) => x?.Source === source)?.Value : undefined);
  return some({ imdb: within(r.imdbRating, 10), tomatoes: within(of('Rotten Tomatoes')?.replace('%', ''), 100), metacritic: within(of('Metacritic')?.split('/')[0], 100) });
}

ratingsRouter.get('/:profileId/:type/:tmdbId', async (req, res) => {
  const { profileId, type, tmdbId } = req.params;
  const imdb = typeof req.query.imdb === 'string' && /^tt\d{5,10}$/.test(req.query.imdb) ? req.query.imdb : undefined;
  if ((type !== 'movie' && type !== 'tv') || !/^\d{1,9}$/.test(tmdbId)) return void res.status(400).json({ error: 'No such title.' });
  const on = getServiceEnabledOverrides(req.userId!, profileId);
  const keyOf = (s: 'mdblist' | 'omdb') => (on[s] === false ? undefined : serviceFor(req.userId!, profileId, s));
  const [full, basic] = [keyOf('mdblist'), keyOf('omdb')];
  const id = createHash('sha256').update(`${full?.apiKey}|${basic?.apiKey}|${type}|${tmdbId}|${imdb}`).digest('base64');
  const had = kept.get(id);
  if (had && Date.now() - had.at < DAY) return void res.json(had.scores);
  let p = asking.get(id);
  if (!p) {
    p = (async () => {
      let missed = false;
      const ask = async (f: () => Promise<Scores>): Promise<Scores> => {
        try {
          return await f();
        } catch (e) {
          missed = true;
          if (!(e instanceof MdblistBusy)) console.error('[ratings]', e instanceof Error ? e.message : e);
          return {};
        }
      };
      const a = full ? await ask(async () => fromMdblist(await mdblist(full.apiKey, `/tmdb/${type === 'tv' ? 'show' : 'movie'}/${tmdbId}`))) : {};
      // Not asked when there's nothing left for it to add.
      const b = basic && imdb && (!a.imdb || !a.tomatoes || !a.metacritic) ? await ask(async () => fromOmdb(await omdbProxyRequest(basic, { method: 'GET', path: '', params: { i: imdb } }))) : {};
      const scores: Scores = { ...b, ...a, ...(Object.keys(a).length ? { mdblist: true } : {}) };
      if (!missed) {
        kept.delete(id);
        kept.set(id, { at: Date.now(), scores });
        if (kept.size > MOST) kept.delete(kept.keys().next().value!);
      }
      return scores;
    })().finally(() => asking.delete(id));
    asking.set(id, p);
  }
  res.json(await p);
});
