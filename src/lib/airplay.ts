// AirPlay from the web app: Safari on iPhones, iPads and Macs, to an Apple TV or a TV that has it. The TV
// fetches the film from the server by itself, so it needs an address of its own that needs no sign-in, the
// same as a Chromecast's (server/src/castStore.ts). What the page normally plays is handed to the browser
// piece by piece, which a TV can't follow. So the player changes to that address, then Apple's list of TVs
// opens. There's nothing like it for Android: Apple has no way for its apps to send to AirPlay.
import { Platform } from 'react-native';
import { apiFetch } from './backendApi';

type AppleVideo = HTMLVideoElement & { webkitShowPlaybackTargetPicker?: () => void; webkitCurrentPlaybackTargetIsWireless?: boolean };
const WIRELESS = 'webkitcurrentplaybacktargetiswirelesschanged';

export const airPlayHere = () => Platform.OS === 'web' && typeof window !== 'undefined' && 'WebKitPlaybackTargetAvailabilityEvent' in window;
export const onTv = (v: HTMLVideoElement | null) => !!(v as AppleVideo | null)?.webkitCurrentPlaybackTargetIsWireless;
/** Apple's list of TVs. Only opens during a tap. */
export const showTvs = (v: HTMLVideoElement) => (v as AppleVideo).webkitShowPlaybackTargetPicker?.();
export function watchTv(v: HTMLVideoElement, changed: (on: boolean) => void): () => void {
  const f = () => changed(onTv(v));
  v.addEventListener(WIRELESS, f);
  return () => v.removeEventListener(WIRELESS, f);
}

export interface AirAddress { token: string; url: string }
/** Asked for before it's needed: the list of TVs has to open in the tap itself, with no waiting first. */
export const airAddress = (services: string, path: string) => apiFetch<AirAddress>(`/api/stream/${services}/cast`, { method: 'POST', body: { path, air: true } });
export const endAir = (services: string, a: AirAddress) => void apiFetch(`/api/stream/${services}/cast/${a.token}`, { method: 'DELETE' }).catch(() => undefined);

/** Still on the TV when the last one ended, so the next one goes there too. */
let carry = false;
export const carriesOn = () => carry;
export const setCarry = (on: boolean) => {
  carry = on;
};
