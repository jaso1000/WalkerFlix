// Releases that didn't work (missing pieces, a password, no video inside...), so Play passes over
// them and Choose release can say which ones have been tried. Kept per account: its profiles share
// the same Usenet provider, and what's missing for one is missing for all.
import fs from 'fs';
import path from 'path';
import { openFromDisk, sealForDisk, STORE_DIR, writeFileAtomic } from './store';

export interface Failed {
  reason: string;
  at: number;
  /** Only took too long, which may have been a slow moment: forgotten after a day. */
  slow?: boolean;
  /** Stopped while playing, so importing fine doesn't clear it. */
  playing?: boolean;
  /** Plays fine, but has no sound in this language: only passed over by those who want it. */
  lang?: string;
}
export type EpisodeRef = { season: number; episode: number };
type Release = { title: string; size: number };

const DAY = 86_400_000;
const KEEP = 60 * DAY;
const MAX = 3000;
const FILE = () => path.join(STORE_DIR, 'failed-releases.enc.json');
let all: Record<string, Record<string, Failed>> | null = null;

function load() {
  if (all) return all;
  try {
    all = fs.existsSync(FILE()) ? (JSON.parse(openFromDisk(fs.readFileSync(FILE(), 'utf8'))) as typeof all & object) : {};
  } catch {
    console.error('[play] failed-releases file unreadable, starting afresh');
    all = {};
  }
  return all;
}
/** The file is another one now (backup.ts). */
export const forgetFailed = () => void (all = null);
const save = () => writeFileAtomic(FILE(), sealForDisk(JSON.stringify(load())));

/** The same title and size is the same upload, whichever indexer lists it (src/lib/stream.ts has the same key). */
export const releaseKey = (r: Release) => `${r.title.toLowerCase()}|${Math.round(r.size / 1e6)}`;
const packKey = (r: Release, e: EpisodeRef) => `${releaseKey(r)}|s${e.season}e${e.episode}`;

/** Everything that failed lately, by key. */
export function failedReleases(userId: string): Record<string, Failed> {
  const now = Date.now();
  return Object.fromEntries(Object.entries(load()[userId] ?? {}).filter(([, f]) => now - f.at < (f.slow ? DAY : KEEP)));
}

export function failedOf(map: Record<string, Failed>, r: Release, episode?: EpisodeRef): Failed | undefined {
  return map[releaseKey(r)] ?? (episode ? map[packKey(r, episode)] : undefined);
}

/** `episode`: it only lacks that one, so the rest of the season pack is still fine. */
export function markFailed(userId: string, r: Release, f: Omit<Failed, 'at'>, episode?: EpisodeRef) {
  const kept = Object.entries({ ...failedReleases(userId), [episode ? packKey(r, episode) : releaseKey(r)]: { ...f, at: Date.now() } });
  load()[userId] = Object.fromEntries(kept.sort((a, b) => b[1].at - a[1].at).slice(0, MAX));
  save();
}

/** It imported after all. */
export function clearFailed(userId: string, r: Release, episode?: EpisodeRef) {
  const mine = load()[userId];
  if (!mine) return;
  const keys = [releaseKey(r), ...(episode ? [packKey(r, episode)] : [])].filter((k) => mine[k] && !mine[k].playing && !mine[k].lang);
  if (!keys.length) return;
  keys.forEach((k) => delete mine[k]);
  save();
}

export function deleteFailedUser(userId: string) {
  if (!load()[userId]) return;
  delete load()[userId];
  save();
}
