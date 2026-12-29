import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import path from 'path';
import { requireAuth, seedAdminFromEnvIfAbsent } from './auth';
import { adminRouter } from './adminRoutes';
import { authRouter } from './authRoutes';
import { configRouter } from './configRoutes';
import { noteOwn, requirePlay } from './devices';
import { playRouter } from './playRoutes';
import { castRouter, streamRouter } from './streamRoutes';
import { segmentsRouter } from './segmentsRoutes';
import { watchRouter } from './watchRoutes';
import { flushHistory, isHomeAddress } from './history';
import { keepRouter } from './keepRoutes';
import { startKeeper } from './services/keeper';
import { statsRouter } from './statsRoutes';
import { franchiseRouter } from './franchiseRoutes';
import { listRouter } from './listRoutes';
import { noticeRouter } from './noticeRoutes';
import { startNotices } from './notices';
import { flushWatchState } from './watchStore';
import { proxyRouter } from './proxyRoutes';
import { initStore } from './store';

const PORT = Number(process.env.PORT ?? 3000);
// Expo's web export output - copied to ./public by the Docker build (see
// Dockerfile). Falls back to a sibling `../public` for local dev against a
// manually-run `expo export -p web`.
const PUBLIC_DIR = process.env.WALKERLAB_PUBLIC_DIR ?? path.join(__dirname, '..', 'public');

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
  initStore();
  await seedAdminFromEnvIfAbsent();

  const app = express();
  // Needed for `req.secure`/`X-Forwarded-Proto` to reflect the real client
  // scheme when this process sits behind a reverse proxy/tunnel that
  // terminates TLS in front of it (see auth.ts's isSecureRequest), and so
  // express-rate-limit below keys off the real client IP (X-Forwarded-For)
  // instead of the tunnel/proxy's own address.
  app.set('trust proxy', trustProxySetting());

  // CSP left off deliberately: the Expo web export and its poster/backdrop
  // images (TMDB, OMDb, Tautulli's pms_image_proxy) span enough external
  // origins that a correct policy needs a real audit first, and a wrong one
  // silently breaks images/fonts rather than failing loudly. COEP also left
  // off - TMDB's image CDN doesn't send a Cross-Origin-Resource-Policy
  // header, and `require-corp` (helmet's default) would block those images
  // from ever loading. Everything else helmet sets (HSTS, X-Frame-Options,
  // X-Content-Type-Options, hides X-Powered-By, etc.) applies as normal.
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));

  app.use(cookieParser());
  // Imports and batched watch-state changes can be bigger than express's 100 kB default.
  app.use(express.json({ limit: '2mb' }));

  app.use('/api/auth', authRouter);
  // Must be registered before the broad `app.use('/api', requireAuth, ...)`
  // mount below - Express applies that middleware to every /api/* path by
  // prefix match regardless of whether configRouter itself has a matching
  // route, so a later, more specific /api/webhooks mount would never be
  // reached and this deliberately-unauthenticated route (see
  // notificationRoutes.ts's header comment - Sonarr/Radarr/Lidarr/Overseerr
  // can't do cookie or bearer auth, the path-embedded secret is the auth)
  // would get rejected by requireAuth before its own handler ever ran.
  // Also ahead of the broad `/api` mount, for the same reason: the image
  // proxy additionally accepts the native app's image token (see
  // requireImageAuth), which requireAuth would reject first.
  // And casting: a Chromecast can't sign in, so its address is the key (see castStore.ts).
  app.use('/api/cast', castRouter);
  app.put('/api/device/own', requireAuth, noteOwn);
  app.use('/api', requireAuth, configRouter);
  app.use('/api/proxy', requireAuth, proxyRouter);
  app.use('/api/play', requireAuth, requirePlay, playRouter);
  app.use('/api/stream', requireAuth, requirePlay, streamRouter);
  app.use('/api/watch', requireAuth, watchRouter);
  app.use('/api/keep', requireAuth, keepRouter);
  app.use('/api/admin', requireAuth, adminRouter);
  app.use('/api/stats', requireAuth, statsRouter);
  app.use('/api/lists', requireAuth, listRouter);
  app.use('/api/notices', requireAuth, noticeRouter);
  app.use('/api/segments', requireAuth, segmentsRouter);
  app.use('/api/franchises', requireAuth, franchiseRouter);
  // For browsers that won't say whether they're on mobile data (src/lib/mobileData.ts).
  app.get('/api/where', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ home: isHomeAddress(req.ip) });
  });

  // Watching offline is a few plain files with fixed names that have to match each other. Cloudflare
  // tells browsers to keep .js files for hours, which paired a new page with an old script.
  app.use(['/offline.html', '/offline-lib.js', '/dl-worker.js', '/sw.js', '/notification-sw.js'], (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.static(PUBLIC_DIR));

  // SPA client-side routing fallback: any non-/api path that isn't a real
  // static file falls through to index.html so a hard refresh on a deep
  // route (e.g. /settings/sonarr) doesn't 404.
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  startKeeper();
  startNotices();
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

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
