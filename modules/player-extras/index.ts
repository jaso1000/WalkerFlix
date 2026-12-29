// Native extras for the player on Android phones/TVs (modules/player-extras/android - see
// PlayerExtrasModule.kt): subtitle look, frame-rate matching, decoder info. Returns null / does
// nothing on the web, iOS, or a build without the module.
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface SubtitleStyle {
  scale: number;
  color: string;
  background: string;
  edge: 'none' | 'outline' | 'shadow';
  bottom: number;
}
export interface NativeVideoInfo {
  videoMime?: string;
  videoCodecs?: string;
  width?: number;
  height?: number;
  fps?: number;
  videoBitrate?: number;
  hdr?: string;
  audioMime?: string;
  audioCodecs?: string;
  channels?: number;
  sampleRate?: number;
  displayHz?: number;
  displayWidth?: number;
  displayHeight?: number;
}
export interface FrameRateResult {
  switched: boolean;
  fps?: number;
  hz?: number;
  reason?: string;
}

const Native = requireOptionalNativeModule<{
  setSubtitleStyle(style: SubtitleStyle): Promise<number>;
  getVideoInfo(): Promise<NativeVideoInfo | null>;
  ensurePlayableAudio(lang: string | null): Promise<AudioCheck | null>;
  matchFrameRate(): Promise<FrameRateResult>;
  restoreDisplayMode(): Promise<boolean>;
  setSearchIndex(json: string): Promise<boolean>;
  takePendingTvSearch(): TvSearchEvent | null;
  addListener(event: 'onTvSearch', cb: (e: TvSearchEvent) => void): { remove(): void };
}>('PlayerExtras');

/** From the Android TV's search: the remote's search/mic key, a query, or a WalkerFlix result picked. */
export type TvSearchEvent = { kind: 'voice' } | { kind: 'query'; query: string } | { kind: 'open'; path: string };
export interface SearchIndexItem {
  type: 'movie' | 'tv';
  id: number;
  title: string;
  year?: string;
  poster?: string;
  note?: string;
}

/** What `ensurePlayableAudio` found: audio tracks in the file, how many this device can play, and the one now on. */
export interface AudioCheck {
  tracks: number;
  supported: number;
  changed: boolean;
  selectedMime?: string | null;
}
export const hasPlayerExtras = !!Native;
export const ensurePlayableAudio = (lang: string | null) => Native?.ensurePlayableAudio(lang).catch(() => null) ?? Promise.resolve(null);
export const setSubtitleStyle = (s: SubtitleStyle) => Native?.setSubtitleStyle(s).catch(() => 0) ?? Promise.resolve(0);
export const getVideoInfo = () => Native?.getVideoInfo().catch(() => null) ?? Promise.resolve(null);
export const matchFrameRate = (): Promise<FrameRateResult | null> => Native?.matchFrameRate().catch((): FrameRateResult => ({ switched: false, reason: 'failed' })) ?? Promise.resolve(null);
export const restoreDisplayMode = () => Native?.restoreDisplayMode().catch(() => false) ?? Promise.resolve(false);

// Android TV system search: the titles it can find in WalkerFlix (TitleSearchProvider.kt).
export const setSearchIndex = (items: SearchIndexItem[]) => Native?.setSearchIndex(JSON.stringify(items)).catch(() => false) ?? Promise.resolve(false);
export function onTvSearch(cb: (e: TvSearchEvent) => void): () => void {
  if (!Native) return () => {};
  const pending = Native.takePendingTvSearch?.();
  if (pending) setTimeout(() => cb(pending), 0);
  const sub = Native.addListener('onTvSearch', cb);
  return () => sub.remove();
}
