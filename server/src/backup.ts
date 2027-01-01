// Backups of everything WalkerFlix keeps in its data folder: one each night, one before a new version first
// runs, one before a restore, and any made by hand (Settings > Admin > Backups, backupRoutes.ts).
//
// A backup holds the files as they are once opened, so it can be restored on a server with another key: from
// Docker to Windows, say. The file itself is always locked. In the data folder that's with this server's own key.
// Anywhere else (downloaded, or copied to a second folder) it's with a password the admin chose, as
// it has every service's key and everyone's history in it.
//
// Not in it: films and shows kept on the server, and InfiniDysk's own settings.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { gunzipSync, gzipSync } from 'zlib';
import { forgetFailed } from './failedReleases';
import { flushHistory, forgetHistory } from './history';
import { adoptKept, type Kept } from './keepStore';
import { forgetNotices } from './notices';
import { isNewer, VERSION } from './selfUpdate';
import { deviceOf, getUsers, openFromDisk, openKey, reloadStore, sealForDisk, secretFor, sessionsNow, STORE_DIR, writeFileAtomic } from './store';
import { isSafeId, type StoreFile } from './types';
import { flushWatchState, forgetWatch } from './watchStore';

export const KINDS = ['auto', 'manual', 'update', 'restore', 'upload'] as const;
export type Kind = (typeof KINDS)[number];
/** How many of each are kept. */
const KEEP: Record<Kind, number> = { auto: 7, manual: 10, update: 3, restore: 3, upload: 3 };

const HERE = path.join(STORE_DIR, 'backups');
/** A second place for them, ideally on another drive. Docker: whatever's mounted there. Windows: set by the installer. */
const second = () => process.env.WALKERFLIX_BACKUP_DIR ?? '/backups';
const SETTINGS = path.join(STORE_DIR, 'backups.enc.json');
const NAME = /^walkerflix-\d{8}-\d{9}-(auto|manual|update|restore|upload)\.wfbackup$/;
const MAGIC = 'walkerflix-backup';
/** Opened up. Far more than any real one, and not enough to fill the memory. */
const MAX_OPEN = 400 * 2 ** 20;
export const MAX_FILE = 100 * 2 ** 20;
const HOUR = 3_600_000;

const STORE = 'walkerlab.enc.json';
const KEPT = 'kept.enc.json';
/** What goes in: the store, each account's lists and history, viewings, notifications, releases that failed, and what's kept. */
const WANTED = /^(walkerlab\.enc\.json|watch-[A-Za-z0-9_-]+\.enc\.json|history\.enc\.jsonl|notices\.enc\.json|failed-releases\.enc\.json|kept\.enc\.json|update\.json)$/;

const oops = (message: string, status = 400) => Object.assign(new Error(message), { status });
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---- Settings -------------------------------------------------------------------------------------

interface Settings {
  auto: boolean;
  /** The version that last ran here. */
  version?: string;
  /** What the second folder's copies are locked with: made from the password, which isn't kept. */
  lock?: { salt: string; key: string };
}
let settings: Settings | null = null;
function load(): Settings {
  if (settings) return settings;
  try {
    settings = { auto: true, ...(fs.existsSync(SETTINGS) ? (JSON.parse(openFromDisk(fs.readFileSync(SETTINGS, 'utf8'))) as Partial<Settings>) : {}) };
  } catch {
    settings = { auto: true };
  }
  return settings;
}
function change(to: Partial<Settings>) {
  settings = { ...load(), ...to };
  writeFileAtomic(SETTINGS, sealForDisk(JSON.stringify(settings)));
}
export const setAuto = (auto: boolean) => change({ auto });

// ---- The file: a line that says what it is, then the rest, locked -----------------------------------

interface Header { app: typeof MAGIC; v: 1; at: number; version: string; kind: Kind; lock: 'server' | 'password'; iv: string; salt?: string }
interface Contents { files: Record<string, string> }

const scrypt = promisify(crypto.scrypt) as (p: string, salt: Buffer, n: number, o: crypto.ScryptOptions) => Promise<Buffer>;
/** Slow on purpose: a file that's been copied somewhere can be guessed at for as long as anyone likes. */
const keyFrom = (password: string, salt: Buffer) => scrypt(password.normalize('NFC'), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 2 ** 20 });
const serverKey = () => secretFor('walkerflix-backup');

function seal(packed: Buffer, about: Pick<Header, 'at' | 'version' | 'kind'>, key: Buffer, salt?: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const header: Header = { app: MAGIC, v: 1, at: about.at, version: about.version, kind: about.kind, lock: salt ? 'password' : 'server', iv: iv.toString('hex'), ...(salt ? { salt: salt.toString('hex') } : {}) };
  const line = Buffer.from(`${JSON.stringify(header)}\n`);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(line);
  return Buffer.concat([line, c.update(packed), c.final(), c.getAuthTag()]);
}

function readHeader(start: Buffer): { header: Header; length: number } {
  const end = start.subarray(0, 2000).indexOf(10);
  let h: Header | undefined;
  try {
    h = JSON.parse(start.subarray(0, Math.max(0, end)).toString('utf8')) as Header;
  } catch {
    /* said below */
  }
  const good = h?.app === MAGIC && Number.isFinite(h.at) && /^\d+\.\d+\.\d+$/.test(h.version) && KINDS.includes(h.kind) && /^[0-9a-f]{24}$/.test(h.iv) && (h.lock === 'server' || (h.lock === 'password' && /^[0-9a-f]{32}$/.test(h.salt ?? '')));
  if (!h || !good) throw oops('That isn’t a WalkerFlix backup.');
  if (h.v !== 1) throw oops('That backup is from a newer WalkerFlix. Update this server first.');
  return { header: h, length: end + 1 };
}

async function unlock(file: Buffer, password?: string): Promise<{ header: Header; packed: Buffer }> {
  const { header, length } = readHeader(file);
  if (header.lock === 'password' && !password) throw oops('That backup needs its password.');
  const key = header.lock === 'password' ? await keyFrom(password!, Buffer.from(header.salt!, 'hex')) : serverKey();
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(header.iv, 'hex'), { authTagLength: 16 });
    d.setAAD(file.subarray(0, length));
    d.setAuthTag(file.subarray(-16));
    return { header, packed: Buffer.concat([d.update(file.subarray(length, -16)), d.final()]) };
  } catch {
    throw oops(header.lock === 'password' ? 'Wrong password, or the file is damaged.' : 'That backup was made by another server, or is damaged.');
  }
}

// ---- What's in the data folder ----------------------------------------------------------------------

const eachLine = (text: string, f: (line: string) => string) => text.split('\n').filter(Boolean).map(f).join('\n');
/** One damaged line of history is no reason to have no backup. */
const openLines = (raw: string) =>
  raw.split('\n').flatMap((l) => {
    try {
      return l ? [openFromDisk(l)] : [];
    } catch {
      return [];
    }
  }).join('\n');

/** As it is on disk, opened. */
function collect(): Buffer {
  const files: Record<string, string> = {};
  for (const name of fs.readdirSync(STORE_DIR)) {
    if (!WANTED.test(name)) continue;
    const raw = fs.readFileSync(path.join(STORE_DIR, name), 'utf8');
    try {
      files[name] = name.endsWith('.jsonl') ? openLines(raw) : name.includes('.enc.') ? openFromDisk(raw) : raw;
    } catch (e) {
      // Without the store it's no backup at all. The rest can each be done without.
      if (name === STORE) throw e;
      console.error(`[backup] ${name} can’t be read, so it’s left out`);
    }
  }
  if (!files[STORE]) throw oops('There’s nothing to back up yet.');
  return gzipSync(JSON.stringify({ files } satisfies Contents));
}

/** Makes sure it's whole and safe to use before anything here is changed. */
function open(packed: Buffer): Contents {
  let store: StoreFile & { admin?: unknown };
  let files: Record<string, string>;
  try {
    files = (JSON.parse(gunzipSync(packed, { maxOutputLength: MAX_OPEN }).toString('utf8')) as Contents).files;
    for (const [name, text] of Object.entries(files)) {
      if (!WANTED.test(name) || typeof text !== 'string') throw new Error(`what is ${name}?`);
      if (name.endsWith('.jsonl')) eachLine(text, (l) => (JSON.parse(l), ''));
      else JSON.parse(text);
    }
    store = JSON.parse(files[STORE]) as typeof store;
  } catch (e) {
    console.error('[backup] not usable:', said(e));
    throw oops('That backup is damaged.');
  }
  const users = Object.entries(store.users ?? {});
  const fine = users.every(([id, u]) => isSafeId(id) && u?.id === id && typeof u.username === 'string' && typeof u.passwordHash === 'string');
  // One from before there were several accounts has just the one, kept another way (store.ts).
  if (!fine || !(users.some(([, u]) => u.role === 'admin') || (!store.users && store.admin))) throw oops('That backup has no admin account in it.');
  return { files };
}

/**
 * Nobody stays signed in: a sign-in from then may have been ended since, for good reason. But what each device is
 * called, what it may do and its notifications are kept under a name nobody has, for when it signs in again. Not
 * for devices that have been signed out here since.
 */
function withoutSignIns(text: string): string {
  const store = JSON.parse(text) as StoreFile;
  const here = new Set(getUsers().map((u) => u.id));
  const units = new Set(sessionsNow().map(([, s]) => `${s.userId}|${s.unit}`));
  const sessions: StoreFile['sessions'] = {};
  const renamed = new Map<string, string>();
  for (const [id, s] of Object.entries(store.sessions ?? {})) {
    if (!s.unit || (here.has(s.userId) && !units.has(`${s.userId}|${s.unit}`))) continue;
    const to = crypto.randomBytes(32).toString('base64url');
    sessions[to] = s;
    renamed.set(deviceOf(id), deviceOf(to));
  }
  const pushDevices = Object.fromEntries(Object.entries(store.pushDevices ?? {}).map(([u, l]) => [u, l.flatMap((d) => (d.device && renamed.has(d.device) ? [{ ...d, device: renamed.get(d.device) }] : []))]));
  return JSON.stringify({ ...store, sessions, pushDevices });
}

/** Swaps what's in the data folder. Everything is written first, so a full drive is found out before anything's changed. */
function putBack({ files }: Contents) {
  const now = Object.entries(files).filter(([n]) => n !== KEPT);
  const at = (n: string) => path.join(STORE_DIR, n);
  try {
    for (const [name, text] of now) {
      const out = name.endsWith('.jsonl') ? eachLine(text, sealForDisk) + (text ? '\n' : '') : name.includes('.enc.') ? sealForDisk(text) : text;
      fs.writeFileSync(`${at(name)}.restoring`, out, { mode: 0o600 });
    }
  } catch (e) {
    for (const [name] of now) fs.rmSync(`${at(name)}.restoring`, { force: true });
    throw e;
  }
  for (const [name] of now) fs.renameSync(`${at(name)}.restoring`, at(name));
  // What's newer than the backup, like the lists of an account made since.
  for (const name of fs.readdirSync(STORE_DIR)) if (WANTED.test(name) && name !== KEPT && name !== 'update.json' && !(name in files)) fs.rmSync(at(name), { force: true });
}

// ---- Making and keeping them --------------------------------------------------------------------------

/** What went wrong last time, until it works. */
let wrong: string | undefined;
let wrongThere: string | undefined;

/** In order of time when sorted by name, which is how the oldest are found. */
function nameFor(at: number, kind: Kind) {
  for (let n = at; ; n++) {
    const name = `walkerflix-${new Date(n).toISOString().replace(/[-:.Z]/g, '').replace('T', '-')}-${kind}.wfbackup`;
    if (!fs.existsSync(path.join(HERE, name))) return name;
  }
}
const kindOf = (name: string) => NAME.exec(name)?.[1] as Kind | undefined;
const tooMany = (names: string[], kind: Kind) => names.filter((n) => kindOf(n) === kind).sort().slice(0, -KEEP[kind]);

function save(name: string, file: Buffer) {
  fs.mkdirSync(HERE, { recursive: true, mode: 0o700 });
  const to = path.join(HERE, name);
  try {
    fs.writeFileSync(`${to}.tmp`, file, { mode: 0o600 });
    fs.renameSync(`${to}.tmp`, to);
  } catch (e) {
    fs.rmSync(`${to}.tmp`, { force: true });
    throw e;
  }
  for (const old of tooMany(fs.readdirSync(HERE), kindOf(name)!)) fs.rmSync(path.join(HERE, old), { force: true });
}

const is = (dir: string) => fs.promises.stat(dir).then((s) => s.isDirectory(), () => false);
/** A copy on the other drive, for when this one fails. It may be a slow one, or not plugged in. */
async function copyThere(name: string, packed: Buffer, about: Pick<Header, 'at' | 'version' | 'kind'>) {
  const dir = second();
  const { lock } = load();
  if (!dir || !lock) return;
  const to = path.join(dir, name);
  try {
    if (!(await is(dir))) {
      // No such folder in Docker only means it isn't used.
      if (process.env.WALKERFLIX_BACKUP_DIR) throw new Error('it isn’t there');
      return;
    }
    await fs.promises.writeFile(`${to}.tmp`, seal(packed, about, Buffer.from(lock.key, 'hex'), Buffer.from(lock.salt, 'hex')), { mode: 0o600 });
    await fs.promises.rename(`${to}.tmp`, to);
    for (const old of tooMany(await fs.promises.readdir(dir), about.kind)) await fs.promises.rm(path.join(dir, old), { force: true });
    wrongThere = undefined;
  } catch (e) {
    console.error('[backup] no copy in the second folder:', said(e));
    wrongThere = 'The last copy couldn’t be saved in the second folder. Check it’s connected and has room.';
    await fs.promises.rm(`${to}.tmp`, { force: true }).catch(() => undefined);
  }
}

/** Makes one now. The copy for the second folder carries on by itself. */
export function makeBackup(kind: Kind): { name: string; copied: Promise<void> } {
  try {
    flushWatchState();
    const packed = collect();
    const about = { at: Date.now(), version: VERSION || '0.0.0', kind };
    const name = nameFor(about.at, kind);
    save(name, seal(packed, about, serverKey()));
    wrong = undefined;
    console.log(`[backup] ${name}`);
    return { name, copied: copyThere(name, packed, about) };
  } catch (e) {
    if ((e as { status?: number }).status) throw e;
    console.error('[backup] failed:', said(e));
    wrong = (e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'The last backup failed: the drive is full.' : 'The last backup failed. The server’s log says why.';
    throw oops(wrong, 500);
  }
}

export interface BackupInfo { id: string; at: number; version: string; kind: Kind; size: number; /** Needs its password. */ locked: boolean; /** In the data folder, the second one, or both. */ here: boolean; there: boolean }
async function listIn(dir: string): Promise<BackupInfo[]> {
  const out: BackupInfo[] = [];
  for (const id of await fs.promises.readdir(dir).catch(() => [] as string[])) {
    if (!NAME.test(id)) continue;
    const f = await fs.promises.open(path.join(dir, id)).catch(() => undefined);
    try {
      const start = Buffer.alloc(2000);
      const { bytesRead } = (await f?.read(start, 0, 2000, 0)) ?? { bytesRead: 0 };
      const { header: h } = readHeader(start.subarray(0, bytesRead));
      out.push({ id, at: h.at, version: h.version, kind: kindOf(id)!, size: (await f!.stat()).size, locked: h.lock === 'password', here: dir === HERE, there: dir !== HERE });
    } catch {
      /* not one of ours, or half a one */
    } finally {
      await f?.close();
    }
  }
  return out;
}

/** For the page. */
export async function backupState() {
  const dir = second();
  const has = !!dir && (await is(dir));
  const here = await listIn(HERE);
  const there = has ? await listIn(dir) : [];
  const both = new Set(there.map((b) => b.id));
  const mine = new Set(here.map((b) => b.id));
  return {
    auto: load().auto,
    wrong,
    /** `ready`: there's a folder. `on`: there's a password too, so copies go there. */
    second: { ready: has, on: !!load().lock, wrong: has || !process.env.WALKERFLIX_BACKUP_DIR ? wrongThere : 'The second folder can’t be reached.' },
    list: [...here.map((b) => ({ ...b, there: both.has(b.id) })), ...there.filter((b) => !mine.has(b.id))].sort((a, b) => b.at - a.at),
  };
}

const MIN_PASSWORD = 8;
function checkPassword(p: unknown): asserts p is string {
  if (typeof p !== 'string' || p.length < MIN_PASSWORD || p.length > 200) throw oops(`Use a password of at least ${MIN_PASSWORD} characters.`);
}

/** Locks the second folder's copies with this, and puts one there. Null: no more copies. */
export async function setSecond(password: unknown) {
  if (password === null) return change({ lock: undefined });
  checkPassword(password);
  const salt = crypto.randomBytes(16);
  change({ lock: { salt: salt.toString('hex'), key: (await keyFrom(password, salt)).toString('hex') } });
  await makeBackup('manual').copied;
}

/** An id only ever names one of ours: never a place on the drive. */
async function find(id: string): Promise<{ file: Buffer; path: string }> {
  for (const dir of NAME.test(id) ? [HERE, second()].filter(Boolean) : []) {
    const at = path.join(dir, id);
    const size = await fs.promises.stat(at).then((s) => s.size, () => -1);
    if (size > MAX_FILE) throw oops('That file is too big to be a backup.');
    if (size >= 0) return { file: await fs.promises.readFile(at), path: at };
  }
  throw oops('That backup is gone.', 404);
}

/** To take away: locked with a password, unless it already is. */
export async function download(id: string, password: unknown): Promise<Buffer> {
  const { file } = await find(id);
  if (readHeader(file).header.lock === 'password') return file;
  checkPassword(password);
  const { header, packed } = await unlock(file);
  const salt = crypto.randomBytes(16);
  return seal(packed, header, await keyFrom(password, salt), salt);
}

/** From elsewhere, onto the list. It's opened when it's restored. */
export function upload(file: unknown): string {
  if (!Buffer.isBuffer(file)) throw oops('That isn’t a WalkerFlix backup.');
  readHeader(file);
  const name = nameFor(Date.now(), 'upload');
  save(name, file);
  return name;
}

/** Both copies. */
export async function remove(id: string) {
  await find(id);
  for (const dir of [HERE, second()].filter(Boolean)) await fs.promises.rm(path.join(dir, id), { force: true });
}

let restoring = false;
/** Puts everything back to how it was, after saving how it is now. Everyone has to sign in again. */
export async function restore(id: string, password?: unknown): Promise<void> {
  if (restoring) throw oops('A backup is already being restored.', 409);
  restoring = true;
  try {
    const { header, packed } = await unlock((await find(id)).file, typeof password === 'string' ? password : undefined);
    if (VERSION && isNewer(header.version, VERSION)) throw oops(`That backup is from WalkerFlix ${header.version}. Update this server first.`);
    const then = open(packed);
    // Nothing waits from here on, so no request can come in between.
    flushHistory();
    makeBackup('restore');
    const before = open(collect());
    try {
      const files = { ...then.files, [STORE]: withoutSignIns(then.files[STORE]) };
      putBack({ files });
      startAgain();
    } catch (e) {
      console.error('[backup] the restore failed, so it’s as it was:', said(e));
      putBack(before);
      startAgain();
      throw oops('It couldn’t be restored, so nothing was changed. The server’s log says why.', 500);
    }
    try {
      if (then.files[KEPT]) adoptKept(JSON.parse(then.files[KEPT]) as Kept);
    } catch (e) {
      console.error('[backup] what was kept on the server is left as it is:', said(e));
    }
    console.log(`[backup] restored ${id}, from ${new Date(header.at).toISOString()}`);
  } finally {
    restoring = false;
  }
}
/** Everything held in memory is from before. */
function startAgain() {
  forgetWatch();
  forgetHistory();
  forgetFailed();
  forgetNotices();
  reloadStore();
}

// ---- By itself ------------------------------------------------------------------------------------------

/** The first time a new version runs, before it has touched anything. Call ahead of initStore. */
export function backupBeforeUpgrade() {
  try {
    openKey();
    const was = load().version;
    if (was === VERSION) return;
    if (fs.existsSync(path.join(STORE_DIR, STORE))) makeBackup('update');
    change({ version: VERSION });
  } catch (e) {
    console.error('[backup] none made before the new version:', said(e));
  }
}

/** Each night from 3, or whenever it's next on for a computer that's off at night. */
export function startBackups() {
  const look = async () => {
    if (!load().auto || restoring || !getUsers().length) return;
    const last = Math.max(0, ...(await listIn(HERE)).filter((b) => b.kind === 'auto').map((b) => b.at));
    const age = Date.now() - last;
    const night = [3, 4, 5].includes(new Date().getHours());
    if (age < (night ? 12 : 30) * HOUR) return;
    makeBackup('auto');
  };
  const every = Number(process.env.WALKERFLIX_BACKUP_CHECK_MS) || HOUR / 6;
  setInterval(() => void look().catch(() => undefined), every).unref();
}
