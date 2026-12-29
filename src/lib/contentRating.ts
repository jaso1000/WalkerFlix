// Kids profiles: hide anything rated above the profile's limit. Every title's certificate comes from
// TMDB (your own region's first, as M in Australia is often PG-13 in the US), turned into a minimum age and cached
// on the device. src/api/tmdb.ts runs every list through `filterForProfile` and refuses to open a
// title page that's over the limit, so Discover, search, recommendations and cast pages all follow
// it without each screen knowing. Unknown ratings are only let through for kids/family/animation.
// It's a household lock, not security: the server doesn't enforce it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getDefaultRegion } from './preferences';

export type KidsLevel = 'little' | 'older' | 'preteens' | 'teens';
export const KIDS_LEVELS: { value: KidsLevel; label: string; detail: string; maxAge: number }[] = [
  { value: 'little', label: 'Little kids', detail: 'G, TV-Y, TV-G', maxAge: 6 },
  { value: 'older', label: 'Older kids', detail: 'Up to PG, TV-Y7, TV-PG', maxAge: 9 },
  { value: 'preteens', label: 'Pre-teens', detail: 'Up to PG-13, no M or TV-14', maxAge: 13 },
  { value: 'teens', label: 'Teens', detail: 'Up to PG-13, TV-14, no M', maxAge: 14 },
];
export const kidsLevelLabel = (l?: KidsLevel) => KIDS_LEVELS.find((x) => x.value === l)?.label ?? '';

// Certificate -> minimum age, per country, movies and TV together.
const AGES: Record<string, Record<string, number>> = {
  US: { G: 0, 'TV-Y': 0, 'TV-G': 0, 'TV-Y7': 7, 'TV-Y7-FV': 7, PG: 8, 'TV-PG': 8, 'PG-13': 13, 'TV-14': 14, R: 17, 'TV-MA': 17, 'NC-17': 18 },
  GB: { U: 0, UC: 0, PG: 8, '12A': 12, '12': 12, '15': 15, '18': 18, R18: 18 },
  AU: { P: 0, C: 0, G: 0, PG: 8, M: 15, 'MA15+': 15, 'AV15+': 15, 'R18+': 18, 'X18+': 18 },
  NZ: { G: 0, PG: 8, PGR: 8, M: 15, R13: 13, RP13: 13, R15: 15, R16: 16, RP16: 16, AO: 16, R18: 18, RP18: 18, R: 18 },
};
/** Whose rating counts: your region's, then its neighbour's (M means much the same in both), then the most complete. */
const orderFor = (region: string) => [...new Set([region, ...(region === 'AU' ? ['NZ'] : region === 'NZ' ? ['AU'] : []), 'US', 'GB', 'AU', 'NZ'])].filter((c) => AGES[c]);
const KID_GENRES = new Set([16, 10751, 10762]); // Animation, Family, Kids

/** For a profile that only gets its My List: is it on there? `check` waits for the list if it hasn't loaded. */
export interface OnlyThese {
  has: (type: 'movie' | 'tv', id: number) => boolean;
  check: (type: 'movie' | 'tv', id: number) => Promise<boolean>;
}
let only: OnlyThese | null = null;
export const outsideList = async (type: 'movie' | 'tv', id: number) => !!only && !(await only.check(type, id));

/**
 * Titles hidden from this profile one by one (src/lib/hideTitles.ts), and those a grown-up let it have although
 * they're rated above it (othersLists.ts). `ready` waits for them to have loaded.
 */
export interface HiddenOnes {
  has: (type: 'movie' | 'tv', id: number) => boolean;
  lets: (type: 'movie' | 'tv', id: number) => boolean;
  ready: () => Promise<unknown>;
}
let hidden: HiddenOnes | null = null;

let maxAge: number | null = null;
export function setContentRestriction(level: KidsLevel | undefined, list: OnlyThese | null = null, not: HiddenOnes | null = null) {
  only = level ? list : null;
  hidden = level ? not : null;
  maxAge = level ? (KIDS_LEVELS.find((x) => x.value === level)?.maxAge ?? 6) : null;
}
export const restrictionActive = () => maxAge !== null;
/** Nothing is looked up before the profiles have loaded: until then a kids profile looks like anyone's. */
let nowKnown = () => {};
const known = new Promise<void>((r) => (nowKnown = r));
export const restrictionKnown = () => known;
export const restrictionIsKnown = () => nowKnown();
export const maxRestrictionAge = () => maxAge ?? 99;

// --- rating cache: "AU:movie:123" -> age (or -1 = no rating found, until the app is opened again) ---
const CACHE_KEY = 'walkerflix_rating_ages2';
let cache: Record<string, number> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
async function loadCache() {
  if (cache) return cache;
  try {
    cache = JSON.parse((await AsyncStorage.getItem(CACHE_KEY)) ?? '{}') as Record<string, number>;
    for (const k in cache) if (cache[k] < 0) delete cache[k];
  } catch {
    cache = {};
  }
  return cache;
}
function saveSoon() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    // Ones without a rating aren't kept: they may have one by next time.
    const c = Object.fromEntries(Object.entries(cache ?? {}).filter(([, age]) => age >= 0));
    const keys = Object.keys(c);
    if (keys.length > 8000) keys.slice(0, keys.length - 8000).forEach((k) => delete c[k]);
    void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(c));
  }, 1500);
}

type Fetch = <T>(path: string) => Promise<T>;
interface MovieDates {
  results: { iso_3166_1: string; release_dates: { certification: string }[] }[];
}
interface TvRatings {
  results: { iso_3166_1: string; rating: string }[];
}
export function ageFromCertificates(byCountry: Record<string, string[]>, region: string): number {
  for (const c of orderFor(region)) {
    const ages = (byCountry[c] ?? []).map((cert) => AGES[c][cert.replace(/\s+/g, '').toUpperCase()]).filter((a) => a !== undefined); // AU writes "MA 15+"
    if (ages.length) return c === region ? Math.max(...ages) : ages[0]; // rated twice at home: the stricter one
  }
  return -1;
}
const inflight = new Map<string, Promise<number>>();
export async function ratingAge(type: 'movie' | 'tv', id: number, get: Fetch): Promise<number> {
  const region = await getDefaultRegion();
  const key = `${region}:${type}:${id}`;
  const c = await loadCache();
  if (c[key] !== undefined) return c[key];
  let p = inflight.get(key);
  if (!p) {
    p = (async () => {
      const byCountry: Record<string, string[]> = {};
      if (type === 'movie') {
        const r = await get<MovieDates>(`/movie/${id}/release_dates`);
        for (const x of r.results ?? []) byCountry[x.iso_3166_1] = x.release_dates.map((d) => d.certification).filter(Boolean);
      } else {
        const r = await get<TvRatings>(`/tv/${id}/content_ratings`);
        for (const x of r.results ?? []) byCountry[x.iso_3166_1] = [x.rating].filter(Boolean);
      }
      const age = ageFromCertificates(byCountry, region);
      c[key] = age;
      saveSoon();
      return age;
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

const allowedAge = (age: number, genres?: number[]) =>
  maxAge === null || (age >= 0 ? age <= maxAge : !!genres?.some((g) => KID_GENRES.has(g)));

/** For titles whose certificates are already here (Franchises): the same rule without looking anything up. */
export const allowedByCertificates = (t: { type: 'movie' | 'tv'; id: number; certs: Record<string, string[]>; family?: boolean }, region: string): boolean =>
  maxAge === null || (!hidden?.has(t.type, t.id) && (!!hidden?.lets(t.type, t.id) || allowedAge(ageFromCertificates(t.certs, region), t.family ? [16] : undefined)));
export const hiddenReady = async () => {
  await known;
  await hidden?.ready();
};

interface Item {
  id?: number;
  media_type?: string;
  genre_ids?: number[];
}
// Filters a list of TMDB items (movies/shows; people pass through). `type` is used when the items
// don't say what they are (e.g. /discover/movie). Looks ratings up a few at a time.
export async function filterForProfile<T extends Item>(items: T[], type: 'movie' | 'tv' | undefined, get: Fetch): Promise<T[]> {
  if (maxAge === null || !items.length) return items;
  await hidden?.ready();
  const keep: boolean[] = new Array(items.length).fill(false);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const it = items[i];
      const t = (it.media_type === 'movie' || it.media_type === 'tv' ? it.media_type : it.media_type ? undefined : type) as 'movie' | 'tv' | undefined;
      if (!t || typeof it.id !== 'number') {
        keep[i] = it.media_type === 'person';
        continue;
      }
      if ((only && !only.has(t, it.id)) || hidden?.has(t, it.id)) continue;
      if (hidden?.lets(t, it.id)) {
        keep[i] = true;
        continue;
      }
      const age = await ratingAge(t, it.id, get).catch(() => -1);
      keep[i] = allowedAge(age, it.genre_ids);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return items.filter((_, i) => keep[i]);
}

/** Whether a kids profile at this level could watch it, for adding to its list. Throws if that can't be looked up. */
export async function allowedAtLevel(level: KidsLevel, type: 'movie' | 'tv', id: number, get: Fetch): Promise<boolean> {
  const age = await ratingAge(type, id, get);
  if (age >= 0) return age <= (KIDS_LEVELS.find((x) => x.value === level)?.maxAge ?? 6);
  return !!(await get<{ genres?: { id: number }[] }>(`/${type}/${id}`)).genres?.some((g) => KID_GENRES.has(g.id));
}

export async function checkTitleAllowed(type: 'movie' | 'tv', id: number, genres: number[] | undefined, get: Fetch): Promise<boolean> {
  if (maxAge === null) return true;
  await hidden?.ready();
  if (hidden?.has(type, id)) return false;
  if (hidden?.lets(type, id)) return true;
  const age = await ratingAge(type, id, get).catch(() => -1);
  return allowedAge(age, genres);
}
