// Updating the Windows server from Settings > Admin. (Docker has its own way: pull the new image.)
//
// The server runs as an account that can't change its own program files, so it doesn't do the updating: it
// starts a scheduled task the installer made, and windows/update.ps1 downloads the newest release from GitHub,
// checks it and installs it. This only says what's new, and passes on how that's going.
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { watchingList } from './history';
import { STORE_DIR, writeFileAtomic } from './store';

/** Set by the installer: where update.ps1 is, and says how it's going. Not set anywhere else. */
const DIR = process.env.WALKERFLIX_UPDATE_DIR;
const SOURCE = process.env.WALKERFLIX_UPDATE_SOURCE || 'https://api.github.com/repos/jaso1000/WalkerFlix/releases/latest';
const TASK = 'WalkerFlix Server Update';
const SETUP = 'WalkerFlix-Server-Setup.exe';
const MINUTE = 60_000;
const SETTINGS = path.join(STORE_DIR, 'update.json');

export const VERSION = ((): string => {
  try {
    return String(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version);
  } catch {
    return '';
  }
})();

/** "v0.3.80" is newer than "0.3.79". */
export function isNewer(tag: string, than: string): boolean {
  const parts = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim())?.slice(1).map(Number);
  const a = parts(tag);
  const b = parts(than);
  if (!a || !b) return false;
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}

let newest: string | undefined;
let lookedAt = 0;
let wrong: string | undefined;
/** Asks GitHub, unless it was asked a moment ago. */
export async function look(every = MINUTE): Promise<void> {
  if (!DIR || Date.now() - lookedAt < every) return;
  lookedAt = Date.now();
  try {
    const res = await fetch(SOURCE, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'WalkerFlix' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(res.status === 403 || res.status === 429 ? 'GitHub is busy. Try again in an hour.' : `GitHub didn’t answer (${res.status}).`);
    const r = (await res.json()) as { tag_name?: string; assets?: { name: string }[] };
    // A release is there a few minutes before its installer is.
    newest = r.assets?.some((a) => a.name === SETUP) && isNewer(r.tag_name ?? '', VERSION) ? r.tag_name!.replace(/^v/, '') : undefined;
    wrong = undefined;
  } catch (e) {
    wrong = e instanceof Error && e.message.startsWith('GitHub') ? e.message : 'Couldn’t reach GitHub.';
  }
}

interface Going { state: 'downloading' | 'installing' | 'done' | 'failed'; version?: string; why?: string }
/** What update.ps1 last said. */
function going(): Going | undefined {
  try {
    const file = path.join(DIR!, 'status.json');
    const s = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '')) as Going;
    const quiet = Date.now() - fs.statSync(file).mtimeMs;
    if ((s.state === 'downloading' || s.state === 'installing') && quiet > 30 * MINUTE) return { ...s, state: 'failed', why: 'The update stopped part way.' };
    return s;
  } catch {
    return undefined;
  }
}
const busy = (g = going()) => started > Date.now() - MINUTE || g?.state === 'downloading' || g?.state === 'installing';

function auto(): boolean {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS, 'utf8')).auto === true;
  } catch {
    return false;
  }
}
export const setAuto = (on: boolean) => writeFileAtomic(SETTINGS, JSON.stringify({ auto: on }));

/** For the Admin page. Undefined where this isn't how it's updated. */
export function updateState() {
  if (!DIR) return undefined;
  const g = going();
  return { version: VERSION, newest, auto: auto(), busy: busy(g), step: busy(g) ? g?.state : undefined, failed: g?.state === 'failed' && !busy(g) ? g.why : undefined, wrong };
}

let started = 0;
/** Starts it. The server stops for a minute part way through. */
export async function update(): Promise<void> {
  if (!DIR) throw Object.assign(new Error('This server isn’t updated from here.'), { status: 404 });
  if (busy()) return;
  started = Date.now();
  await new Promise<void>((ok, no) =>
    execFile('schtasks.exe', ['/run', '/tn', TASK], { windowsHide: true }, (e, _out, err) => {
      if (!e) return ok();
      started = 0;
      console.error('[update]', err.trim() || e.message);
      no(Object.assign(new Error('The updater couldn’t be started. Install the new version by hand.'), { status: 500 }));
    })
  );
  console.log(`[update] from ${VERSION} to ${newest ?? 'the newest'}`);
}

/** Looks twice a day, and when it's to update by itself does so at night with nobody watching. */
export function startUpdates() {
  if (!DIR) return;
  void look();
  setInterval(() => {
    void look(12 * 60 * MINUTE);
    const hour = new Date().getHours();
    if (!newest || hour < 3 || hour > 4 || !auto() || busy() || watchingList(false).length) return;
    const g = going();
    if (g?.state === 'failed' && g.version === newest) return; // that one doesn't work here
    void update().catch(() => undefined);
  }, 10 * MINUTE).unref();
}
