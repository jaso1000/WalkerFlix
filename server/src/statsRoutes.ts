// /api/stats - who watched what, across every account (history.ts). For the admin, and anyone the
// admin lets see it. A sign-in is what's checked here: profiles on one account share theirs, so
// which of them show Stats is only up to the apps.
import { NextFunction, Request, Response, Router } from 'express';
import { requireAdmin } from './auth';
import { stats, watchingList } from './history';
import { looking } from './nowPlaying';
import { getProfiles, getStatsViewers, getUsers, setStatsViewer } from './store';
import { DEFAULT_PROFILE_ID } from './types';

/** The profiles on this account that show Stats. Never a kids one. */
function viewersOn(req: Request): string[] {
  if (req.lock) return [];
  const on = new Set(getStatsViewers());
  return getProfiles(req.userId!)
    .filter((p) => !p.kids && ((req.userRole === 'admin' && p.id === DEFAULT_PROFILE_ID) || on.has(`${req.userId}|${p.id}`)))
    .map((p) => p.id);
}

function requireViewer(req: Request, res: Response, next: NextFunction) {
  if (req.userRole !== 'admin' && !viewersOn(req).length) {
    res.status(403).json({ error: 'The admin hasn’t given you access to Stats.' });
    return;
  }
  next();
}

/** Everyone the admin can choose from: every account's profiles, but kids ones and the admin's own. */
function choices() {
  const users = getUsers();
  const on = new Set(getStatsViewers());
  return users.flatMap((u) =>
    getProfiles(u.id)
      .filter((p) => !p.kids && !(u.role === 'admin' && p.id === DEFAULT_PROFILE_ID))
      .map((p) => ({ key: `${u.id}|${p.id}`, name: users.length > 1 ? `${p.name} (${u.username})` : p.name, on: on.has(`${u.id}|${p.id}`) }))
  );
}

export const statsRouter = Router();

statsRouter.get('/access', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ profiles: viewersOn(req) });
});

statsRouter.get('/viewers', requireAdmin, (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(choices());
});

statsRouter.put('/viewers', requireAdmin, (req, res) => {
  const { key, on } = req.body ?? {};
  if (typeof on !== 'boolean' || !choices().some((c) => c.key === key)) {
    res.status(400).json({ error: 'No such profile.' });
    return;
  }
  setStatsViewer(key, on);
  res.json(choices());
});

// Only who's watching now. Asked every few seconds while someone has a card open, which has the players report as often.
statsRouter.get('/now', requireViewer, (req, res) => {
  looking();
  res.set('Cache-Control', 'no-store');
  res.json({ now: watchingList(req.userRole === 'admin') });
});

statsRouter.get('/', requireViewer, (req, res) => {
  const int = (v: unknown, min: number, max: number, or: number) => {
    const n = typeof v === 'string' && /^-?\d{1,15}$/.test(v) ? Number(v) : or;
    return Math.min(max, Math.max(min, n));
  };
  const { days, who, search, day, tz, before, limit } = req.query;
  res.set('Cache-Control', 'no-store');
  res.json(
    stats({
      days: int(days, 0, 3650, 30),
      who: typeof who === 'string' && who ? who.slice(0, 200) : undefined,
      search: typeof search === 'string' ? search.slice(0, 100) : undefined,
      day: day ? int(day, 0, 100_000, 0) : undefined,
      tz: int(tz, -840, 840, 0),
      before: int(before, 0, Number.MAX_SAFE_INTEGER, 0) || undefined,
      limit: int(limit, 1, 100, 25),
    }, Date.now(), req.userRole === 'admin')
  );
});
