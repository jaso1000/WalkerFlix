// Whether this device is on mobile data, for the profile's separate limits there.
// Chrome on Android says. Safari and Firefox don't, so on those phones and tablets anywhere but the home
// network counts (the server knows by the address). Computers never do.
import { apiFetch } from './backendApi';
import { usesServer } from './serverMode';

const nav = () => (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { connection?: { type?: string } }));
const handheld = () => {
  const n = nav();
  return !!n && (/Android|iPhone|iPad|iPod/.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1));
};
/** 'network': it says. 'away': worked out from where it is. 'never': a computer. */
export const mobileBy = (): 'network' | 'away' | 'never' => (!handheld() ? 'never' : nav()?.connection?.type ? 'network' : 'away');

export async function onMobileData(): Promise<boolean> {
  const by = mobileBy();
  if (by === 'network') return nav()!.connection!.type === 'cellular';
  if (by === 'never' || !usesServer()) return false;
  try {
    const r = await Promise.race([apiFetch<{ home?: boolean }>('/api/where'), new Promise<null>((done) => setTimeout(() => done(null), 3000))]);
    return r?.home === false;
  } catch {
    return false;
  }
}
