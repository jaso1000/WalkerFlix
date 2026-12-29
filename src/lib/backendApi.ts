// Thin JSON-fetch helper for calls to this app's own Node backend (server/).
// On web it's always same-origin (the backend serves the web build itself)
// and sends the session cookie. In native server mode (src/lib/serverMode.ts)
// it goes to the configured server URL with the stored session as a Bearer
// header, and a 401 there sends the app back to the login form. Only ever
// reached from `usesServer()` code paths - standalone native never calls it.
import { Platform } from 'react-native';
import { reportSessionExpired, serverAuthHeaders, serverUrl } from './serverMode';

/** Whether this device knows it's locked to a profile. When the admin locks it from afar, the app has to start again as that profile. */
let locked = false;
export const knownLocked = (on: boolean) => void (locked = on);

/** What the admin set for this device (server/src/limits.ts), used instead of its own settings: "height,Mbps,mobile height,mobile Mbps". */
const read = (l: number[]) => ({ maxHeight: l[0], maxMbps: l[1], onMobile: { height: !!l[2], mbps: !!l[3] } });
let setText = '0,0,0,0';
let set = read([0, 0, 0, 0]);
const watchers = new Set<() => void>();
export const adminLimits = () => set;
export const onAdminLimits = (f: () => void) => (watchers.add(f), () => void watchers.delete(f));

export async function apiFetch<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(serverUrl(path), {
    method: options.method ?? 'GET',
    // Native authenticates with the Bearer header only - not React Native's
    // own cookie jar, which would otherwise pick up the login's cookie.
    credentials: Platform.OS === 'web' ? 'include' : 'omit',
    headers: {
      ...serverAuthHeaders(),
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const told = res.headers?.get('x-walkerflix-limits');
  if (told && told !== setText && /^\d+(,\d+){3}$/.test(told)) {
    setText = told;
    set = read(told.split(',').map(Number));
    watchers.forEach((f) => f());
  }
  if (!res.ok) {
    // Only the server's own session check marks a 401 with WWW-Authenticate (server/src/auth.ts) -
    // other 401s, like change-password's wrong current password, aren't a lost session.
    if (res.status === 401 && res.headers.get('www-authenticate')) reportSessionExpired();
    if (res.status === 403 && !locked && Platform.OS === 'web' && res.headers.get('x-walkerflix-locked')) window.location.assign('/');
    const body = await res.json().catch(() => ({}));
    // A tunnel swaps the server's own message for its page, so a 502 often comes without one.
    const down = res.status >= 502 && res.status <= 530;
    throw Object.assign(new Error(body.error ?? (down ? 'Couldn’t reach the server. Try again in a moment.' : `Request to ${path} failed: ${res.status}`)), { status: res.status });
  }
  const text = await res.text();
  return text ? (JSON.parse(text) as T) : (undefined as T);
}
