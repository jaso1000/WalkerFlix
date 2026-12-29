// Discover's row builders - TMDB results, My List and Continue Watching turned into poster-card
// items (with My List / watched badges), and the Streaming Service row's providers. Shared by the phone's
// Discover screen (app/discover.tsx) and the Android TV app's Discover (tv/app/index.tsx), so both
// show the same rows from the same rules.
import { tmdbApi, tmdbImageUrl, TmdbMovie, TmdbTv, TmdbWatchProvider } from '../api/tmdb';
import { ServiceConfig } from '../api/types';
import { DiscoverCardBadge, DiscoverCardItem } from '../components/DiscoverRow';
import { colors } from '../theme/colors';
import { LogoRowItem } from '../components/LogoRow';
import { getCachedProviders, setCachedProviders } from './discoverCache';
import { MediaKind, resolveMediaKind } from './discoverCategories';
import { continueLabel, formatRemaining, ListItem, Progress } from './watchState';

export const PREVIEW_COUNT = 15;
export const PROVIDER_PREVIEW_COUNT = 20;

/** Corner badge for a card, or none. Built from the watch state by `watchBadges`. */
export type BadgeFor = (type: MediaKind, id: number) => DiscoverCardBadge | undefined;
export const NO_BADGES: BadgeFor = () => undefined;

export function watchBadges(list: ListItem[], progress: Record<string, Progress>): BadgeFor {
  const listed = new Set(list.map((i) => `${i.type}:${i.tmdbId}`));
  const watched = new Set(Object.values(progress).filter((p) => p.watched && p.type === 'movie').map((p) => `movie:${p.tmdbId}`));
  return (type, id) => {
    const k = `${type}:${id}`;
    if (watched.has(k)) return { icon: 'checkmark', color: colors.success };
    if (listed.has(k)) return { icon: 'bookmark', color: colors.brand };
    return undefined;
  };
}

export function toListCardItems(list: ListItem[]): DiscoverCardItem[] {
  return list.slice(0, PREVIEW_COUNT).map((i) => ({ id: i.tmdbId, title: i.title, posterUrl: i.poster ?? undefined, mediaType: i.type }));
}

export function toContinueCardItems(items: Progress[]): DiscoverCardItem[] {
  return items.slice(0, PREVIEW_COUNT).map((p) => ({
    id: p.tmdbId,
    title: p.title,
    posterUrl: p.poster ?? undefined,
    mediaType: p.type,
    progress: p.duration ? p.position / p.duration : undefined,
    subtitle: continueLabel(p),
  }));
}

// Movies/TV Shows tabs - a single-type array, same shape as before this
// screen had an "All" tab at all.
export function toCardItems(items: (TmdbMovie | TmdbTv)[], type: MediaKind, badgeFor: BadgeFor = NO_BADGES): DiscoverCardItem[] {
  return items.slice(0, PREVIEW_COUNT).map((item) => ({
    id: item.id,
    title: type === 'movie' ? (item as TmdbMovie).title : (item as TmdbTv).name,
    posterUrl: tmdbImageUrl(item.poster_path),
    rating: item.vote_average,
    badge: badgeFor(type, item.id),
  }));
}

// "All" tab's mixed-array counterpart - tags each card with its own
// resolved type so DiscoverRow's onPressItem can route it correctly.
export function toMixedCardItems(items: (TmdbMovie | TmdbTv)[], badgeFor: BadgeFor = NO_BADGES): DiscoverCardItem[] {
  return items.slice(0, PREVIEW_COUNT).map((item) => {
    const type = resolveMediaKind(item);
    return {
      id: item.id,
      title: type === 'movie' ? (item as TmdbMovie).title : (item as TmdbTv).name,
      posterUrl: tmdbImageUrl(item.poster_path),
      rating: item.vote_average,
      badge: badgeFor(type, item.id),
      mediaType: type,
    };
  });
}

export function providersToItems(providers: TmdbWatchProvider[]): LogoRowItem[] {
  return providers.slice(0, PROVIDER_PREVIEW_COUNT).map((p) => ({
    id: p.provider_id,
    name: p.provider_name,
    logoUrl: tmdbImageUrl(p.logo_path, 'w185'),
  }));
}

// Cache-first: a region's streaming catalog doesn't change minute to
// minute, so a warm cache hit turns this into a local AsyncStorage read
// instead of a real TMDB round-trip - the "All" tab's own load function
// calls this on *every* focus (same as it already did for Trending/Popular/
// Upcoming before Streaming Service existed), so this is what actually
// keeps repeat visits fast (see discoverCache.ts's own header comment for
// the full story on why this was added).
export async function loadProviders(config: ServiceConfig, mediaType: 'movie' | 'tv', region: string): Promise<LogoRowItem[]> {
  const cached = await getCachedProviders(mediaType, region);
  if (cached) return cached;
  const fresh = await tmdbApi.watchProviders(config, mediaType, region).catch(() => [] as TmdbWatchProvider[]);
  const items = providersToItems(fresh);
  if (items.length > 0) setCachedProviders(mediaType, region, items);
  return items;
}

// "All" tab's Streaming Service row merges both catalogs (deduped by id -
// the same service carries the same provider id across movie/tv catalogs
// in the same region) since a single row has to represent both.
export function mergeProviderItems(a: LogoRowItem[], b: LogoRowItem[]): LogoRowItem[] {
  const seen = new Set<number>();
  return [...a, ...b].filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
}
