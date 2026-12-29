// Settings > Playback & Quality: quality limits, subtitles, languages, auto-play. They belong to the
// profile and follow it onto every device (saved on the server; kept on the device without one).
// The player's gear menu reads and writes the same ones.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { apiFetch } from './backendApi';
import { usesServer } from './serverMode';

export interface PlayerPrefs {
  subSize: 'xsmall' | 'small' | 'normal' | 'large' | 'huge';
  subColor: 'white' | 'yellow';
  subLook: 'outline' | 'shadow' | 'box';
  subPos: 'bottom' | 'raised';
  /** TV: switch the display to the video's frame rate. Off unless asked for: most TVs go black each time. */
  fitFps: boolean;
  /** Start the next episode by itself, this many seconds after Up next appears. */
  autoPlay: boolean;
  nextAfter: number;
  /** "Are you still watching?" after this many episodes with nobody touching anything. 0 = never. */
  stillAfter: number;
  /** Play passes over releases without sound in this language; 'any' = don't check. */
  needAudio: string;
  /** Never auto-pick above this height; 0 = whatever the screen supports. */
  maxHeight: number;
  /** Skip releases above this average bitrate when auto-picking; 0 = no limit. */
  maxMbps: number;
  /** The same two on mobile data; -1 = as on Wi-Fi. */
  cellHeight: number;
  cellMbps: number;
}
export const NEXT_AFTER = [5, 10, 15, 20, 30].map((value) => ({ value, label: `${value} seconds` }));
export const STILL_AFTER = [...[1, 2, 3, 4, 5, 6, 8, 10].map((value) => ({ value, label: `After ${value} episode${value > 1 ? 's' : ''}` })), { value: 0, label: 'Never' }];
const PLAYER_KEY = 'walkerplay_player_prefs';
export const DEFAULT_PLAYER_PREFS: PlayerPrefs = { subSize: 'normal', subColor: 'white', subLook: 'outline', subPos: 'bottom', fitFps: false, autoPlay: true, nextAfter: 10, stillAfter: 3, needAudio: 'en', maxHeight: 0, maxMbps: 0, cellHeight: -1, cellMbps: -1 };
export const SUB_SCALE: Record<PlayerPrefs['subSize'], number> = { xsmall: 0.6, small: 0.8, normal: 1, large: 1.3, huge: 1.6 };
export const SUB_COLOR: Record<PlayerPrefs['subColor'], string> = { white: '#FFFFFF', yellow: '#FFE14D' };
export const PREF_LABEL: Record<string, string> = {
  xsmall: 'Extra small', small: 'Small', normal: 'Normal', large: 'Large', huge: 'Huge', white: 'White', yellow: 'Yellow',
  outline: 'Outline', shadow: 'Shadow', box: 'Dark box', bottom: 'Bottom', raised: 'Higher up',
};
export const SUB_OPTIONS = {
  subSize: ['xsmall', 'small', 'normal', 'large', 'huge'],
  subColor: ['white', 'yellow'],
  subLook: ['outline', 'shadow', 'box'],
  subPos: ['bottom', 'raised'],
} as const;

// What's stored for a profile. Anything missing uses its default.
type Saved = Partial<PlayerPrefs> & {
  /** English unless another was picked */
  audioLang?: string;
  /** 'off', 'forced' (foreign parts only) or a language code; English to begin with */
  subs?: string;
};

const localKey = (id: string) => `walkerplay_player_prefs_${id}`;
export const readJson = async <T,>(key: string): Promise<T | null> => {
  try {
    return JSON.parse((await AsyncStorage.getItem(key)) ?? 'null') as T | null;
  } catch {
    return null;
  }
};

// What this device had before these settings moved to the profile: a profile's starting point, once.
const TRACK_KEY = 'walkerplay_track_prefs';
const LIMITS_KEY = 'walkerplay_playback_prefs';
let old: Saved | null = null;
async function deviceOld() {
  if (old) return old;
  const track = await readJson<{ audioLang?: string; subLang?: string | null }>(TRACK_KEY);
  const limits = await readJson<{ maxHeight?: number | null; maxMbps?: number | null }>(LIMITS_KEY);
  const prefs: Saved = { ...(await readJson<Partial<PlayerPrefs>>(PLAYER_KEY)), maxHeight: limits?.maxHeight ?? 0, maxMbps: limits?.maxMbps ?? 0 };
  if (track?.audioLang) prefs.audioLang = track.audioLang;
  if (track && 'subLang' in track) prefs.subs = track.subLang === null ? 'off' : track.subLang || 'eng';
  return (old = prefs);
}

let profileId: string | null = null;
let saved: Saved = {};
let onServer = false; // this profile has settings saved, so only changes need sending
let edits = 0;
let ready: Promise<void> = Promise.resolve();
let writes: Promise<unknown> = Promise.resolve();
let gotProfile: () => void = () => {};
const haveProfile = new Promise<void>((r) => (gotProfile = r));
const listeners = new Set<(p: PlayerPrefs) => void>();
const current = (): PlayerPrefs => {
  const out = { ...DEFAULT_PLAYER_PREFS };
  (Object.keys(out) as (keyof PlayerPrefs)[]).forEach((k) => {
    if (saved[k] !== undefined) (out as Record<string, unknown>)[k] = saved[k];
  });
  return out;
};
const tell = () => {
  const now = current();
  listeners.forEach((l) => l(now));
};

/** Reads the profile's settings again (another device may have changed them). */
export function refreshPlayerPrefs(): Promise<void> {
  ready = (async () => {
    const device = await deviceOld();
    const id = profileId;
    if (!id) return;
    await writes; // our own changes first, or this would read the settings from before them
    const at = edits;
    let next: Saved | null = null;
    try {
      next = usesServer() ? (await apiFetch<{ prefs: Saved | null }>(`/api/player-prefs/${id}`)).prefs : await readJson<Saved>(localKey(id));
    } catch {
      return; // keep what we have
    }
    if (id !== profileId || at !== edits) return;
    onServer = !!next;
    saved = next ?? { ...device };
    tell();
  })().catch(() => undefined);
  return ready;
}

/** ProfilesContext says who's watching. */
export function setPrefsProfile(id: string) {
  if (id !== profileId) {
    profileId = id;
    saved = {};
    onServer = false;
  }
  void refreshPlayerPrefs();
  gotProfile();
}

/** Who's watching, once that's known. */
export const prefsProfile = async () => {
  await Promise.race([haveProfile, new Promise((r) => setTimeout(r, 5000))]);
  return profileId;
};

function change(patch: Saved) {
  saved = { ...saved, ...patch };
  edits++;
  tell();
  const id = profileId;
  if (!id) return;
  const all = saved;
  writes = writes.then(async () => {
    try {
      if (!usesServer()) return await AsyncStorage.setItem(localKey(id), JSON.stringify(all));
      // The first save for a profile sends everything, so it's the same everywhere from then on.
      await apiFetch(`/api/player-prefs/${id}`, { method: 'PUT', body: onServer && id === profileId ? patch : all });
      if (id === profileId) onServer = true;
    } catch (e) {
      console.warn('Could not save player settings', e);
    }
  });
}

export function usePlayerPrefs(): [PlayerPrefs, (p: Partial<PlayerPrefs>) => void] {
  const [prefs, setPrefs] = useState<PlayerPrefs>(current);
  useEffect(() => {
    listeners.add(setPrefs);
    void refreshPlayerPrefs();
    return () => void listeners.delete(setPrefs);
  }, []);
  return [prefs, change];
}
export const getPlayerPrefs = async () => {
  await refreshPlayerPrefs();
  return current();
};

// Audio/subtitle languages: remembered from what you last picked in the player, or set here.
export interface TrackPrefs {
  audioLang?: string;
  /** null = subtitles off; undefined = only forced ones (foreign-language parts) */
  subLang?: string | null;
}
export const getTrackPrefs = async (): Promise<TrackPrefs> => {
  // Opened straight on the player or Settings: wait to hear who's watching, or their choice would be missed.
  await Promise.race([haveProfile, new Promise((r) => setTimeout(r, 5000))]);
  await ready;
  const subs = saved.subs ?? 'en';
  return { audioLang: saved.audioLang ?? 'en', ...(subs === 'forced' ? {} : { subLang: subs === 'off' ? null : subs }) };
};
export const saveTrackPrefs = async (p: TrackPrefs) => {
  await ready;
  const patch: Saved = {};
  if (p.audioLang) patch.audioLang = p.audioLang;
  if ('subLang' in p) patch.subs = p.subLang === null ? 'off' : p.subLang === undefined ? 'forced' : p.subLang || 'eng';
  if (Object.keys(patch).length) change(patch);
};

// Files say 'eng', phones' track lists often 'en' - treat them as the same language.
const TWO: Record<string, string> = {
  eng: 'en', spa: 'es', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', ita: 'it', por: 'pt', dut: 'nl', nld: 'nl',
  jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh', rus: 'ru', swe: 'sv', nor: 'no', nob: 'no', dan: 'da', fin: 'fi',
  pol: 'pl', ara: 'ar', hin: 'hi', tur: 'tr', gre: 'el', ell: 'el', heb: 'he', mao: 'mi', mri: 'mi',
};
export const sameLang = (a?: string | null, b?: string | null) => {
  if (!a || !b) return false;
  const n = (x: string) => {
    const l = x.toLowerCase().split(/[-_]/)[0];
    return TWO[l] ?? l;
  };
  return n(a) === n(b);
};

/** Settings > Audio language (native data/Prefs.kt has the same list). */
export const AUDIO_LANGS = 'en ar zh cs da nl fi fr de el he hi hu id it ja ko no pl pt ro ru es sv th tr uk vi'.split(' ');

// 'eng' -> 'English'
let langNames: Intl.DisplayNames | null = null;
export function language(code?: string): string {
  if (!code || code === 'und') return '';
  try {
    langNames ??= new Intl.DisplayNames(['en'], { type: 'language' });
    return langNames.of(code) ?? code;
  } catch {
    return code.toUpperCase();
  }
}
