// How the player says things: times, tracks and qualities.
import { isTv } from '../../tv/tv';
import { language } from '../../lib/subtitlePrefs';
import type { Quality, ServerAudio, ServerSub } from './types';

export function clock(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export const endsAt = (secondsLeft: number) => new Date(Date.now() + secondsLeft * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** A subtitle or sound delay: "+0.25 s". */
export const signed = (s: number) => `${s > 0 ? '+' : s < 0 ? '−' : ''}${Math.abs(s).toFixed(2).replace(/\.?0+$/, '')} s`;

export const CODEC_V: Record<string, string> = { h264: 'H.264', hevc: 'HEVC', av1: 'AV1', vp9: 'VP9', mpeg2video: 'MPEG-2' };
export const CODEC: Record<string, string> = { truehd: 'TrueHD', eac3: 'DD+', ac3: 'Dolby Digital', dts: 'DTS', aac: 'AAC', flac: 'FLAC', opus: 'Opus', mp3: 'MP3' };
export const CHANNELS: Record<number, string> = { 1: 'Mono', 2: 'Stereo', 6: '5.1', 7: '6.1', 8: '7.1' };
export const serverAudioLabel = (a: ServerAudio) =>
  [language(a.language) || `Track ${a.index + 1}`, [CODEC[a.codec] ?? a.codec.toUpperCase(), a.channels ? CHANNELS[a.channels] ?? `${a.channels}ch` : ''].filter(Boolean).join(' '), a.title]
    .filter(Boolean)
    .join(' · ');

export const subLabel = (t: ServerSub) =>
  [language(t.language) || `Track ${t.index + 1}`, t.forced ? 'Forced' : '', t.title && !/forced/i.test(t.title) ? t.title : '', t.image ? 'image, burned in' : '']
    .filter(Boolean)
    .join(' · ');

// Wi-Fi/Ethernet (browsers that say - Android Chrome does): Auto keeps the original file.
export function onFastNetwork(): boolean {
  if (isTv) return true;
  const c = typeof navigator !== 'undefined' ? (navigator as Navigator & { connection?: { type?: string } }).connection : undefined;
  return c?.type === 'wifi' || c?.type === 'ethernet';
}
export const QUALITY_LABEL: Record<Quality, string> = { auto: 'Auto', original: 'Original', '1080': '1080p', '720': '720p' };
export const QUALITY_LONG: Record<Quality, string> = {
  auto: onFastNetwork() ? 'Auto (original on Wi-Fi)' : 'Auto (shrinks big remuxes)',
  original: 'Original (full quality - needs a fast connection)',
  '1080': '1080p · 8 Mbit/s',
  '720': '720p · 4 Mbit/s',
};
