// /api/notices/:profileId - Settings > Notifications, and what the Android app asks for (notices.ts).
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { validateIdParam } from './auth';
import { addBrowser, cleanSubscription, noticePrefs, noticesAfter, pushKey, pushTest, setNoticePrefs, stopPolling } from './notices';
import { getProfiles, getPushDevices, removePushDevice } from './store';

export const noticeRouter = Router();
noticeRouter.param('profileId', validateIdParam);
noticeRouter.use('/:profileId', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!getProfiles(req.userId!).some((p) => p.id === req.params.profileId)) return void res.status(404).json({ error: 'That profile isn’t there any more.' });
  next();
});

noticeRouter.get('/:profileId', (req, res) => {
  res.json({ prefs: noticePrefs(req.userId!, req.params.profileId), key: pushKey() });
});
noticeRouter.put('/:profileId', (req, res) => {
  setNoticePrefs(req.userId!, req.params.profileId, req.body?.prefs, req.body?.region);
  res.json({ prefs: noticePrefs(req.userId!, req.params.profileId) });
});

noticeRouter.get('/:profileId/new', (req, res) => {
  const after = Number(req.query.after);
  // The name is for a phone with more than one profile's: it asks with the app closed, so it may not know it.
  const name = getProfiles(req.userId!).find((p) => p.id === req.params.profileId)?.name;
  res.json({ ...noticesAfter(req.userId!, req.params.profileId, req.query.after !== undefined && Number.isSafeInteger(after) && after >= 0 ? after : undefined), name });
});
noticeRouter.post('/:profileId/stop', (req, res) => {
  stopPolling(req.userId!, req.params.profileId);
  res.json({ ok: true });
});

/** Is this browser signed up for this profile? The endpoint is its secret, so it's sent in the body. */
noticeRouter.post('/:profileId/browser', (req, res) => {
  const endpoint = req.body?.endpoint;
  res.json({ on: getPushDevices(req.userId!).some((d) => d.profileId === req.params.profileId && d.device === req.device && d.subscription.endpoint === endpoint) });
});
noticeRouter.put('/:profileId/browser', (req, res) => {
  const s = cleanSubscription(req.body?.subscription);
  if (!s) return void res.status(400).json({ error: 'This browser’s notifications can’t be used.' });
  addBrowser(req.userId!, req.params.profileId, req.device!, s);
  res.json({ on: true });
});
noticeRouter.post('/:profileId/browser/off', (req, res) => {
  if (typeof req.body?.endpoint === 'string') removePushDevice(req.userId!, req.body.endpoint, req.params.profileId);
  res.json({ on: false });
});
const testLimit = rateLimit({ windowMs: 60_000, limit: 6, standardHeaders: true, legacyHeaders: false, message: { error: 'Wait a minute, then try again.' } });
noticeRouter.post('/:profileId/test', testLimit, async (req, res) => {
  const sent = typeof req.body?.endpoint === 'string' ? await pushTest(req.userId!, req.params.profileId, req.body.endpoint) : 0;
  if (sent) res.json({ ok: true });
  else res.status(502).json({ error: 'It couldn’t be sent. Turn notifications off and on again, then try once more.' });
});
