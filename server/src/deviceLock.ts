// A device locked to one profile (a child's iPad): signed in as the account, but its session only gets that
// profile, and nothing that could lead out of it. Checked here, on the server, so clearing the browser or
// typing an address doesn't help: at worst it's signed out, and signing in takes the password.
// Set and undone in authRoutes.ts (/lock, /unlock).

import { noSlash } from './types';
/** Anything not listed is refused, so a new route is closed to locked devices until it's added here. */
export function lockedMay(method: string, url: string, lock: string): boolean {
  const [, , area, who, what, ...more] = noSlash(url.split('?')[0]).split('/');
  const get = method === 'GET' || method === 'HEAD';
  const own = who === lock;
  switch (area) {
    case 'auth':
      return who === 'unlock' && what === undefined;
    case 'profiles':
      return get && (who === undefined || (who === 'active' && what === undefined));
    case 'config':
      return get && own && what !== undefined && !more.length;
    case 'section-names':
    case 'service-enabled':
    case 'startup-screen':
    case 'tab-order':
      return get && own;
    case 'player-prefs':
    case 'wheels':
    case 'stream':
    case 'franchises':
    case 'notices':
      return own;
    case 'watch':
      return own && (what === undefined || what === 'ops' || what === 'now');
    case 'play':
      return own && (what === 'releases' || what === 'start' || what === 'failed');
    case 'proxy':
      return own && (what === 'tmdb' || what === 'omdb') && !more.length;
    case 'ratings':
      return get && own;
    case 'stats':
    case 'lists':
      return get && who === 'access';
    case 'keep':
      return get && who !== undefined;
    case 'segments':
      return get;
    case 'device':
      return method === 'PUT' && who === 'own' && what === undefined;
    case 'where':
      return get && who === undefined;
    default:
      return false;
  }
}
