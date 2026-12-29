// Keep on server (/api/keep): what's kept, how it's going, and - for the admin - what to keep.
import { NextFunction, Request, Response, Router } from 'express';
import { itemsOf, kept, KeptItem, KeptTitle } from './keepStore';
import { failedOf, failedReleases } from './failedReleases';
import { parseReleaseBody } from './playRoutes';
import { chooseFor, drive, dropTitle, keepTitle, pickDue, progress, releasesFor, retryTitle } from './services/keeper';
import { releaseTags } from './shared/releaseParse';

export const keepRouter = Router();
const admin = (req: Request, res: Response, next: NextFunction) => (req.userRole === 'admin' ? next() : void res.status(403).json({ error: 'Only the admin can choose what’s kept on the server.' }));
const KEY = /^(movie|tv):\d{1,9}$/;

const live = (i: KeptItem) => (progress.key === i.key ? { step: progress.step, percent: progress.size ? Math.min(100, Math.round((progress.done / progress.size) * 100)) : 0, bps: Math.round(progress.bps) } : undefined);
/** One that's being swapped for another release counts as on its way. */
const stateOf = (t: KeptTitle, i: KeptItem) => (i.state === 'ready' && i.mine && pickDue(t, i) ? 'waiting' : i.state);
const itemView = (t: KeptTitle, i: KeptItem) => ({ key: i.key, season: i.season, episode: i.episode, name: i.name, airs: i.airs, state: stateOf(t, i), reason: i.state === 'soon' ? undefined : i.reason, stopped: i.pickFail ? true : undefined, size: i.size, mine: i.mine === true, release: i.release, now: live(i) });
function titleView(t: KeptTitle, isAdmin: boolean) {
  const items = itemsOf(t.key).sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0));
  return {
    key: t.key, type: t.type, tmdbId: t.tmdbId, title: t.title, year: t.year, poster: t.poster, quality: t.quality, seasons: t.seasons, all: t.all === true, from: t.from, episodes: t.episodes ?? [],
    ready: items.filter((i) => stateOf(t, i) === 'ready').length, waiting: items.filter((i) => stateOf(t, i) === 'waiting').length, soon: items.filter((i) => i.state === 'soon').length,
    size: items.reduce((n, i) => n + (i.state === 'ready' ? (i.size ?? 0) : 0), 0),
    items: items.map((i) => itemView(t, i)).map((i) => (isAdmin ? i : { ...i, reason: undefined, release: undefined })),
  };
}

/** For the admin's page: the drive, and how many titles are on it, being saved, or need someone to look. */
export function keepSummary() {
  const { ready, free, size } = drive();
  const items = Object.values(kept().titles).map((t) => titleView(t, true).items);
  return {
    ready, free, size, titles: items.length,
    saving: items.reduce((n, l) => n + l.filter((i) => i.state === 'waiting' && !i.stopped).length, 0),
    stuck: items.reduce((n, l) => n + l.filter((i) => i.stopped).length, 0),
  };
}

/** Everything, for the settings page. */
keepRouter.get('/', admin, (_req, res) => {
  const d = drive();
  res.json({ ...d, titles: Object.values(kept().titles).map((t) => titleView(t, true)).sort((a, b) => a.title.localeCompare(b.title)) });
});
/** One title, for its page. Anyone may see what's here. */
keepRouter.get('/:key', (req, res) => {
  if (!KEY.test(req.params.key)) return void res.status(400).json({ error: 'Bad title.' });
  const t = kept().titles[req.params.key];
  const isAdmin = req.userRole === 'admin';
  const ready = isAdmin ? drive().ready[req.params.key.startsWith('tv') ? 'tv' : 'movie'] : undefined;
  res.json({ canChange: isAdmin, driveReady: ready, title: t ? titleView(t, isAdmin) : null });
});
keepRouter.put('/:key', admin, (req, res) => {
  const [type, id] = req.params.key.split(':');
  const b = (req.body ?? {}) as Record<string, unknown>;
  if (!KEY.test(req.params.key) || typeof b.title !== 'string' || !b.title.trim()) return void res.status(400).json({ error: 'Bad title.' });
  if (!drive().ready[type as 'movie' | 'tv']) return void res.status(409).json({ error: 'The server can’t write to your media folder yet. See "Keeping things on the server" in the README.' });
  const seasons = Array.isArray(b.seasons) ? [...new Set(b.seasons.filter((s): s is number => Number.isInteger(s) && s >= 0 && s < 1000))].sort((a, z) => a - z) : [];
  const all = b.all === true;
  const from = typeof b.from === 'string' && /^\d{4}-\d\d-\d\d$/.test(b.from) ? b.from : undefined;
  if (type === 'tv' && !seasons.length && !all && !from && !kept().titles[req.params.key]?.episodes?.length) return void res.status(400).json({ error: 'Pick what to keep.' });
  keepTitle({
    key: req.params.key, type: type as KeptTitle['type'], tmdbId: Number(id), title: b.title.trim().slice(0, 300), year: Number.isInteger(b.year) ? (b.year as number) : undefined,
    poster: typeof b.poster === 'string' ? b.poster.slice(0, 200) : undefined, by: req.userId!, quality: b.quality === 720 || b.quality === 2160 ? b.quality : 1080, seasons, all, from, addedAt: Date.now(),
  });
  res.json(titleView(kept().titles[req.params.key], true));
});
/** Which season and episode: none for a film, a season for a show, or one of its episodes. */
function which(req: Request): { type: 'movie' | 'tv'; id: number; season?: number; episode?: number } | null {
  const { season, episode } = (req.body ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 10_000;
  const [type, id] = req.params.key.split(':');
  if (!KEY.test(req.params.key)) return null;
  if (type === 'movie') return { type, id: Number(id) };
  if (!num(season) || (episode !== undefined && !num(episode))) return null;
  return { type: 'tv', id: Number(id), season: season as number, episode: episode as number | undefined };
}
// Choosing a release to keep: what there is, then the one picked (or none: WalkerFlix picks).
keepRouter.post('/:key/releases', admin, async (req, res) => {
  const w = which(req);
  if (!w) return void res.status(400).json({ error: 'Bad title.' });
  try {
    const { ranked, errors } = await releasesFor(req.userId!, w.type, w.id, w.season, w.episode);
    const failed = failedReleases(req.userId!);
    const episode = w.episode !== undefined ? { season: w.season!, episode: w.episode } : undefined;
    res.json({ errors, releases: ranked.map((r) => ({ failed: failedOf(failed, r.release, episode), release: r.release, problems: r.problems, notes: r.notes, mbps: r.mbps, tags: releaseTags(r.parsed) })) });
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : 'Search failed.' });
  }
});
keepRouter.post('/:key/choose', admin, (req, res) => {
  const w = which(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const release = b.release ? parseReleaseBody(b.release) : null;
  if (!w || typeof b.title !== 'string' || !b.title.trim() || (b.release && !release)) return void res.status(400).json({ error: 'Bad release.' });
  if (!drive().ready[w.type]) return void res.status(409).json({ error: 'The server can’t write to your media folder yet. See "Keeping things on the server" in the README.' });
  const { key } = req.params;
  chooseFor(
    { key, type: w.type, tmdbId: w.id, title: b.title.trim().slice(0, 300), year: Number.isInteger(b.year) ? (b.year as number) : undefined, poster: typeof b.poster === 'string' ? b.poster.slice(0, 200) : undefined, by: req.userId!, quality: 1080, seasons: [], addedAt: Date.now() },
    release, w.season, w.episode
  );
  res.json(titleView(kept().titles[key], true));
});
keepRouter.post('/:key/retry', admin, (req, res) => {
  retryTitle(req.params.key);
  res.json({ ok: true });
});
keepRouter.delete('/:key', admin, (req, res) => {
  const season = typeof req.query.season === 'string' && /^\d{1,3}$/.test(req.query.season) ? Number(req.query.season) : undefined;
  const episode = season !== undefined && typeof req.query.episode === 'string' && /^\d{1,4}$/.test(req.query.episode) ? Number(req.query.episode) : undefined;
  if (dropTitle(req.params.key, req.query.files === '1', season, episode)) return void res.status(500).json({ error: 'Some of the files couldn’t be deleted.' });
  res.json({ ok: true });
});
