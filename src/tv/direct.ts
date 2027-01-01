// A Samsung or LG TV's own player. Given the file just as it is, the TV does the rest itself, as it would for Plex:
// HDR, Dolby Vision where it can, and Dolby Digital Plus (with Atmos) on to a soundbar or receiver. It's still the
// <video> on our page, so everything drawn over it is ours.
//
// Anything it can't be given goes the usual way (/play on the server, feed.ts here). That still sends the picture
// and Dolby sound untouched if the TV takes them.
import { apiFetch } from '../lib/backendApi';
import type { Probe, ServerAudio } from '../components/player/types';
import { tvKind, tvShows4k, tvShowsDolbyVision } from './tv';

const OWN_PLAYER = tvKind === 'samsung' || tvKind === 'lg';
const FILES = /\.(mkv|mp4|m4v|ts)$/i;
/** Neither make has TrueHD in its apps, and Samsung no DTS. */
const SOUNDS = new Set(['aac', 'mp3', 'ac3', 'eac3']);

export function playsDirect(fileName: string, probe: Probe | null, audio: number): boolean {
  const v = probe?.video;
  if (!OWN_PLAYER || !v || !FILES.test(fileName) || !SOUNDS.has(probe.audio[audio]?.codec ?? '')) return false;
  if (v.codec !== 'h264' && !(v.codec === 'hevc' && v.profile && (!v.dolbyOnly || tvShowsDolbyVision()))) return false;
  return Math.max(v.height ?? 0, ((v.width ?? 0) * 9) / 16) <= 1200 || tvShows4k();
}

/** Its address, with no sign-in needed: the TV's player asks for it by itself, not as part of this page. */
export const directAddress = (services: string, path: string) => apiFetch<{ token: string; url: string }>(`/api/stream/${services}/direct`, { method: 'POST', body: { path } });
/** Its subtitles, read out beside it: a TV's own player doesn't show the ones inside. They arrive as with any film (useSubtitleWords). */
export const directWords = (services: string, path: string, sub: number, sid: string, start: number) => apiFetch<{ from: number }>(`/api/stream/${services}/words`, { method: 'POST', body: { path, sub, sid, start } });
export const endDirect = (services: string, token: string) => void apiFetch(`/api/stream/${services}/cast/${token}`, { method: 'DELETE' }).catch(() => undefined);

/**
 * Turns on one of the file's sound tracks. False if that can't be done. A TV may leave out ones it can't play, and
 * then there's no telling which is which, so only the one it starts with by itself is sure.
 */
export function pickTrack(v: HTMLVideoElement, audio: number, all: ServerAudio[]): boolean {
  const tracks = (v as HTMLVideoElement & { audioTracks?: { length: number; [i: number]: { enabled: boolean } } }).audioTracks;
  if (!tracks || tracks.length !== all.length) return audio === 0 && SOUNDS.has(all[0]?.codec) && !all.some((a, i) => i > 0 && a.default);
  for (let i = 0; i < tracks.length; i++) if (tracks[i].enabled !== (i === audio)) tracks[i].enabled = i === audio;
  return true;
}

/** Films often carry TrueHD or DTS with plain Dolby beside it. A TV takes the second as it is, so that's the better one here. */
export function betterTrack(tracks: ServerAudio[], at: number): number {
  const a = tracks[at];
  if (!OWN_PLAYER || !a || !/^(truehd|dts)/.test(a.codec)) return at;
  const side = tracks.findIndex((t) => /^e?ac3$/.test(t.codec) && t.language === a.language && (t.channels ?? 0) > 2 && !/comment|descri/i.test(t.title ?? ''));
  return side >= 0 ? side : at;
}
