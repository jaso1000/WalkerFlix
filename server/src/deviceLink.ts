// Signing in a TV with a phone (/api/auth/device): the TV shows a QR code, the phone opens it, signs in
// if it isn't already, and approves; the TV, asking every couple of seconds, is given its session.
//
// Two secrets: the short code in the QR (all it does is let a signed-in person approve this TV) and the
// long one only the TV holds, needed to collect the session. Seeing the screen isn't enough to sign in.
// Kept in memory: a restart just means a new code.
import { randomInt } from 'crypto';
import { randomToken } from './crypto';

const TTL_MS = 10 * 60_000;
const MAX_WAITING = 100;
// No 0/O, 1/I/L: it can be read off a TV and typed.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

interface Waiting {
  code: string;
  name: string;
  expires: number;
  userId?: string;
}
const bySecret = new Map<string, Waiting>();

function tidy() {
  for (const [k, w] of bySecret) if (w.expires <= Date.now()) bySecret.delete(k);
}
const plain = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

export function startLink(name: string): { code: string; secret: string; expiresIn: number } | undefined {
  tidy();
  if (bySecret.size >= MAX_WAITING) return undefined;
  const code = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  const secret = randomToken();
  bySecret.set(secret, { code, name, expires: Date.now() + TTL_MS });
  return { code: `${code.slice(0, 4)}-${code.slice(4)}`, secret, expiresIn: TTL_MS / 1000 };
}

/** The device waiting with this code. */
export function findLink(code: string): Waiting | undefined {
  tidy();
  const c = plain(code);
  return [...bySecret.values()].find((w) => w.code === c && !w.userId);
}

/** Collected once: the user who approved it, 'waiting', or nothing (expired, unknown, already used). */
export function collectLink(secret: string): { userId: string } | 'waiting' | undefined {
  tidy();
  const w = bySecret.get(secret);
  if (!w) return undefined;
  if (!w.userId) return 'waiting';
  bySecret.delete(secret);
  return { userId: w.userId };
}
