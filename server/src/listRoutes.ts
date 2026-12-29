// /api/lists - adding a title to another profile's My List, on the same account only. The admin's own
// profile can, and any profile the admin turned it on for. Adding only: nobody takes things off another person's list.
// And /api/lists/hidden: titles hidden from the account's kids profiles.
import { Request, Router } from 'express';
import { requireAdmin, validateIdParam } from './auth';
import { getListAdders, getProfiles, getUsers, setListAdder } from './store';
import { DEFAULT_PROFILE_ID } from './types';
import { allowList, allowTitle, applyOps, cleanListItem, getWatchState, setHidden } from './watchStore';

const keyOf = (userId: string, profileId: string) => `${userId}|${profileId}`;

/** Every profile on the server, named with its account when there's more than one. */
function everyone() {
  const users = getUsers();
  return users.flatMap((u) =>
    getProfiles(u.id).map((p) => ({
      userId: u.id,
      profileId: p.id,
      key: keyOf(u.id, p.id),
      name: users.length > 1 ? `${p.name} (${u.username})` : p.name,
      kids: p.kids,
      owner: u.role === 'admin' && p.id === DEFAULT_PROFILE_ID,
    }))
  );
}

/** The profiles on this sign-in that may add to other people's lists. */
function addersOn(req: Request): string[] {
  if (req.lock) return [];
  const on = new Set(getListAdders());
  return getProfiles(req.userId!)
    .filter((p) => (req.userRole === 'admin' && p.id === DEFAULT_PROFILE_ID) || on.has(keyOf(req.userId!, p.id)))
    .map((p) => p.id);
}

function choices() {
  const on = new Set(getListAdders());
  return everyone().filter((p) => !p.owner).map((p) => ({ key: p.key, name: p.name, on: on.has(p.key) }));
}

export const listRouter = Router();
listRouter.param('profileId', validateIdParam);

listRouter.get('/access', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ profiles: addersOn(req) });
});

listRouter.get('/adders', requireAdmin, (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(choices());
});

listRouter.put('/adders', requireAdmin, (req, res) => {
  const { key, on } = req.body ?? {};
  if (typeof on !== 'boolean' || !choices().some((c) => c.key === key)) {
    res.status(400).json({ error: 'No such profile.' });
    return;
  }
  setListAdder(key, on);
  res.json(choices());
});

/** The account's kids profiles, and what's hidden from each. The app offers it on grown-up profiles; a locked device is refused (deviceLock.ts). */
const kidsHidden = (userId: string) =>
  getProfiles(userId)
    .filter((p) => p.kids)
    .map((p) => ({ id: p.id, name: p.name, kids: p.kids, titles: getWatchState(userId, p.id).hidden ?? [] }));

listRouter.get('/hidden', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(kidsHidden(req.userId!));
});

listRouter.put('/hidden', (req, res) => {
  const { profileId, item, hidden } = req.body ?? {};
  const clean = cleanListItem({ ...item, addedAt: Date.now() });
  if (!clean || typeof hidden !== 'boolean' || !kidsHidden(req.userId!).some((p) => p.id === profileId)) {
    res.status(400).json({ error: clean ? 'That kids profile isn’t there any more.' : 'That title can’t be hidden.' });
    return;
  }
  setHidden(req.userId!, profileId, clean, hidden);
  res.json(kidsHidden(req.userId!));
});

/** Everything on a kids profile's list now is fine for it, whatever the rating. Offered like hiding is. */
listRouter.post('/allow', (req, res) => {
  const { profileId } = req.body ?? {};
  if (!kidsHidden(req.userId!).some((p) => p.id === profileId)) {
    res.status(400).json({ error: 'That kids profile isn’t there any more.' });
    return;
  }
  res.json({ count: allowList(req.userId!, profileId) });
});

/** The account's other profiles: another account's are none of its business, not even the admin's. */
const reach = (userId: string, from: string) => getProfiles(userId).filter((p) => p.id !== from).map((p) => ({ userId, profileId: p.id, key: keyOf(userId, p.id), name: p.name, kids: p.kids }));

/** Those profiles, and whether each already has this title. */
function others(userId: string, from: string, type: string, tmdbId: number) {
  return reach(userId, from)
    .map((p) => ({ key: p.key, name: p.name, kids: p.kids, has: getWatchState(p.userId, p.profileId).list.some((i) => i.type === type && i.tmdbId === tmdbId) }));
}

listRouter.use('/:profileId/others', (req, res, next) => {
  if (!addersOn(req).includes(req.params.profileId)) {
    res.status(403).json({ error: 'The admin hasn’t turned this on for your profile.' });
    return;
  }
  next();
});

listRouter.get('/:profileId/others', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(others(req.userId!, req.params.profileId, String(req.query.type), Number(req.query.id)));
});

listRouter.post('/:profileId/others', (req, res) => {
  const { key, item, over } = req.body ?? {};
  const clean = cleanListItem({ ...item, addedAt: Date.now() });
  const to = reach(req.userId!, req.params.profileId).find((p) => p.key === key);
  if (!clean || !to) {
    res.status(400).json({ error: to ? 'That title can’t be added.' : 'That profile isn’t there any more.' });
    return;
  }
  applyOps(to.userId, to.profileId, [{ op: 'list-add', item: clean }]);
  setHidden(to.userId, to.profileId, clean, false); // it's meant to be seen
  if (to.kids && over === true) allowTitle(to.userId, to.profileId, clean); // rated above them, and they were told
  res.json(others(req.userId!, req.params.profileId, clean.type, clean.tmdbId));
});
