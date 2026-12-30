// Where the web app's pages may load things from, as a Content-Security-Policy. It only reports for now: a
// browser still loads whatever it doesn't allow, and tells us, which goes in the log once. The web tests
// (tests/web/lib.js) hold the pages to it for real.
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response } from 'express';

const POSTERS = 'https://image.tmdb.org';
/** Google's casting script (src/lib/cast.ts). It loads the rest of itself from there the way the page was
 *  loaded, so no https:// here: a home address may be plain http. An https page still only takes https. */
const CASTING = 'www.gstatic.com';

/** offline.html has its script in the page, which is allowed by what it says. */
function pageScripts(publicDir: string): string[] {
  let html: string;
  try {
    // Browsers read a page with Windows line endings as if it had the others.
    html = fs.readFileSync(path.join(publicDir, 'offline.html'), 'utf8').replace(/\r\n/g, '\n');
  } catch {
    return [];
  }
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
}

export function contentPolicy(publicDir: string): string {
  const rules: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", CASTING, ...pageScripts(publicDir)],
    // react-native-web writes its styles into the page as it goes.
    'style-src': ["'self'", "'unsafe-inline'"],
    // data: and blob: are profile photos, and posters kept with a download.
    'img-src': ["'self'", 'data:', 'blob:', POSTERS],
    'font-src': ["'self'", 'data:'],
    // blob: is a film being fed to the player.
    'media-src': ["'self'", 'blob:'],
    'connect-src': ["'self'", 'data:', 'blob:', POSTERS],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'self'"],
    'report-uri': ['/api/csp'],
  };
  return Object.entries(rules)
    .map(([rule, from]) => `${rule} ${from.join(' ')}`)
    .join('; ');
}

/** Just the site, or the word a browser uses for a script in the page ("inline"). Never a whole address. */
function whereFrom(uri: unknown): string {
  if (typeof uri !== 'string' || !uri) return 'something';
  try {
    const u = new URL(uri);
    return u.host ? `${u.protocol}//${u.host}` : u.protocol;
  } catch {
    return /^[a-z-]{1,20}$/.test(uri) ? uri : 'something';
  }
}

const told = new Set<string>();
/** POST /api/csp: a browser saying what the policy would have stopped. */
export function noteBlocked(req: Request, res: Response) {
  res.status(204).end();
  const r = (req.body as { 'csp-report'?: Record<string, unknown> } | undefined)?.['csp-report'];
  if (!r || typeof r !== 'object') return;
  const rule = String(r['effective-directive'] ?? r['violated-directive'] ?? '').split(' ')[0];
  const what = whereFrom(r['blocked-uri']);
  // Browser extensions put their own things in every page.
  if (!/^[a-z-]{1,30}$/.test(rule) || /extension/.test(what + whereFrom(r['source-file']))) return;
  const line = `${rule} ${what}`;
  if (told.has(line) || told.size >= 50) return;
  told.add(line);
  console.log(`[csp] not in the page policy: ${line}`);
}
