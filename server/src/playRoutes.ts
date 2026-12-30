// WalkerFlix's play routes for server mode (/api/play/:profileId/...). Indexer API keys never reach
// the browser: the server searches, hands back results with the key taken out of every link, and
// does the playing itself (services/playFlow.ts), putting the key back only for a link on that
// indexer's own host. Everything is scoped to the signed-in user (req.userId from requireAuth).
import { Request, Router } from 'express';
import { validateIdParam } from './auth';
import { mayReachHome } from './services/homeGuard';
import { mergeServiceConfig } from './services/mergeServiceConfig';
import { hideKey, NzbRelease, parseTarget, testIndexer } from './services/newznab';
import { failedOf, failedReleases, markFailed } from './failedReleases';
import { restKept } from './keepStore';
import { parseCaps } from './shared/deviceCaps';
import { releaseTags } from './shared/releaseParse';
import { cancelJob, jobView, searchRanked, startPlay } from './services/playFlow';
import { isShared, serviceFor } from './limits';
import { rulesOf } from './store';
import { cleanPlayerPrefs, isIndexerService } from './types';

export const playRouter = Router();
playRouter.param('profileId', validateIdParam);

const errMsg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

// ---- Play (services/playFlow.ts) ---------------------------------------------------------------
// Body: { target, caps, runtimeMinutes?, maxMbps?, release?, fallback?, needAudio?, retry?, converts?, fit? } - caps is the device's DeviceCaps.
const rankOpts = (b: Record<string, unknown>) => ({
  runtimeMinutes: typeof b.runtimeMinutes === 'number' && b.runtimeMinutes > 0 ? b.runtimeMinutes : undefined,
  maxMbps: typeof b.maxMbps === 'number' && b.maxMbps > 0 ? b.maxMbps : null,
  converts: b.converts === true,
});

/** What the device can do, less what the admin says it can't. */
const capsOf = (req: Request, b: Record<string, unknown>) => {
  const caps = parseCaps(b.caps);
  return rulesOf(req.device).noDts ? { ...caps, audio: { ...caps.audio, dts: false } } : caps;
};

const fromDisk = (v: unknown) => (v as { service?: unknown } | null)?.service === 'disk';
export function parseReleaseBody(v: unknown): NzbRelease | null {
  const r = (v ?? {}) as Record<string, unknown>;
  if (!isIndexerService(r.service) || typeof r.link !== 'string' || typeof r.title !== 'string') return null;
  return { service: r.service, indexerName: String(r.indexerName ?? r.service).slice(0, 80), title: r.title.slice(0, 400), size: Number(r.size) || 0, link: r.link, guid: String(r.guid ?? '') };
}

// Choose release: every result, ranked for this device, with why each might not play.
playRouter.post('/:profileId/releases', async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const target = parseTarget(b.target);
  if (!target) return void res.status(400).json({ error: 'A movie or episode to search for is required.' });
  try {
    const caps = capsOf(req, b);
    const { ranked, errors } = await searchRanked(req.userId!, req.device, req.params.profileId, target, caps, rankOpts(b));
    const failed = failedReleases(req.userId!);
    const episode = target.type === 'tv' && target.episode !== undefined ? { season: target.season, episode: target.episode } : undefined;
    res.json({ errors, releases: ranked.map((r) => ({ failed: failedOf(failed, r.release, episode), release: r.release, problems: r.problems, notes: r.notes, mbps: r.mbps, tags: releaseTags(r.parsed) })) });
  } catch (e) {
    res.status(502).json({ error: errMsg(e, 'Search failed.') });
  }
});

playRouter.post('/:profileId/start', (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const target = parseTarget(b.target);
  if (!target) return void res.status(400).json({ error: 'A movie or episode to search for is required.' });
  // Last time it was the copy kept here: that's found again, or else a release is.
  const release = b.release && !fromDisk(b.release) ? parseReleaseBody(b.release) : undefined;
  if (release === null) return void res.status(400).json({ error: 'Bad release.' });
  const id = startPlay(req.userId!, req.device!, req.params.profileId, { target, caps: capsOf(req, b), opts: rankOpts(b), release, fallback: b.fallback === true, needAudio: cleanPlayerPrefs({ needAudio: b.needAudio }).needAudio, retry: b.retry === true, fit: b.fit === true });
  res.json({ id });
});

// Releases that didn't work, by title and size: for the web's Choose release, which searches itself.
playRouter.get('/:profileId/failed', (req, res) => {
  res.json(failedReleases(req.userId!));
});
// A player gave up on one part-way.
playRouter.post('/:profileId/failed', (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  if (fromDisk(b.release)) {
    restKept(String((b.release as { guid?: unknown }).guid ?? ''));
    return void res.json({ ok: true });
  }
  const release = parseReleaseBody(b.release);
  if (!release) return void res.status(400).json({ error: 'Bad release.' });
  markFailed(req.userId!, release, { reason: typeof b.reason === 'string' && b.reason ? b.reason.slice(0, 160) : 'Stopped while playing', playing: true });
  res.json({ ok: true });
});

const JOB_ID = /^[0-9a-f-]{36}$/;
playRouter.get('/:profileId/start/:jobId', (req, res) => {
  const v = JOB_ID.test(req.params.jobId) ? jobView(req.userId!, req.params.jobId) : null;
  if (!v) return void res.status(404).json({ error: 'No such play request.' });
  res.json(v);
});
playRouter.delete('/:profileId/start/:jobId', (req, res) => {
  if (JOB_ID.test(req.params.jobId)) cancelJob(req.userId!, req.params.jobId);
  res.json({ ok: true });
});

// Settings' Test button: the typed (maybe unsaved) values over the stored ones, as the generic
// proxy's configOverride does - a blank key means "the saved key".
playRouter.post('/:profileId/test-indexer', async (req, res) => {
  const { profileId } = req.params;
  if (isShared(req.userId!)) return void res.status(403).json({ error: 'The services on this account are looked after by the admin.' });
  const { service, baseUrl, apiKey } = (req.body ?? {}) as { service?: unknown; baseUrl?: unknown; apiKey?: unknown };
  if (!isIndexerService(service)) {
    res.status(400).json({ error: 'Unknown indexer.' });
    return;
  }
  const config = mergeServiceConfig(serviceFor(req.userId!, profileId, service), {
    baseUrl: typeof baseUrl === 'string' ? baseUrl : undefined,
    apiKey: typeof apiKey === 'string' ? apiKey : undefined,
  });
  if (!config?.baseUrl || !config.apiKey) {
    res.status(400).json({ error: 'Enter the indexer’s URL and API key.' });
    return;
  }
  try {
    await testIndexer({ ...config, home: mayReachHome(req.userId!) });
    res.json({ ok: true });
  } catch (e) {
    res.status(502).json({ error: hideKey(errMsg(e, 'Test failed.'), config.apiKey) });
  }
});
