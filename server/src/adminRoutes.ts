// /api/admin - Settings > Admin: what's going on, and the devices that are signed in (devices.ts).
import { Router } from 'express';
import { requireAdmin } from './auth';
import { backupRouter } from './backupRoutes';
import { changeDevice, deviceList, signOutDevice, signOutOld } from './devices';
import { watchingList } from './history';
import { keepSummary } from './keepRoutes';
import { look, setAuto, update, updateState } from './selfUpdate';
import { getUsers } from './store';

export const adminRouter = Router();
adminRouter.use(requireAdmin, (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

adminRouter.use('/backups', backupRouter);

adminRouter.get('/', (req, res) => {
  const watching = watchingList(false).map(({ key, who, title, type, season, episode, device, state, percent, away }) => ({ key, who, title, type, season, episode, device, state, percent, away }));
  void look(6 * 3_600_000);
  res.json({ watching, kept: keepSummary(), accounts: getUsers().length, devices: deviceList(req.device!), server: updateState() });
});

/** The Windows server updating itself (selfUpdate.ts). */
adminRouter.post('/server/look', async (_req, res) => {
  await look(5000);
  res.json(updateState() ?? null);
});
adminRouter.put('/server/auto', (req, res) => {
  setAuto(req.body?.on === true);
  res.json(updateState() ?? null);
});
adminRouter.post('/server/update', async (_req, res) => {
  try {
    await update();
    res.json(updateState());
  } catch (e) {
    const { status = 500, message } = e as Error & { status?: number };
    res.status(status).json({ error: message });
  }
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
