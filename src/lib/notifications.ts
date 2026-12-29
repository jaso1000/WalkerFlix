// Settings > Notifications in a browser: signs it up for Web Push with this server (server/src/notices.ts).
import { Platform } from 'react-native';
import { apiFetch } from './backendApi';

export interface NoticePrefs {
  episodes: boolean;
  seasons: boolean;
  home: boolean;
  cinema: boolean;
}
/** 'ok', or why not: 'install' (an iPhone or iPad before it's on the Home Screen), 'http' (not a secure address) or 'old'. */
export const noticeSupport = (): 'ok' | 'install' | 'http' | 'old' => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'old';
  if (!window.isSecureContext) return 'http';
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ok';
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return apple && !window.matchMedia('(display-mode: standalone)').matches ? 'install' : 'old';
};

const SCOPE = '/push/';
const registration = async () => {
  const r = await navigator.serviceWorker.getRegistration(SCOPE);
  // Without one of its own it answers with the page's.
  return r && new URL(r.scope).pathname === SCOPE ? r : undefined;
};
const subscription = async () => (await (await registration())?.pushManager.getSubscription()) ?? undefined;

export const getNotices = (profileId: string) => apiFetch<{ prefs: NoticePrefs; key: string }>(`/api/notices/${profileId}`);
export const saveNotices = (profileId: string, prefs: NoticePrefs, region: string) => apiFetch<{ prefs: NoticePrefs }>(`/api/notices/${profileId}`, { method: 'PUT', body: { prefs, region } });

export async function noticesOn(profileId: string): Promise<boolean> {
  if (noticeSupport() !== 'ok' || Notification.permission !== 'granted') return false;
  const s = await subscription();
  return !!s && (await apiFetch<{ on: boolean }>(`/api/notices/${profileId}/browser`, { method: 'POST', body: { endpoint: s.endpoint } })).on;
}

const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const encoded = (b: ArrayBuffer | null | undefined) => (b ? btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');

/** Straight from the press: Safari only asks then. */
export async function turnOn(profileId: string, key: string): Promise<void> {
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') throw new Error(answer === 'denied' ? 'Notifications are blocked for WalkerFlix. Allow them in this browser’s settings for the site, then try again.' : 'Notifications weren’t allowed.');
  const r = (await registration()) ?? (await navigator.serviceWorker.register('/notification-sw.js', { scope: SCOPE }));
  for (let i = 0; !r.active && i < 100; i++) await new Promise((done) => setTimeout(done, 100));
  let s = await r.pushManager.getSubscription();
  // Signed up with another server's key: this one couldn't send to it.
  if (s && encoded(s.options.applicationServerKey) !== key) {
    await s.unsubscribe();
    s = null;
  }
  s ??= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }).catch(() => {
    throw new Error('This browser couldn’t sign up for notifications. Some, like Brave, have them off until you turn them on in their settings.');
  });
  await apiFetch(`/api/notices/${profileId}/browser`, { method: 'PUT', body: { subscription: s.toJSON() } });
}

/** For this profile. Others that use this browser keep theirs. */
export async function turnOff(profileId: string): Promise<void> {
  const s = await subscription();
  if (s) await apiFetch(`/api/notices/${profileId}/browser/off`, { method: 'POST', body: { endpoint: s.endpoint } });
}
export async function sendTest(profileId: string): Promise<void> {
  await apiFetch(`/api/notices/${profileId}/test`, { method: 'POST', body: { endpoint: (await subscription())?.endpoint } });
}

/** A notification pressed while WalkerFlix is open: it goes there. */
export function onNoticePressed(open: (url: string) => void): () => void {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.serviceWorker) return () => undefined;
  const f = (e: MessageEvent) => {
    const url: unknown = e.data?.wfOpen;
    if (typeof url === 'string' && /^\/(?!\/)/.test(url)) open(url);
  };
  navigator.serviceWorker.addEventListener('message', f);
  return () => navigator.serviceWorker.removeEventListener('message', f);
}
