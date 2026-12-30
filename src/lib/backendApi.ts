// JSON calls to WalkerFlix's own server (server/), which also serves this app, so always the same address.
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
  const res = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const told = res.headers?.get('x-walkerflix-limits');
  if (told && told !== setText && /^\d+(,\d+){3}$/.test(told)) {
    setText = told;
    set = read(told.split(',').map(Number));
    watchers.forEach((f) => f());
  }
  if (!res.ok) {
    if (res.status === 403 && !locked && res.headers.get('x-walkerflix-locked')) window.location.assign('/');
    const body = await res.json().catch(() => ({}));
    // A tunnel swaps the server's own message for its page, so a 502 often comes without one.
    const down = res.status >= 502 && res.status <= 530;
    throw Object.assign(new Error(body.error ?? (down ? 'Couldn’t reach the server. Try again in a moment.' : `Request to ${path} failed: ${res.status}`)), { status: res.status });
  }
  const text = await res.text();
  return text ? (JSON.parse(text) as T) : (undefined as T);
}
