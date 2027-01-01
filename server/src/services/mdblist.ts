// MDBList (mdblist.com): one free key for the scores of IMDb, Rotten Tomatoes (critics and audience) and Metacritic.
import { createHash } from 'crypto';

const ORIGIN = process.env.WALKERFLIX_MDBLIST_ORIGIN || 'https://api.mdblist.com';
/** Used up for now: it says when to come back. */
export class MdblistBusy extends Error {}
const wait = new Map<string, number>();

export async function mdblist<T>(apiKey: string, path: string): Promise<T> {
  const who = createHash('sha256').update(apiKey).digest('base64');
  if ((wait.get(who) ?? 0) > Date.now()) throw new MdblistBusy('MDBList’s limit for now has been reached.');
  const res = await fetch(`${ORIGIN}${path}?${new URLSearchParams({ apikey: apiKey })}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 429) {
    wait.set(who, Date.now() + Math.min(24 * 3600, Number(res.headers.get('retry-after')) || 300) * 1000);
    throw new MdblistBusy('MDBList’s limit for now has been reached.');
  }
  // It doesn't know the title.
  if (res.status === 404) return {} as T;
  if (res.status === 401 || res.status === 403) throw new Error('MDBList refused the key.');
  if (!res.ok) throw new Error(`MDBList answered ${res.status}.`);
  return (await res.json()) as T;
}
