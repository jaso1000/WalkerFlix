// /api/admin/backups - Settings > Admin > Backups (backup.ts). Inside adminRouter, so only ever for the admin.
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { backupState, download, makeBackup, MAX_FILE, remove, restore, setAuto, setSecond, upload } from './backup';

export const backupRouter = Router();

const run = (f: (req: Request, res: Response) => unknown) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    await f(req, res);
  } catch (e) {
    const { status, message } = e as Error & { status?: number };
    if (!status) return next(e);
    res.status(status).json({ error: message });
  }
};
const show = async (res: Response) => void res.json(await backupState());
/** Working a password out is slow on purpose, so not endlessly. */
const few = rateLimit({ windowMs: 60_000, limit: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many tries. Wait a minute.' } });

backupRouter.get('/', run((_req, res) => show(res)));
backupRouter.post('/', few, run(async (_req, res) => {
  await makeBackup('manual').copied;
  await show(res);
}));
backupRouter.put('/auto', run((req, res) => {
  setAuto(req.body?.on === true);
  return show(res);
}));
backupRouter.put('/second', few, run(async (req, res) => {
  await setSecond(req.body?.password ?? null);
  await show(res);
}));
backupRouter.post('/upload', few, express.raw({ type: 'application/octet-stream', limit: MAX_FILE }), run(async (req, res) => {
  const id = upload(req.body);
  res.json({ id, ...(await backupState()) });
}));
backupRouter.post('/:id/download', few, run(async (req, res) => {
  const file = await download(req.params.id, req.body?.password);
  res.set({ 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${req.params.id}"` }).send(file);
}));
backupRouter.post('/:id/restore', few, run(async (req, res) => {
  await restore(req.params.id, req.body?.password);
  res.json({ ok: true });
}));
backupRouter.delete('/:id', run(async (req, res) => {
  await remove(req.params.id);
  await show(res);
}));
