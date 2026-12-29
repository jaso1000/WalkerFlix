// Keeps the Streaming Services and Studios rows on the device: they hardly ever change, and the studios
// alone are 14 requests to TMDB.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LogoRowItem } from '../components/LogoRow';

interface CacheEntry {
  items: LogoRowItem[];
  cachedAt: number;
}

const STUDIOS_KEY = 'walkerlab_cache_studios';
const STUDIOS_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days - studio logos are effectively static

const PROVIDERS_TTL_MS = 24 * 60 * 60 * 1000; // 1 day - streaming catalogs shift, but not by the minute
const providersKeyFor = (mediaType: string, region: string) => `walkerlab_cache_providers_${mediaType}_${region}`;

async function readCache(key: string, ttlMs: number): Promise<LogoRowItem[] | null> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return null;
  try {
    const entry = JSON.parse(raw) as CacheEntry;
    if (Date.now() - entry.cachedAt > ttlMs) return null;
    return entry.items;
  } catch {
    return null;
  }
}

async function writeCache(key: string, items: LogoRowItem[]): Promise<void> {
  const entry: CacheEntry = { items, cachedAt: Date.now() };
  await AsyncStorage.setItem(key, JSON.stringify(entry));
}

export const getCachedStudios = () => readCache(STUDIOS_KEY, STUDIOS_TTL_MS);
export const setCachedStudios = (items: LogoRowItem[]) => writeCache(STUDIOS_KEY, items);

export const getCachedProviders = (mediaType: string, region: string) => readCache(providersKeyFor(mediaType, region), PROVIDERS_TTL_MS);
export const setCachedProviders = (mediaType: string, region: string, items: LogoRowItem[]) =>
  writeCache(providersKeyFor(mediaType, region), items);
