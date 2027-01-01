// Encrypted-at-rest credential/config store - a single JSON file (not
// SQLite/Postgres: this app's whole data footprint is a handful of users x
// profiles x 9 services, so a single file means no migration tooling,
// trivial backup, and no native-compile-step dependency to worry about
// across Docker host architectures). Loaded fully into memory on boot,
// re-encrypted and flushed atomically (write to a .tmp file, then rename
// over the real path) on every mutation.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { decrypt, encrypt, EncryptedEnvelope } from './crypto';
import webpush from 'web-push';
import { deleteFailedUser } from './failedReleases';
import { deleteHistoryUser } from './history';
import { deleteNotices } from './notices';
import { deleteWatchProfile, deleteWatchUser } from './watchStore';
import {
  DEFAULT_PROFILE_ID,
  DEFAULT_PROFILES,
  emptyStore,
  Profile,
  PushDevice,
  SectionId,
  ServiceConfig,
  ServiceName,
  DeviceRules,
  SessionRecord,
  StartupSectionId,
  StoreFile,
  UserRecord,
  VapidKeys,
  Wheel,
  PlayerPrefs,
} from './types';

const DATA_DIR = process.env.WALKERLAB_DATA_DIR ?? '/data';
const STORE_PATH = path.join(DATA_DIR, 'walkerlab.enc.json');
const KEY_PATH = path.join(DATA_DIR, 'walkerlab.key');

let masterKey: Buffer;
let data: StoreFile;

// The encryption key: an explicit `WALKERLAB_ENCRYPTION_KEY` env var (base64
// or hex, 32 bytes) if supplied, otherwise a random key generated on first
// boot and persisted alongside the store file (mode 0600) - matches the
// "no config required" default already chosen for the first admin account.
// Losing this file makes the store unrecoverable, same as losing any
// self-hosted app's local DB; low stakes since every credential can be
// manually re-entered.
function loadOrCreateMasterKey(): Buffer {
  const envKey = process.env.WALKERLAB_ENCRYPTION_KEY;
  if (envKey) {
    const buf = Buffer.from(envKey, envKey.length === 64 ? 'hex' : 'base64');
    if (buf.length !== 32) throw new Error('WALKERLAB_ENCRYPTION_KEY must decode to exactly 32 bytes.');
    return buf;
  }
  if (fs.existsSync(KEY_PATH)) {
    return fs.readFileSync(KEY_PATH);
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_PATH, key, { mode: 0o600 });
  return key;
}

function atomicWriteSync(filePath: string, contents: string) {
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, contents, { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

// For other per-user files kept next to the store (watchStore.ts): same key, same envelope.
export function sealForDisk(json: string): string {
  return JSON.stringify(encrypt(masterKey, json));
}
export function openFromDisk(raw: string): string {
  return decrypt(masterKey, JSON.parse(raw) as EncryptedEnvelope);
}
export const STORE_DIR = DATA_DIR;
export function writeFileAtomic(filePath: string, contents: string) {
  atomicWriteSync(filePath, contents);
}
/** One that can't be read is kept under another name, rather than written over with an empty one. */
export function setAside(filePath: string) {
  try {
    fs.renameSync(filePath, `${filePath}.unreadable`);
  } catch {
    /* leave it */
  }
}

function save() {
  const envelope = encrypt(masterKey, JSON.stringify(data));
  atomicWriteSync(STORE_PATH, JSON.stringify(envelope));
}

// Shape of a pre-multi-user (v1) store file - kept narrow and local (not in
// types.ts) since it only ever exists transiently, for one read, during
// migrateToV2 below. `admin`/`profiles`/`activeProfileId`/etc. here are the
// old single-admin, global (not per-user) fields StoreFile itself used to
// declare - see git history on types.ts if the exact pre-migration shape
// ever needs double-checking.
interface StoreFileV1 {
  v?: 1;
  admin?: { username: string; passwordHash: string; createdAt: string };
  profiles?: Profile[];
  activeProfileId?: string;
  serviceConfigs?: Record<string, Partial<Record<ServiceName, ServiceConfig>>>;
  sectionNames?: Record<string, Partial<Record<SectionId, string>>>;
  serviceEnabled?: Record<string, Partial<Record<ServiceName, boolean>>>;
  startupScreen?: Record<string, StartupSectionId>;
  tabOrder?: Record<string, StartupSectionId[]>;
}

// Converts a decrypted, parsed JSON blob of unknown vintage into today's
// (v2, multi-user) StoreFile shape. A v2 file (has `users`) passes through
// unchanged. A v1 file (single global admin + global profiles) becomes a
// v2 file with exactly one user - the old admin, now with a real id and
// `role: 'admin'` - and every one of their existing profiles/service
// configs/etc. moved under that new user id, so an existing install keeps
// everything exactly as it was, just now owned by "the first user" instead
// of being global. Old session tokens are deliberately dropped rather than
// migrated (the session shape itself changed to carry a userId, and there's
// no way to know which admin an old anonymous session belonged to that
// isn't already implied by "the only admin that existed") - anyone with an
// old session just has to log in again once, a one-time, low-stakes cost
// for a data-model change like this.
function migrateToV2(decoded: unknown): StoreFile {
  const raw = decoded as StoreFileV1 & { users?: unknown };
  if (raw.users) return decoded as StoreFile;

  const next = emptyStore();
  if (!raw.admin) return next;

  const userId = `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const user: UserRecord = {
    id: userId,
    username: raw.admin.username,
    passwordHash: raw.admin.passwordHash,
    role: 'admin',
    createdAt: raw.admin.createdAt,
  };
  next.users[userId] = user;
  next.profiles[userId] = raw.profiles && raw.profiles.length > 0 ? raw.profiles : DEFAULT_PROFILES;
  next.activeProfileId[userId] = raw.activeProfileId ?? DEFAULT_PROFILE_ID;
  next.serviceConfigs[userId] = raw.serviceConfigs ?? {};
  next.sectionNames[userId] = raw.sectionNames ?? {};
  next.serviceEnabled[userId] = raw.serviceEnabled ?? {};
  next.startupScreen[userId] = raw.startupScreen ?? {};
  next.tabOrder[userId] = raw.tabOrder ?? {};
  return next;
}

/** For what has to read the files before the store is open (backup.ts). */
export function openKey() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  masterKey ??= loadOrCreateMasterKey();
}
/** A key of its own for something else, made from this server's. */
export const secretFor = (what: string) => Buffer.from(crypto.hkdfSync('sha256', masterKey, Buffer.alloc(0), what, 32));

/** After a restore (backup.ts): the files are other ones now. */
export function reloadStore() {
  lastPersistedExpiry.clear();
  sessionOfDevice.clear();
  initStore();
}

// Call once at server startup, before any route handler runs.
export function initStore() {
  openKey();
  if (!fs.existsSync(STORE_PATH)) {
    data = emptyStore();
    save();
    return;
  }
  const envelope = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as EncryptedEnvelope;
  const decoded = JSON.parse(decrypt(masterKey, envelope));
  // Merge over emptyStore()'s defaults rather than trusting the decrypted
  // JSON's shape as-is - an existing install's store is from before the
  // newest fields, and the getters here expect every one to be there. Real
  // fields always win; only missing ones get their empty default. migrateToV2 runs first so this merge always sees today's
  // (v2) shape regardless of what was actually on disk.
  data = { ...emptyStore(), ...migrateToV2(decoded) };
  save();
  pruneExpiredSessions();
}

// --- Users -------------------------------------------------------------------

export function getUsers(): UserRecord[] {
  return Object.values(data.users);
}

export function getUserById(id: string): UserRecord | undefined {
  return data.users[id];
}

export function getUserByUsername(username: string): UserRecord | undefined {
  return Object.values(data.users).find((u) => u.username === username);
}

export function hasAnyUsers(): boolean {
  return Object.keys(data.users).length > 0;
}

// Seeds the new user with one real, already-persisted "Home Lab" profile -
// matches how every install (single- or multi-user) has always bootstrapped,
// rather than relying on the client's own DEFAULT_PROFILES fallback, which
// only covers rendering before a real list loads, not persistence.
export function createUser(user: UserRecord) {
  data.users[user.id] = user;
  data.profiles[user.id] = DEFAULT_PROFILES.map((p) => ({ ...p }));
  data.activeProfileId[user.id] = DEFAULT_PROFILE_ID;
  save();
}

export function updateUser(id: string, patch: Partial<UserRecord>) {
  const existing = data.users[id];
  if (!existing) return;
  data.users[id] = { ...existing, ...patch };
  save();
}

// Removes a user and every piece of data scoped to them (profiles, service
// configs, everything - see deleteProfileData's own per-profile version of
// this same idea) plus logs them out of any live session immediately,
// rather than leaving those sessions valid until they naturally expire.
export function deleteUserData(userId: string) {
  delete data.users[userId];
  delete data.profiles[userId];
  delete data.activeProfileId[userId];
  delete data.serviceConfigs[userId];
  delete data.sectionNames[userId];
  delete data.serviceEnabled[userId];
  delete data.startupScreen[userId];
  delete data.tabOrder[userId];
  delete data.playerPrefs[userId];
  delete data.wheels[userId];
  data.statsViewers = data.statsViewers?.filter((k) => !k.startsWith(`${userId}|`));
  data.listAdders = data.listAdders?.filter((k) => !k.startsWith(`${userId}|`));
  delete data.pushDevices[userId];
  deleteWatchUser(userId);
  deleteHistoryUser(userId);
  deleteFailedUser(userId);
  deleteNotices(userId);
  for (const [sessionId, session] of Object.entries(data.sessions)) {
    if (session.userId === userId) {
      delete data.sessions[sessionId];
      lastPersistedExpiry.delete(sessionId);
    }
  }
  save();
}

// --- Sessions ----------------------------------------------------------------

/** `unit`: the device's own id. What it was signed in with before goes, and its name, what the admin set and its notifications stay. */
export function createSession(sessionId: string, userId: string, expiresAt: Date, unit?: string) {
  const s: SessionRecord = (data.sessions[sessionId] = { userId, expiresAt: expiresAt.toISOString(), ...(unit ? { unit } : {}) });
  for (const [id, was] of unit ? Object.entries(data.sessions) : []) {
    if (id === sessionId || was.userId !== userId || was.unit !== unit) continue;
    s.about ??= was.about;
    s.rules ??= was.rules;
    s.own ??= was.own;
    for (const d of data.pushDevices[userId] ?? []) if (d.device === deviceOf(id)) d.device = deviceOf(sessionId);
    delete data.sessions[id];
    lastPersistedExpiry.delete(id);
  }
  save();
}

// Tracks, per session, the expiry that was last actually flushed to disk -
// deliberately NOT part of `data` (never persisted itself). Lets
// touchSession below extend a session's real, in-memory expiry on every
// call (so the rolling window is always accurate to any in-process reader)
// while only paying for a full encrypt+rewrite of the store file
// periodically, not on every authenticated request.
const lastPersistedExpiry = new Map<string, number>();
const TOUCH_PERSIST_THRESHOLD_MS = 60 * 60 * 1000; // persist at most ~once/hour/session

// Returns the session and refreshes its rolling expiry, or undefined if it
// doesn't exist or has expired (an expired session is also pruned here).
export function touchSession(sessionId: string, extendBy: number): SessionRecord | undefined {
  const record = data.sessions[sessionId];
  if (!record) return undefined;
  const now = Date.now();
  if (new Date(record.expiresAt).getTime() < now) {
    delete data.sessions[sessionId];
    lastPersistedExpiry.delete(sessionId);
    save();
    return undefined;
  }
  const newExpiresAt = now + extendBy;
  record.expiresAt = new Date(newExpiresAt).toISOString();
  const lastPersisted = lastPersistedExpiry.get(sessionId) ?? 0;
  if (newExpiresAt - lastPersisted > TOUCH_PERSIST_THRESHOLD_MS) {
    lastPersistedExpiry.set(sessionId, newExpiresAt);
    save();
  }
  return record;
}

/** Ties a signed-in device to one profile, or (undefined) lets it go. */
export function setSessionLock(sessionId: string, profileId: string | undefined) {
  const s = data.sessions[sessionId];
  if (!s) return;
  if (profileId) s.lock = profileId;
  else delete s.lock;
  save();
}
export const sessionLock = (sessionId: string): string | undefined => data.sessions[sessionId]?.lock;
/** A device locked to a profile that's gone is signed out: it mustn't open as anyone else. */
export function deleteSessionsLockedTo(userId: string, profileIds: string[]) {
  for (const [id, s] of Object.entries(data.sessions)) if (s.userId === userId && s.lock && profileIds.includes(s.lock)) deleteSession(id);
}

// The older apps won't sign in without an image token (there was an image proxy once). It opens nothing.
let imageTokenKey: Buffer | undefined;
export function imageTokenForSession(sessionId: string): string {
  imageTokenKey ??= Buffer.from(crypto.hkdfSync('sha256', masterKey, Buffer.alloc(0), 'walkerlab-image-proxy-token', 32));
  return crypto.createHmac('sha256', imageTokenKey).update(sessionId).digest('base64url');
}

/** How streams and reports know a signed-in device, without its session. */
export const deviceOf = (sessionId: string) => crypto.createHash('sha256').update(sessionId).digest('hex').slice(0, 24);

/** Whose session a device is. The streams ask for every piece they send, so it's looked up once. */
const sessionOfDevice = new Map<string, string>();
export function sessionOf(device: string): string | undefined {
  const known = sessionOfDevice.get(device);
  if (known && data.sessions[known]) return known;
  sessionOfDevice.delete(device);
  const id = Object.keys(data.sessions).find((s) => deviceOf(s) === device);
  if (id) sessionOfDevice.set(device, id);
  return id;
}
export const sessionsNow = () => Object.entries(data.sessions).filter(([, s]) => Date.parse(s.expiresAt) > Date.now());
export const getSession = (sessionId: string): SessionRecord | undefined => data.sessions[sessionId];
/** `keep` false: only in memory until something else is saved, which touchSession does every hour. */
export function changeSession(sessionId: string, change: Pick<SessionRecord, 'about' | 'rules' | 'own' | 'unit'>, keep = true) {
  const s = data.sessions[sessionId];
  if (!s) return;
  Object.assign(s, change);
  if (keep) save();
}
/** What the admin set for a device, by its id - also as the streams know it: "id:cast", "id|save". */
export function rulesOf(device: string | undefined): DeviceRules & { away?: boolean } {
  const id = device && sessionOf(device.split(/[:|]/)[0]);
  const s = id ? data.sessions[id] : undefined;
  return s?.rules ? { ...s.rules, away: s.about?.away } : {};
}

/** An account's devices that are signed in now. */
export const liveDevices = (userId: string) => new Set(Object.entries(data.sessions).filter(([, s]) => s.userId === userId && Date.parse(s.expiresAt) > Date.now()).map(([id]) => deviceOf(id)));

/** The live session whose id has this SHA-256 (hex). */
export function findSessionByHash(hash: string): string | undefined {
  const now = Date.now();
  return Object.keys(data.sessions).find((id) => Date.parse(data.sessions[id].expiresAt) > now && crypto.createHash('sha256').update(id).digest('hex') === hash);
}

// Logs a user out everywhere except `keepSessionId` (the session that just
// changed the password, so the person doing it isn't kicked out mid-flow).
// Used after a password change: anyone holding an old session - a stolen
// cookie, a forgotten browser, a lost phone in server mode - loses access
// immediately instead of keeping it for up to 30 days.
export function deleteOtherSessions(userId: string, keepSessionId: string | undefined) {
  let changed = false;
  for (const [sessionId, session] of Object.entries(data.sessions)) {
    if (session.userId === userId && sessionId !== keepSessionId) {
      delete data.sessions[sessionId];
      lastPersistedExpiry.delete(sessionId);
      changed = true;
    }
  }
  if (changed) save();
}

export function deleteSession(sessionId: string) {
  delete data.sessions[sessionId];
  lastPersistedExpiry.delete(sessionId);
  save();
}

export function pruneExpiredSessions() {
  const now = Date.now();
  let changed = false;
  for (const [id, record] of Object.entries(data.sessions)) {
    if (new Date(record.expiresAt).getTime() < now) {
      delete data.sessions[id];
      lastPersistedExpiry.delete(id);
      changed = true;
    }
  }
  if (changed) save();
}

// --- Profiles ----------------------------------------------------------------

export function getProfiles(userId: string): Profile[] {
  return data.profiles[userId] ?? [];
}

export function setProfiles(userId: string, profiles: Profile[]) {
  data.profiles[userId] = profiles;
  save();
}

export function getActiveProfileId(userId: string): string {
  return data.activeProfileId[userId] ?? DEFAULT_PROFILE_ID;
}

export function setActiveProfileId(userId: string, id: string) {
  data.activeProfileId[userId] = id;
  save();
}

// --- Service configs -----------------------------------------------------

export function getServiceConfig(userId: string, profileId: string, service: ServiceName): ServiceConfig | undefined {
  return data.serviceConfigs[userId]?.[profileId]?.[service];
}

export function setServiceConfig(userId: string, profileId: string, service: ServiceName, config: ServiceConfig) {
  if (!data.serviceConfigs[userId]) data.serviceConfigs[userId] = {};
  if (!data.serviceConfigs[userId][profileId]) data.serviceConfigs[userId][profileId] = {};
  data.serviceConfigs[userId][profileId][service] = config;
  save();
}

export function clearServiceConfig(userId: string, profileId: string, service: ServiceName) {
  delete data.serviceConfigs[userId]?.[profileId]?.[service];
  save();
}

// --- Section names / service enabled / startup screen -----------------------

export function getSectionNameOverrides(userId: string, profileId: string): Partial<Record<SectionId, string>> {
  return data.sectionNames[userId]?.[profileId] ?? {};
}

export function setSectionNameOverrides(userId: string, profileId: string, overrides: Partial<Record<SectionId, string>>) {
  if (!data.sectionNames[userId]) data.sectionNames[userId] = {};
  data.sectionNames[userId][profileId] = overrides;
  save();
}

export function getServiceEnabledOverrides(userId: string, profileId: string): Partial<Record<ServiceName, boolean>> {
  return data.serviceEnabled[userId]?.[profileId] ?? {};
}

export function setServiceEnabledOverrides(userId: string, profileId: string, overrides: Partial<Record<ServiceName, boolean>>) {
  if (!data.serviceEnabled[userId]) data.serviceEnabled[userId] = {};
  data.serviceEnabled[userId][profileId] = overrides;
  save();
}

export function getStartupScreen(userId: string, profileId: string): StartupSectionId | undefined {
  return data.startupScreen[userId]?.[profileId];
}

export function setStartupScreen(userId: string, profileId: string, id: StartupSectionId) {
  if (!data.startupScreen[userId]) data.startupScreen[userId] = {};
  data.startupScreen[userId][profileId] = id;
  save();
}

export function getTabOrder(userId: string, profileId: string): StartupSectionId[] | undefined {
  return data.tabOrder[userId]?.[profileId];
}

export function setTabOrder(userId: string, profileId: string, order: StartupSectionId[]) {
  if (!data.tabOrder[userId]) data.tabOrder[userId] = {};
  data.tabOrder[userId][profileId] = order;
  save();
}

export function getPlayerPrefs(userId: string, profileId: string): PlayerPrefs | undefined {
  return data.playerPrefs[userId]?.[profileId];
}

// Merges, so two devices changing different settings don't undo each other.
export function patchPlayerPrefs(userId: string, profileId: string, patch: PlayerPrefs) {
  if (!data.playerPrefs[userId]) data.playerPrefs[userId] = {};
  data.playerPrefs[userId][profileId] = { ...data.playerPrefs[userId][profileId], ...patch };
  save();
}

// --- Who can see Stats -----------------------------------------------------

export function getStatsViewers(): string[] {
  return data.statsViewers ?? [];
}

export function setStatsViewer(key: string, on: boolean) {
  data.statsViewers = [...getStatsViewers().filter((k) => k !== key), ...(on ? [key] : [])];
  save();
}

// --- Who can add to other people's My List ----------------------------------

export function getListAdders(): string[] {
  return data.listAdders ?? [];
}

export function setListAdder(key: string, on: boolean) {
  data.listAdders = [...getListAdders().filter((k) => k !== key), ...(on ? [key] : [])];
  save();
}

// --- Spin wheels --------------------------------------------------------------
// Per profile. One marked `shared` can be seen, changed and deleted by the account's other profiles too,
// but never by another account.

/** The profile's own wheels, then the ones its account's other profiles share. */
export function getVisibleWheels(userId: string, profileId: string): Wheel[] {
  const mine = data.wheels[userId] ?? {};
  return [...(mine[profileId] ?? []), ...Object.entries(mine).flatMap(([id, wheels]) => (id === profileId ? [] : wheels.filter((w) => w.shared)))];
}

function findWheelLocation(wheelId: string): { userId: string; profileId: string; index: number } | undefined {
  for (const [ownerUserId, profiles] of Object.entries(data.wheels)) {
    for (const [profileId, wheels] of Object.entries(profiles)) {
      const index = wheels.findIndex((w) => w.id === wheelId);
      if (index !== -1) return { userId: ownerUserId, profileId, index };
    }
  }
  return undefined;
}

/** Adds a wheel to this profile, or changes one where it is. False when it's another account's. */
export function saveWheel(userId: string, profileId: string, wheel: Wheel): boolean {
  const at = findWheelLocation(wheel.id);
  if (at && at.userId !== userId) return false;
  if (at) data.wheels[userId][at.profileId][at.index] = wheel;
  else ((data.wheels[userId] ??= {})[profileId] ??= []).push(wheel);
  save();
  return true;
}

/** False when it's another account's. One that's already gone is fine. */
export function deleteWheel(userId: string, wheelId: string): boolean {
  const at = findWheelLocation(wheelId);
  if (!at) return true;
  if (at.userId !== userId) return false;
  data.wheels[userId][at.profileId].splice(at.index, 1);
  save();
  return true;
}

// Removes every profile-scoped key for one deleted profile (within a user's
// own data) - mirrors having to clear storage/serviceEnabled/sectionNames/
// startupScreen individually client-side when a profile is deleted.
// Browsers signed up for this profile's notifications (notices.ts) go too.
export function deleteProfileData(userId: string, profileId: string) {
  delete data.serviceConfigs[userId]?.[profileId];
  delete data.sectionNames[userId]?.[profileId];
  delete data.serviceEnabled[userId]?.[profileId];
  delete data.startupScreen[userId]?.[profileId];
  delete data.tabOrder[userId]?.[profileId];
  delete data.playerPrefs[userId]?.[profileId];
  delete data.wheels[userId]?.[profileId];
  data.statsViewers = data.statsViewers?.filter((k) => k !== `${userId}|${profileId}`);
  data.listAdders = data.listAdders?.filter((k) => k !== `${userId}|${profileId}`);
  deleteWatchProfile(userId, profileId);
  deleteNotices(userId, profileId);
  if (data.pushDevices[userId]) data.pushDevices[userId] = data.pushDevices[userId].filter((d) => d.profileId !== profileId);
  save();
}

// --- Push notifications -------------------------------------------------

// Goes by the subscription's endpoint, so signing the same browser up again
// replaces what was there. One browser can have several profiles' notifications.
export function registerPushDevice(userId: string, device: Omit<PushDevice, 'registeredAt'>) {
  const existing = data.pushDevices[userId] ?? [];
  const full: PushDevice = { ...device, registeredAt: new Date().toISOString() };
  data.pushDevices[userId] = [...existing.filter((d) => d.subscription.endpoint !== full.subscription.endpoint || (d.profileId !== full.profileId && d.device === full.device)), full].slice(-50);
  save();
}

export function getPushDevices(userId: string): PushDevice[] {
  return data.pushDevices[userId] ?? [];
}

// Called when a send comes back 404/410 (Gone) - the browser's own
// subscription has expired or been revoked, and would fail every time from now on.
export function removePushDevice(userId: string, endpoint: string, profileId?: string) {
  const existing = data.pushDevices[userId];
  if (!existing) return;
  data.pushDevices[userId] = existing.filter((d) => d.subscription.endpoint !== endpoint || (profileId !== undefined && d.profileId !== profileId));
  save();
}

// This server instance's own Web Push identity - generated once, on first
// use, and persisted (not per-user, see VapidKeys' own comment in
// types.ts). Every web push (notices.ts) needs this.
export function getOrCreateVapidKeys(): VapidKeys {
  if (data.vapidKeys) return data.vapidKeys;
  const keys = webpush.generateVAPIDKeys();
  data.vapidKeys = keys;
  save();
  return keys;
}
