import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  authState,
  changeOwnPassword,
  clearSession,
  createUserAccount,
  isLocked,
  issueSession,
  lockDevice,
  newSession,
  proveHere,
  requireAdmin,
  requireAuth,
  resetPassword,
  verifyCredentials,
} from './auth';
import { collectLink, findLink, startLink } from './deviceLink';
import { deleteUserData, getProfiles, getUserById, getUserByUsername, getUsers, hasAnyUsers, imageTokenForSession, updateUser } from './store';
import { cleanLimits, cleanUnit, UserRecord } from './types';

export const authRouter = Router();

// The server can be open to the internet, so guessing passwords is limited. Keyed by IP (`trust proxy`
// in index.ts makes `req.ip` reflect the real client through the tunnel,
// not the tunnel's own address).
const authAttemptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.' },
});

authRouter.get('/session', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(authState(req, res));
});

// See proveHere: how an app tells its own server from something else at the same home address.
authRouter.get('/here', (req, res) => {
  const { id, n } = req.query;
  const proof = typeof id === 'string' && /^[a-f0-9]{64}$/.test(id) && typeof n === 'string' && /^[a-f0-9]{16,64}$/.test(n) ? proveHere(id, n, req.get('host') ?? '') : undefined;
  res.set('Cache-Control', 'no-store');
  if (!proof) res.status(404).json({ error: 'Not found.' });
  else res.json({ proof });
});

// Only succeeds while no users exist yet at all - checked here and again as
// it's made (createUserAccount), so a second browser tab racing the wizard
// can't create two first-admins or silently overwrite one. The account created here is always the instance's one admin -
// everyone else comes from the admin-only POST /users below.
authRouter.post('/setup', authAttemptLimiter, async (req, res) => {
  if (hasAnyUsers()) {
    res.status(409).json({ error: 'An admin account already exists.' });
    return;
  }
  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Username is required and password must be at least 8 characters.' });
    return;
  }
  const user = await createUserAccount(username.trim(), password, 'admin');
  if (!user) {
    res.status(409).json({ error: 'An admin account already exists.' });
    return;
  }
  issueSession(req, res, user.id);
  res.json({ username: user.username });
});

authRouter.post('/login', authAttemptLimiter, async (req, res) => {
  if (!hasAnyUsers()) {
    res.status(409).json({ error: 'No admin account exists yet.' });
    return;
  }
  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }
  const user = await verifyCredentials(username, password);
  if (!user) {
    res.status(401).json({ error: 'Incorrect username or password.' });
    return;
  }
  // Not for browsers, which have the cookie set above. The apps keep the session id themselves and
  // send it as a Bearer header; the image token is only for the older ones, which won't sign in without it.
  const sessionId = issueSession(req, res, user.id, cleanUnit(req.body.device));
  res.json({ username: user.username, sessionId, imageToken: imageTokenForSession(sessionId) });
});

// A child's device: only this profile, until someone gives the account's password (deviceLock.ts).
authRouter.post('/lock', requireAuth, (req, res) => {
  const profile = getProfiles(req.userId!).find((p) => p.id === req.body?.profileId);
  if (!profile) return void res.status(400).json({ error: 'That profile isn’t there any more.' });
  lockDevice(req, res, profile.id);
  res.json({ ok: true });
});
// Counted per device, so a child guessing doesn't stop anyone else at home signing in.
const guessLimiter = () => rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.device!, message: { error: 'Too many attempts. Try again in 15 minutes.' } });
const unlockLimiter = guessLimiter();
authRouter.post('/unlock', requireAuth, unlockLimiter, async (req, res) => {
  const user = getUserById(req.userId!)!;
  const { password } = req.body ?? {};
  if (typeof password !== 'string' || !(await verifyCredentials(user.username, password))) return void res.status(403).json({ error: 'That password isn’t right.' });
  lockDevice(req, res, undefined);
  res.json({ ok: true });
});

authRouter.post('/logout', (req, res) => {
  if (isLocked(req)) return void res.status(403).json({ error: 'This device is locked to one profile.' });
  clearSession(req, res);
  res.json({ ok: true });
});

// Signing in a TV with a phone (deviceLink.ts). Asking for codes and trying them are both limited;
// the TV's own polling only works with the long secret it was given, so it isn't.
const linkLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Please try again later.' } });
const codeOf = (v: unknown) => (typeof v === 'string' && v.length <= 20 ? v : '');

authRouter.post('/device/start', linkLimiter, (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 40) : '';
  const link = hasAnyUsers() ? startLink(name || 'your TV') : undefined;
  if (!link) res.status(503).json({ error: 'Can’t make a code right now.' });
  else res.json(link);
});
authRouter.post('/device/collect', (req, res) => {
  const r = typeof req.body?.secret === 'string' ? collectLink(req.body.secret) : undefined;
  if (r === 'waiting') {
    res.json({ state: 'waiting' });
    return;
  }
  const user = r && getUserById(r.userId);
  if (!user) {
    res.status(410).json({ error: 'That code has run out.' });
    return;
  }
  // A TV running the web app has a cookie, like any browser.
  if (req.body.cookie === true) {
    issueSession(req, res, user.id, cleanUnit(req.body.device));
    return void res.json({ state: 'ready', username: user.username });
  }
  res.json({ state: 'ready', username: user.username, sessionId: newSession(user.id, cleanUnit(req.body.device)) });
});
authRouter.get('/device/waiting', requireAuth, linkLimiter, (req, res) => {
  const w = findLink(codeOf(req.query.code));
  if (!w) res.status(404).json({ error: 'That code has run out or isn’t right.' });
  else res.json({ name: w.name });
});
authRouter.post('/device/approve', requireAuth, linkLimiter, (req, res) => {
  const w = findLink(codeOf(req.body?.code));
  if (!w) {
    res.status(404).json({ error: 'That code has run out or isn’t right.' });
    return;
  }
  w.userId = req.userId;
  res.json({ ok: true });
});

// Requires an active session (unlike setup/login above, which by nature
// can't) - this is a sensitive account mutation, so it's gated the same way
// every other authenticated route is, on top of also needing the correct
// current password. Always changes the *calling* user's own password -
// the admin sets someone else's through PATCH /users/:id below.
authRouter.post('/change-password', requireAuth, guessLimiter(), async (req, res) => {
  const { currentPassword, newPassword } = req.body ?? {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 8) {
    res.status(400).json({ error: 'Current password and a new password of at least 8 characters are required.' });
    return;
  }
  const result = await changeOwnPassword(req, req.userId!, currentPassword, newPassword);
  if (result === 'wrong-password') {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  if (result === 'no-user') {
    res.status(409).json({ error: 'That account no longer exists.' });
    return;
  }
  res.json({ ok: true });
});

// --- Admin-only user management ---------------------------------------------
// Creating, changing and removing the other accounts, each with its own
// profiles. Never returns passwordHash.

const userView = (u: UserRecord) => ({ id: u.id, username: u.username, role: u.role, createdAt: u.createdAt, shared: u.shared === true, home: u.home === true, limits: u.limits ?? {} });

authRouter.get('/users', requireAuth, requireAdmin, (_req, res) => {
  res.json(getUsers().map(userView));
});

authRouter.post('/users', requireAuth, requireAdmin, async (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || !username.trim() || typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Username is required and password must be at least 8 characters.' });
    return;
  }
  const trimmed = username.trim();
  if (getUserByUsername(trimmed)) {
    res.status(409).json({ error: 'That username is already taken.' });
    return;
  }
  // Always 'user' - the only admin is whoever completed first-run setup;
  // this endpoint has no way to grant that role to anyone else.
  const user = await createUserAccount(trimmed, password, 'user', { shared: req.body.shared === true, home: req.body.home === true, limits: cleanLimits(req.body.limits) });
  if (!user) {
    res.status(409).json({ error: 'That username is already taken.' });
    return;
  }
  res.json(userView(user));
});

// Changes what an account is allowed, or gives it a new password. Only what's sent changes.
authRouter.patch('/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const target = getUserById(req.params.id);
  if (!target) return void res.status(404).json({ error: 'Account not found.' });
  if (target.role === 'admin') return void res.status(400).json({ error: 'The admin account has no limits. Change its password under Change Password.' });
  const { password, shared, home, limits } = (req.body ?? {}) as Record<string, unknown>;
  if (password !== undefined && (typeof password !== 'string' || password.length < 8)) return void res.status(400).json({ error: 'The password must be at least 8 characters.' });
  if (typeof shared === 'boolean') updateUser(target.id, { shared });
  if (typeof home === 'boolean') updateUser(target.id, { home });
  if (limits !== undefined) updateUser(target.id, { limits: cleanLimits(limits) });
  if (typeof password === 'string') await resetPassword(target.id, password);
  res.json(userView(getUserById(target.id)!));
});

authRouter.delete('/users/:id', requireAuth, requireAdmin, (req, res) => {
  const target = getUserById(req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  if (target.role === 'admin') {
    res.status(400).json({ error: "The admin account can't be deleted." });
    return;
  }
  deleteUserData(req.params.id);
  res.json({ ok: true });
});
