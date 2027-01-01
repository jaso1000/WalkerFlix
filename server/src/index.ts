import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import path from 'path';
import { requireAuth, seedAdminFromEnvIfAbsent } from './auth';
import { adminRouter } from './adminRoutes';
import { backupBeforeUpgrade, startBackups } from './backup';
import { authRouter } from './authRoutes';
import { configRouter } from './configRoutes';
import { noteOwn, requirePlay } from './devices';
import { playRouter } from './playRoutes';
import { castRouter, streamRouter } from './streamRoutes';
import { ratingsRouter } from './ratingsRoutes';
import { segmentsRouter } from './segmentsRoutes';
import { watchRouter } from './watchRoutes';
import { flushHistory, isHomeAddress } from './history';
import { keepRouter } from './keepRoutes';
import { startKeeper } from './services/keeper';
import { startUpdates } from './selfUpdate';
import { statsRouter } from './statsRoutes';
import { franchiseRouter } from './franchiseRoutes';
import { listRouter } from './listRoutes';
import { noticeRouter } from './noticeRoutes';
import { startNotices } from './notices';
import { flushWatchState } from './watchStore';
import { proxyRouter } from './proxyRoutes';
import { contentPolicy, noteBlocked } from './csp';
import { initStore } from './store';

const PORT = Number(process.env.PORT ?? 3000);
// Expo's web export output - copied to ./public by the Docker build (see
// Dockerfile). Falls back to a sibling `../public` for local dev against a
// manually-run `expo export -p web`.
const PUBLIC_DIR = process.env.WALKERLAB_PUBLIC_DIR ?? path.join(__dirname, '..', 'public');

/** Expo's own files: /_expo/static/js/web/entry-<hash>.js, /assets/.../Ionicons.<hash>.ttf */
const HASHED = /^\/(_expo\/static\/.*-[0-9a-f]{32}\.\w+|assets\/.*\.[0-9a-f]{32}\.\w+)$/;

// How many/which proxies in front of this process to believe about the real
// client IP (X-Forwarded-For) and scheme (X-Forwarded-Proto). Default `1`
// fits the documented setup (one tunnel/reverse proxy in front). With NO
// proxy in front - e.g. the port exposed straight to a LAN - `1` lets any
// client invent its own X-Forwarded-For and dodge the per-IP login rate
// limit, so such installs should set WALKERLAB_TRUST_PROXY=false (or
// `loopback` when the only proxy runs on the same machine; the Windows
// installer does this). Accepts false/true, a hop count, or anything
// Express's `trust proxy` takes (comma-separated IPs/subnets, `loopback`,
// `uniquelocal`, ...).
function trustProxySetting(): boolean | number | string {
  const raw = process.env.WALKERLAB_TRUST_PROXY?.trim();
  if (!raw) return 1;
  const lower = raw.toLowerCase();
  if (lower === 'false' || lower === 'no' || lower === 'off') return false;
  if (lower === 'true' || lower === 'yes' || lower === 'on') return true;
  if (/^\d+$/.test(raw)) return Number(raw) === 0 ? false : Number(raw);
  return raw;
}

async function main() {
  backupBeforeUpgrade();
  initStore();
  await seedAdminFromEnvIfAbsent();

  const app = express();
  // Needed for `req.secure`/`X-Forwarded-Proto` to reflect the real client
  // scheme when this process sits behind a reverse proxy/tunnel that
  // terminates TLS in front of it (see auth.ts's isSecureRequest), and so
  // express-rate-limit below keys off the real client IP (X-Forwarded-For)
  // instead of the tunnel/proxy's own address.
  app.set('trust proxy', trustProxySetting());

  // The pages' own policy is below, with them (csp.ts). COEP is off: TMDB's images don't send the header it
  // asks for, so none of them would load. Everything else helmet sets applies as normal.
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));

  app.use(cookieParser());
  // Imports and batched watch-state changes can be bigger than express's 100 kB default.
  app.use(express.json({ limit: '2mb' }));

  app.use('/api/auth', authRouter);
  // Before the sign-in check: a Chromecast can't sign in, so its address is the key (castStore.ts).
  app.use('/api/cast', castRouter);
  // Everything below needs a sign-in. Checked once here, so each request is only looked up once.
  app.use('/api', requireAuth);
  app.put('/api/device/own', noteOwn);
  app.post('/api/csp', express.json({ type: 'application/csp-report', limit: '16kb' }), noteBlocked);
  app.use('/api', configRouter);
  app.use('/api/proxy', proxyRouter);
  app.use('/api/play', requirePlay, playRouter);
  app.use('/api/stream', requirePlay, streamRouter);
  app.use('/api/watch', watchRouter);
  app.use('/api/keep', keepRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/stats', statsRouter);
  app.use('/api/lists', listRouter);
  app.use('/api/notices', noticeRouter);
  app.use('/api/segments', segmentsRouter);
  app.use('/api/ratings', ratingsRouter);
  app.use('/api/franchises', franchiseRouter);
  // For browsers that won't say whether they're on mobile data (src/lib/mobileData.ts).
  app.get('/api/where', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ home: isHomeAddress(req.ip) });
  });

  const policy = contentPolicy(PUBLIC_DIR);
  app.use((_req, res, next) => {
    res.set('Content-Security-Policy-Report-Only', policy);
    next();
  });

  // Watching offline is a few plain files with fixed names that have to match each other. Cloudflare
  // tells browsers to keep .js files for hours, which paired a new page with an old script.
  app.use(['/offline.html', '/offline-lib.js', '/dl-worker.js', '/sw.js', '/notification-sw.js'], (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  // The same for the TV version's first script, and the page that asks for it: a TV app is open for weeks.
  app.use('/tv.js', (_req, res, next) => {
    res.set('Cache-Control', 'no-cache');
    next();
  });
  // How the Samsung and LG apps check there's a WalkerFlix at an address, from their own page (tv/shared/launcher.js).
  app.use('/icon-192.png', (_req, res, next) => {
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  });
  // These have a hash of what's in them in their names, so a browser can keep them for good.
  const forGood = express.static(PUBLIC_DIR, { immutable: true, maxAge: '1y', index: false, redirect: false });
  app.use((req, res, next) => (HASHED.test(req.path) ? forGood(req, res, next) : next()));
  app.use(express.static(PUBLIC_DIR));
  // One that's gone (asked for by a page from before an update): not found, rather than the page below in its place.
  app.use('/_expo/', (_req, res) => void res.status(404).end());

  // SPA client-side routing fallback: any non-/api path that isn't a real
  // static file falls through to index.html so a hard refresh on a deep
  // route (e.g. /settings/sonarr) doesn't 404.
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  // Anything a route didn't catch: said in the log, and without the details to whoever asked.
  app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error('[server]', err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong on the server.' : 'That request couldn’t be read.' });
  });

  startKeeper();
  startNotices();
  startUpdates();
  startBackups();
  app.listen(PORT, () => {
    console.log(`WalkerFlix server listening on port ${PORT}`);
  });
}

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    flushWatchState();
    flushHistory();
    process.exit(0);
  });
}

// One request going wrong (a full disk, say) mustn't stop everyone else's film.
process.on('unhandledRejection', (e) => console.error('[server] unhandled', e));

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
