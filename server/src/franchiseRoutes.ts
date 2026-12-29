// /api/franchises - the watch orders, ready to draw (franchises.ts).
import { Router } from 'express';
import { validateIdParam } from './auth';
import { franchisesFor } from './franchises';
import { serviceFor } from './limits';

export const franchiseRouter = Router();
franchiseRouter.param('profileId', validateIdParam);

franchiseRouter.get('/:profileId', async (req, res) => {
  const key = serviceFor(req.userId!, req.params.profileId, 'tmdb')?.apiKey;
  if (!key) {
    res.status(400).json({ error: 'Franchises need TMDB. Add its key in Settings first.' });
    return;
  }
  const region = /^[A-Z]{2}$/.test(String(req.query.region)) ? String(req.query.region) : 'US';
  // The day where you are: the server's own clock may be on another one.
  const asked = String(req.query.today);
  const today = /^\d{4}-\d{2}-\d{2}$/.test(asked) && !isNaN(Date.parse(asked)) ? asked : new Date().toISOString().slice(0, 10);
  try {
    res.set('Cache-Control', 'no-store');
    res.json(await franchisesFor(key, region, today));
  } catch (e) {
    console.error('franchises:', e);
    res.status(500).json({ error: 'Couldn’t load the franchises.' });
  }
});
