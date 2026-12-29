// What the admin allows another account (Settings > Accounts): whether it uses the admin's services, the
// highest quality, how much bandwidth each stream may take and how many can play at once. All of it is
// applied here, on the server, so it holds whatever the app asks for.
import { Transform } from 'stream';
import { keptHeight } from './keepStore';
import { parseRelease } from './shared/releaseParse';
import { getProfiles, getServiceConfig, getUserById, getUsers } from './store';
import { Limits, ServiceConfig, ServiceName } from './types';

/** Uses the admin's InfiniDysk, indexers and TMDB. It never sees their addresses or keys. */
export const isShared = (userId: string) => {
  const u = getUserById(userId);
  return !!u && u.role !== 'admin' && u.shared === true;
};

export const limitsOf = (userId: string): Limits => {
  const u = getUserById(userId);
  return !u || u.role === 'admin' ? {} : (u.limits ?? {});
};
export const isLimited = (l: Limits) => !!(l.maxHeight || l.maxMbps || l.maxStreams);

/** The service this profile uses: its own, those of the profile it borrows from, or the admin's for an account that shares them. */
export function serviceFor(userId: string, profileId: string, service: ServiceName): ServiceConfig | undefined {
  if (!isShared(userId)) {
    const all = getProfiles(userId);
    const from = all.find((p) => p.id === profileId)?.servicesFrom;
    return getServiceConfig(userId, from && all.some((p) => p.id === from) ? from : profileId, service);
  }
  const admin = getUsers().find((u) => u.role === 'admin');
  if (!admin) return undefined;
  const ids = ['default', ...getProfiles(admin.id).map((p) => p.id)];
  for (const id of ids) {
    const c = getServiceConfig(admin.id, id, service);
    if (c?.baseUrl || c?.apiKey) return c;
  }
  return undefined;
}

const heightName = (h: number) => (h >= 2160 ? '4K' : `${h}p`);
/** "1080p and 20 Mbps" */
export const limitText = (l: Limits) => [l.maxHeight ? heightName(l.maxHeight) : '', l.maxMbps ? `${l.maxMbps} Mbps` : ''].filter(Boolean).join(' and ');

/** The tighter of the two, each way. */
export function tighter(a: Limits, b: Limits): Limits {
  const least = (x?: number, y?: number) => (x && y ? Math.min(x, y) : x || y || undefined);
  return { ...a, maxHeight: least(a.maxHeight, b.maxHeight), maxMbps: least(a.maxMbps, b.maxMbps) };
}

/** Too good for this account? `minutes` turns the size into a bit rate; a season pack's size says nothing. */
export function overLimit(l: Limits, r: { title: string; size: number }, minutes: number): boolean {
  const p = parseRelease(r.title);
  if (l.maxHeight && p.resolution > l.maxHeight) return true;
  return !!(l.maxMbps && !p.seasonPack && r.size && (r.size * 8) / (minutes * 60) / 1e6 > l.maxMbps);
}

/** A shared account opens only what Play fetched for it, or what's kept on the server, and nothing above its quality - unless it's `converted` to fit. */
export function mayOpen(userId: string, path: string, converted = false): boolean {
  if (isShared(userId) && !path.startsWith('/content/uncategorized/') && !path.startsWith('disk:')) return false;
  if (path.includes('/../') || path.endsWith('/..')) return false;
  if (converted) return true;
  const max = limitsOf(userId).maxHeight;
  if (max && path.startsWith('disk:')) return keptHeight(path) <= max;
  return !max || !path.split('/').some((part) => parseRelease(part).resolution > max);
}

// ---- How many at once -------------------------------------------------------------------------
// By signed-in device. A player opens and closes connections as it jumps about, so one counts for a
// little while after its last.
const LINGER_MS = 45_000;
const playing = new Map<string, Map<string, { open: number; last: number }>>();

/** Counts this device in, or returns null when the account already has all it's allowed. Call the result when it's done. */
export function startStream(userId: string, device: string): (() => void) | null {
  const mine = playing.get(userId) ?? new Map<string, { open: number; last: number }>();
  playing.set(userId, mine);
  const now = Date.now();
  for (const [k, v] of mine) if (!v.open && now - v.last > LINGER_MS) mine.delete(k);
  const max = limitsOf(userId).maxStreams;
  if (max && !mine.has(device) && mine.size >= max) return null;
  const me = mine.get(device) ?? { open: 0, last: now };
  mine.set(device, me);
  me.open++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    me.open--;
    me.last = Date.now();
  };
}
/** What this device was playing goes on somewhere else (casting), so it doesn't count twice. */
export const handOver = (userId: string, device: string) => void playing.get(userId)?.delete(device);
export const tooMany = (userId: string) => {
  const n = limitsOf(userId).maxStreams ?? 1;
  return `This account can play on ${n === 1 ? 'one device' : `${n} devices`} at a time.`;
};
/** Whether anyone's video is coming through this server right now. */
export const anyStreams = () => [...playing.values()].some((m) => [...m.values()].some((v) => v.open || Date.now() - v.last < LINGER_MS));

// ---- How fast ---------------------------------------------------------------------------------

/** Paces everything that shares it to `mbps` (0 = no limit), after a few seconds' head start. */
export class Pace {
  private next = 0;
  constructor(private mbps: () => number) {}
  async take(bytes: number) {
    const rate = (this.mbps() * 1e6) / 8;
    if (!rate) return;
    const now = Date.now();
    this.next = Math.max(this.next, now - 4000) + (bytes / rate) * 1000;
    if (this.next > now) await new Promise((r) => setTimeout(r, this.next - now));
  }
  through(): Transform {
    return new Transform({
      transform: (chunk: Buffer, _enc, done) => {
        void this.take(chunk.length).then(() => done(null, chunk));
      },
    });
  }
}
const paces = new Map<string, { pace: Pace; at: number }>();
/** One device's streams together stay within the account's bandwidth. Nothing for an account without a limit. */
export function paceFor(userId: string, device: string): Transform[] {
  if (!limitsOf(userId).maxMbps) return [];
  const now = Date.now();
  for (const [k, v] of paces) if (now - v.at > 6 * 3600_000) paces.delete(k);
  const key = `${userId}|${device}`;
  const p = paces.get(key) ?? { pace: new Pace(() => limitsOf(userId).maxMbps ?? 0), at: now };
  p.at = now;
  paces.set(key, p);
  return [p.pace.through()];
}
