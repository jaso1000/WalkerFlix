// The devices that are signed in, for Settings > Admin: what each says it is, when it was last here, and
// what the admin allows it. Limits are applied with the account's own (limits.ts); the rest is here.
import { NextFunction, Request, Response } from 'express';
import { deviceName, isHomeAddress, playingOn } from './history';
import { limitText } from './limits';
import { changeSession, deleteSession, deviceOf, getPlayerPrefs, getProfiles, getSession, getUserById, rulesOf, sessionOf, sessionsNow, setSessionLock } from './store';
import { cleanLimits, cleanUnit, DeviceOwn, DeviceRules, SessionRecord } from './types';

const SEEN_MS = 30_000;
const versionOf = (v: string | undefined) => (v && /^\d[\d.]{0,15}$/.test(v) ? v : undefined);
/** Which profile a request is for. Only from what a player and the lists use: settings and notifications ask about others too. */
const profileIn = (url: string) => /^\/api\/(?:watch|play)\/([^/?]+)/.exec(url)?.[1];

/** Every signed-in request comes by here. */
export function noteDevice(req: Request, sessionId: string, now = Date.now()) {
  const s = getSession(sessionId);
  if (!s) return;
  const name = deviceName(req.get('x-walkerflix-device'), req.get('user-agent'));
  const version = versionOf(req.get('x-walkerflix-version'));
  const was = s.about;
  const asked = profileIn(req.originalUrl);
  const profile = asked && asked !== was?.profile && getProfiles(s.userId).some((p) => p.id === asked) ? asked : was?.profile;
  const away = !isHomeAddress(req.ip);
  const same = !!was && was.name === name && was.version === version && was.away === away;
  if (same && was.profile === profile && now - was.seen < SEEN_MS) return;
  changeSession(sessionId, { about: { name, version, seen: now, away, profile } }, !same);
}
/** What Watch Stats and the admin call the device asking. */
export const nameOf = (req: Request) => rulesOf(req.device).name ?? deviceName(req.get('x-walkerflix-device'), req.get('user-agent'));

// ---- What's set on the device itself ------------------------------------------------------------
const OWN = ['maxHeight', 'maxMbps', 'cellHeight', 'cellMbps'] as const;
/** The apps say so when they start and when it changes. Only for the admin to see: the apps apply it themselves. */
export function noteOwn(req: Request, res: Response) {
  const id = sessionOf(req.device!);
  const s = id && getSession(id);
  const b = (req.body ?? {}) as { device?: unknown; noDts?: unknown; limits?: Record<string, Record<string, unknown>> };
  if (id && s) {
    const own: DeviceOwn = { limits: {} };
    if (typeof b.noDts === 'boolean') own.noDts = b.noDts;
    for (const p of getProfiles(s.userId)) {
      const from = b.limits && typeof b.limits === 'object' && Object.hasOwn(b.limits, p.id) ? b.limits[p.id] : undefined;
      const l = Object.fromEntries(OWN.flatMap((k) => (Number.isInteger(from?.[k]) && (from![k] as number) >= -1 && (from![k] as number) <= 4320 ? [[k, from![k] as number]] : [])));
      if (Object.keys(l).length) own.limits[p.id] = l;
    }
    // Signed in before it had one.
    const unit = s.unit ?? cleanUnit(b.device);
    if (unit !== s.unit || JSON.stringify(own) !== JSON.stringify(s.own)) changeSession(id, { own, unit });
  }
  res.json({ ok: true });
}
/** What a profile goes by on this device when nothing's set by the admin. 0 = no limit, -1 = the same on mobile data. */
const ownOf = (s: SessionRecord, id: string) => ({ maxHeight: 0, maxMbps: 0, cellHeight: -1, cellMbps: -1, ...getPlayerPrefs(s.userId, id), ...s.own?.limits[id] });
/** The same for whoever uses it now, so the admin sees what it really plays by. */
function ownNow(s: SessionRecord) {
  const id = s.lock ?? s.about?.profile;
  if (!s.own || !id) return undefined;
  const { maxHeight, maxMbps, cellHeight, cellMbps } = ownOf(s, id);
  return { maxHeight, maxMbps, cellHeight, cellMbps };
}
/** Each profile's quality settings as they are on this device, in words. Nothing for one without any. */
function ownText(s: SessionRecord) {
  return getProfiles(s.userId).flatMap((p) => {
    const here = s.own?.limits[p.id];
    const l = ownOf(s, p.id);
    const mobile = l.cellHeight >= 0 || l.cellMbps >= 0;
    const onMobile = mobile ? limitText({ maxHeight: l.cellHeight >= 0 ? l.cellHeight : l.maxHeight, maxMbps: l.cellMbps >= 0 ? l.cellMbps : l.maxMbps }) || 'no limit' : '';
    const main = limitText({ maxHeight: l.maxHeight, maxMbps: l.maxMbps });
    if (!main && !mobile && !here) return [];
    return [{ id: p.id, name: p.name, text: [main || 'No limit', onMobile && `${onMobile} on mobile data`].filter(Boolean).join(', '), only: !!here }];
  });
}

// ---- Blocking ---------------------------------------------------------------------------------
export const BLOCKED = 'The admin has turned off playing on this device.';
const open = new Map<string, Set<Response>>();
/** In front of everything that plays. Remembers what's being sent, so it can be stopped part-way. */
export function mayPlay(device: string, res: Response): boolean {
  if (rulesOf(device).blocked) {
    res.status(403).json({ error: BLOCKED });
    return false;
  }
  const mine = open.get(device) ?? new Set<Response>();
  open.set(device, mine.add(res));
  // A stream has a dozen things waiting for its end, which isn't a leak.
  res.setMaxListeners(30);
  res.on('close', () => {
    mine.delete(res);
    if (!mine.size && open.get(device) === mine) open.delete(device);
  });
  return true;
}
export const requirePlay = (req: Request, res: Response, next: NextFunction) => void (mayPlay(req.device!, res) && next());
function cutOff(device: string) {
  for (const d of [device, `${device}:cast`]) for (const res of [...(open.get(d) ?? [])]) res.destroy();
}

// ---- For the admin ----------------------------------------------------------------------------
const kindOf = (name: string) => (/^TV app/.test(name) ? 'tv' : /^(Phone|Android) app/.test(name) || / on (iPhone|Android)$/.test(name) ? 'phone' : / on iPad$/.test(name) ? 'tablet' : 'computer');

/** "1080p and 20 Mbps, 720p away from home" */
const limitsSaid = (r: DeviceRules) => [limitText(r.limits ?? {}), limitText(r.awayLimits ?? {}).replace(/.+/, '$& away from home')].filter(Boolean).join(', ');
/** A device plays one thing at a time, so how many at once is only for accounts. */
const cleanOnes = (v: unknown) => {
  const { maxHeight = (v as { maxHeight?: unknown } | null)?.maxHeight === 2160 ? 2160 : undefined, maxMbps } = cleanLimits(v);
  return { ...(maxHeight ? { maxHeight } : {}), ...(maxMbps ? { maxMbps } : {}) };
};

const hasLimits = (r: DeviceRules) => !!limitsSaid(r);

const WEEK = 7 * 86_400_000;
/** Left over: it has never said what it is (signed in before 0.3.81 and not back since), or not for a week. One the admin blocked or locked is there on purpose. */
const isOld = (s: SessionRecord) => !s.rules?.blocked && (!s.about || (!s.lock && Date.now() - s.about.seen > WEEK));

/** `here`: the one asking. */
export function deviceList(here: string) {
  const playing = playingOn();
  return sessionsNow()
    .flatMap(([id, s]) => {
      const user = getUserById(s.userId);
      if (!user) return [];
      const device = deviceOf(id);
      const profiles = getProfiles(s.userId);
      const about = s.about;
      const rules = s.rules ?? {};
      const said = about?.name ?? 'Unknown device';
      return [{
        id: device, name: rules.name ?? said, model: said, kind: about ? kindOf(about.name) : 'unknown', version: about?.version, seen: about?.seen, away: about?.away,
        account: user.username, profile: profiles.find((p) => p.id === about?.profile)?.name, profiles: profiles.map((p) => ({ id: p.id, name: p.name })),
        lock: s.lock ? { id: s.lock, name: profiles.find((p) => p.id === s.lock)?.name ?? 'a profile' } : undefined,
        limits: rules.limits ?? {}, awayLimits: rules.awayLimits ?? {}, limitText: limitsSaid(rules), prefer: rules.prefer ?? !hasLimits(rules), noDts: rules.noDts, blocked: rules.blocked === true,
        own: { known: !!s.own, noDts: s.own?.noDts === true, now: ownNow(s), profiles: ownText(s) },
        here: device === here, watching: playing.get(device) ?? playing.get(`${device}:cast`), old: device !== here && isOld(s),
      }];
    })
    .sort((a, b) => Number(!!b.watching) - Number(!!a.watching) || (b.seen ?? 0) - (a.seen ?? 0));
}

/** Changes what's sent and leaves the rest. Says what's wrong, or nothing. */
export function changeDevice(device: string, here: string, body: Record<string, unknown>): { status: number; error: string } | undefined {
  const id = sessionOf(device);
  const s = id && getSession(id);
  if (!id || !s) return { status: 404, error: 'That device has been signed out.' };
  const { name, limits, awayLimits, prefer, noDts, blocked, lock } = body;
  if (device === here && (blocked === true || lock)) return { status: 400, error: 'That’s the device you’re using.' };
  if (lock && !getProfiles(s.userId).some((p) => p.id === lock)) return { status: 400, error: 'That profile isn’t there any more.' };
  const rules: DeviceRules = { ...s.rules };
  if (typeof name === 'string') rules.name = name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40) || undefined;
  if (limits !== undefined) rules.limits = cleanOnes(limits);
  if (awayLimits !== undefined) rules.awayLimits = cleanOnes(awayLimits);
  if (typeof prefer === 'boolean') rules.prefer = prefer;
  // The first limit on a device starts out as a preference, like the device's own.
  else if (rules.prefer === undefined && !hasLimits(s.rules ?? {}) && hasLimits(rules)) rules.prefer = true;
  if (typeof noDts === 'boolean' || noDts === null) rules.noDts = noDts ?? undefined;
  if (typeof blocked === 'boolean') rules.blocked = blocked;
  changeSession(id, { rules });
  if (lock === null || typeof lock === 'string') setSessionLock(id, lock || undefined);
  if (blocked === true || typeof lock === 'string') cutOff(device);
  return undefined;
}

/** Signs out all the old ones at once. */
export function signOutOld(here: string) {
  for (const d of deviceList(here)) if (d.old && !d.watching) signOutDevice(d.id);
}

export function signOutDevice(device: string) {
  const id = sessionOf(device);
  if (id) deleteSession(id);
  cutOff(device);
  return !!id;
}
