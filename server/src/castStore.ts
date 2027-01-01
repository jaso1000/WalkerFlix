// Casting: a Chromecast (or a TV with AirPlay) fetches the film from this server by itself, and it can't sign in. So the app asks
// for an address made for one film, with a long random part nobody could guess. It only opens that film, and
// stops working when casting ends, when the one who made it signs out, or after a day.
import crypto from 'crypto';
import { deviceOf, findSessionByHash } from './store';

export interface Cast {
  userId: string;
  profileId: string;
  path: string;
  /** What the limits and "Watching now" know it by: the device it was cast from, apart from what that plays itself. */
  device: string;
  /** Chosen in the app, so they're what it starts with. */
  audio?: number;
  sub?: number;
  /** For a screen that can't play 1080p (a Nest Hub): 720p. */
  small?: boolean;
  /** For AirPlay. Asked for ahead of time, so it isn't playing yet. */
  air?: boolean;
  /** For the player of the TV it was asked from, which can't sign in either: the file as it is. */
  direct?: boolean;
  session: string;
  until: number;
}
const LASTS_MS = 24 * 3600_000;
const casts = new Map<string, Cast>();

export const castDevice = (device: string) => `${device}:cast`;
export const deviceFrom = (c: Cast) => c.device.slice(0, -':cast'.length);

/** One at a time for each device: a new one ends the last. */
export function startCast(c: Omit<Cast, 'device' | 'session' | 'until'>, sessionId: string, now = Date.now()): string {
  const device = c.direct ? deviceOf(sessionId) : castDevice(deviceOf(sessionId));
  for (const [t, x] of casts) if (x.device === device || x.until < now) casts.delete(t);
  const token = crypto.randomBytes(32).toString('base64url');
  casts.set(token, { ...c, device, session: crypto.createHash('sha256').update(sessionId).digest('hex'), until: now + LASTS_MS });
  return token;
}
export function castFor(token: string, now = Date.now()): Cast | undefined {
  const c = casts.get(token);
  if (c && c.until > now && findSessionByHash(c.session)) return c;
  casts.delete(token);
  return undefined;
}
/** Google's screens with a touch panel (Nest Hubs) and other smart displays stop at 720p. They say what they are when they ask. */
export const isSmartDisplay = (agent = '', can = '') => /CrKey/.test(agent) && (/Fuchsia|SmartSpeaker/i.test(agent) || /"touch_input_supported"\s*:\s*true/.test(can));

/** Ended by the device that started it. */
export function endCast(token: string, device: string): Cast | undefined {
  const c = casts.get(token);
  if (!c || c.device !== (c.direct ? device : castDevice(device))) return undefined;
  casts.delete(token);
  return c;
}
