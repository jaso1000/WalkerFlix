// /api/watch/:profileId - My List and watch progress shared by every device signed in as this user
// (see watchStore.ts), plus the one-off library import (services/libraryImport.ts).
import { castDevice } from './castStore';
import { Router } from 'express';
import { validateIdParam } from './auth';
import { mayReachHome } from './services/homeGuard';
import { runImport, ImportSources } from './services/libraryImport';
import { BLOCKED, nameOf } from './devices';
import { isHomeAddress, noteOps, noteReport } from './history';
import { getProfiles, rulesOf } from './store';
import { serviceFor } from './limits';
import { applyOps, mergeImport, moveTitles, TitleMove, WatchOp, watchStateFor } from './watchStore';

export const watchRouter = Router();
watchRouter.param('profileId', validateIdParam);

watchRouter.get('/:profileId', (req, res) => {
  const kids = getProfiles(req.userId!).find((p) => p.id === req.params.profileId)?.kids;
  res.json(watchStateFor(req.userId!, req.params.profileId, !!kids));
});

watchRouter.post('/:profileId/ops', (req, res) => {
  const ops = (req.body as { ops?: unknown })?.ops;
  if (!Array.isArray(ops)) {
    res.status(400).json({ error: 'ops is required.' });
    return;
  }
  // What a grown-up picked is all there is: such a profile doesn't add to its own list (listRoutes.ts does).
  const picked = getProfiles(req.userId!).find((p) => p.id === req.params.profileId)?.listOnly;
  applyOps(req.userId!, req.params.profileId, (picked ? ops.filter((o) => o?.op !== 'list-add') : ops) as WatchOp[]);
  try {
    noteOps(req.userId!, req.params.profileId, ops as WatchOp[], { device: nameOf(req), away: !isHomeAddress(req.ip) });
  } catch (e) {
    console.error('[history] could not note playback', e); // never in the way of saving where you're up to
  }
  res.json({ ok: true });
});

// What a player says about itself while it's open (its "stats for nerds"), for Watch Stats. The answer is when to say it again.
watchRouter.post('/:profileId/now', (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => v === undefined || v === null || Number.isInteger(v);
  if ((b.type !== 'movie' && b.type !== 'tv') || !Number.isInteger(b.tmdbId) || !num(b.season) || !num(b.episode)) return void res.status(400).json({ error: 'type and tmdbId are required.' });
  // The apps can be playing straight from InfiniDysk, which nothing here can stop: they stop when told.
  if (rulesOf(req.device).blocked && b.state !== 'closed') return void res.json({ stop: BLOCKED });
  const from = { device: nameOf(req), away: !isHomeAddress(req.ip) };
  res.json({ again: noteReport(req.userId!, req.params.profileId, b, from, b.cast === true ? castDevice(req.device!) : req.device!, req.ip ?? '') });
});

// Sorts titles from this profile into others (app/settings/sort.tsx).
watchRouter.post('/:profileId/move', (req, res) => {
  const known = new Set(getProfiles(req.userId!).map((p) => p.id));
  const raw = (req.body as { moves?: unknown })?.moves;
  if (!Array.isArray(raw) || raw.length > 20_000 || !known.has(req.params.profileId)) {
    res.status(400).json({ error: 'Nothing to move.' });
    return;
  }
  const moves: TitleMove[] = [];
  for (const m of raw as Record<string, unknown>[]) {
    const to = Array.isArray(m?.to) ? [...new Set(m.to as unknown[])] : [];
    const ok = (m?.type === 'movie' || m?.type === 'tv') && Number.isInteger(m.tmdbId) && to.length && to.every((id) => typeof id === 'string' && known.has(id));
    // All or nothing: a profile that's been deleted meanwhile mustn't swallow a title.
    if (!ok) {
      res.status(400).json({ error: 'One of those profiles or titles isn’t there any more. Reload the page and try again.' });
      return;
    }
    moves.push({ type: m.type as TitleMove['type'], tmdbId: m.tmdbId as number, to: to as string[] });
  }
  try {
    const r = moveTitles(req.userId!, req.params.profileId, moves);
    if ('wouldEmpty' in r) res.status(400).json({ error: 'That would leave this profile with nothing. Keep at least one title in it.' });
    else res.json(r);
  } catch (e) {
    console.error('[watch] move failed', e);
    res.status(500).json({ error: 'Couldn’t save a backup first, so nothing was moved.' });
  }
});

function source<K extends string>(raw: unknown, secretKey: K): ({ url: string } & Record<K, string>) | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const url = typeof r.url === 'string' ? r.url.trim() : '';
  const secret = typeof r[secretKey] === 'string' ? (r[secretKey] as string).trim() : '';
  if (!url || !secret) return undefined;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
  } catch {
    return undefined;
  }
  return { url, [secretKey]: secret } as { url: string } & Record<K, string>;
}

watchRouter.post('/:profileId/import', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const src: ImportSources = {
    radarr: source(body.radarr, 'apiKey'),
    sonarr: source(body.sonarr, 'apiKey'),
    plex: source(body.plex, 'token'),
  };
  if (!src.radarr && !src.sonarr && !src.plex) {
    res.status(400).json({ error: 'Fill in at least one of Radarr, Sonarr or Plex.' });
    return;
  }
  try {
    const result = await runImport(src, serviceFor(req.userId!, req.params.profileId, 'tmdb'), mayReachHome(req.userId!));
    const merged = mergeImport(req.userId!, req.params.profileId, result.list, result.progress);
    console.log(`[watch] import: +${merged.added} list, ${merged.updated} progress, ${result.warnings.length} warnings`);
    res.json({ ...result.counts, addedToList: merged.added, progressUpdated: merged.updated, warnings: result.warnings });
  } catch (e) {
    res.status(502).json({ error: e instanceof Error ? e.message : 'Import failed.' });
  }
});
