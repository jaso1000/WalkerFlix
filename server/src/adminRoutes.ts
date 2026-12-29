// /api/admin - Settings > Admin: what's going on, and the devices that are signed in (devices.ts).
import { Router } from 'express';
import { requireAdmin } from './auth';
import { changeDevice, deviceList, signOutDevice, signOutOld } from './devices';
import { watchingList } from './history';
import { keepSummary } from './keepRoutes';
import { getUsers } from './store';

export const adminRouter = Router();
adminRouter.use(requireAdmin, (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

adminRouter.get('/', (req, res) => {
  const watching = watchingList(false).map(({ key, who, title, type, season, episode, device, state, percent, away }) => ({ key, who, title, type, season, episode, device, state, percent, away }));
  res.json({ watching, kept: keepSummary(), accounts: getUsers().length, devices: deviceList(req.device!) });
});

adminRouter.patch('/devices/:id', (req, res) => {
  const wrong = changeDevice(req.params.id, req.device!, (req.body ?? {}) as Record<string, unknown>);
  if (wrong) return void res.status(wrong.status).json({ error: wrong.error });
  res.json(deviceList(req.device!));
});

adminRouter.delete('/devices/old', (req, res) => {
  signOutOld(req.device!);
  res.json(deviceList(req.device!));
});

adminRouter.delete('/devices/:id', (req, res) => {
  if (req.params.id === req.device) return void res.status(400).json({ error: 'That’s the device you’re using. Log out from Settings instead.' });
  if (!signOutDevice(req.params.id)) return void res.status(404).json({ error: 'That device has already been signed out.' });
  res.json(deviceList(req.device!));
});
