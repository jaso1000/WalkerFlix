// Top Picks for You: TMDB recommendations for the titles you watched and added to My List most recently
// (about 5 of each), ranked by how many of them recommend it, minus anything already in your list or
// watched. See all carries on through everything older (picksPage).
// New to Watch at Home: popular movies from the last five months you can now stream, rent or buy in
// your region (Settings > TMDB > Default Region) - not just whatever went digital most recently.
// Coming Soon: movies premiering and new shows starting in the next month, soonest first, each with its date (`releaseLabel`). Upcoming: the
// most anticipated future releases, however far off.
// Discover's rows for the Home page (My List + Discover combined - src/components/LibraryView.tsx and
// tv/components/LibraryView.tsx): Trending / Popular / Upcoming (movies and shows mixed), the
// streaming services in your region, and the studios. Same TMDB calls and caches the old Discover
// page used (src/lib/discoverRows, discoverCategories, discoverCache).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ServiceConfig } from '../api/types';
import { TMDB_STUDIOS, tmdbApi, tmdbImageUrl, TmdbMovie, TmdbTv } from '../api/tmdb';
import { LogoRowItem } from '../components/LogoRow';
import { getCachedStudios, setCachedStudios } from './discoverCache';
import { interleave } from './discoverCategories';
import { loadProviders, mergeProviderItems } from './discoverRows';
import { FALLBACK_WATCH_REGION, getDefaultRegion } from './preferences';
import type { State } from './watchState';

export interface HomeDiscover {
  trending: (TmdbMovie | TmdbTv)[];
  popular: (TmdbMovie | TmdbTv)[];
  upcoming: (TmdbMovie | TmdbTv)[];
  atHome: TmdbMovie[];
  soon: (TmdbMovie | TmdbTv)[];
  picks: (TmdbMovie | TmdbTv)[];
  providers: LogoRowItem[];
  studios: LogoRowItem[];
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export interface Seed {
  type: 'movie' | 'tv';
  id: number;
}

export function useHomeDiscover(config: ServiceConfig | undefined, seeds: Seed[] = [], exclude: Set<string> = new Set()): HomeDiscover {
  const [region, setRegion] = useState(FALLBACK_WATCH_REGION);
  const [rows, setRows] = useState<Pick<HomeDiscover, 'trending' | 'popular' | 'upcoming' | 'atHome' | 'soon' | 'providers'>>({ trending: [], popular: [], upcoming: [], atHome: [], soon: [], providers: [] });
  const [picksRaw, setPicksRaw] = useState<(TmdbMovie | TmdbTv)[]>([]);
  const seedKey = seeds.slice(0, PICK_BATCH).map((s) => `${s.type}:${s.id}`).join(',');
  const [studios, setStudios] = useState<LogoRowItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getDefaultRegion().then(setRegion).catch(() => {});
  }, []);

  // Each row shows as soon as it's here, and one that fails doesn't take the others with it.
  const turn = useRef(0);
  const reload = useCallback(async () => {
    if (!config) return;
    const mine = ++turn.current;
    setLoading(true);
    const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    // Upcoming titles have no votes yet, so "not obscure" = TMDB popularity: movies 10+, English
    // shows 5+ (that drops straight-to-streaming filler, fan-made entries and niche anime).
    const known = (x: TmdbMovie | TmdbTv, type: 'movie' | 'tv') => {
      const o = x as { popularity?: number; original_language?: string; poster_path?: string };
      return !!o.poster_path && (type === 'movie' ? (o.popularity ?? 0) >= 10 : (o.popularity ?? 0) >= 5 && o.original_language === 'en');
    };
    const dated = (x: TmdbMovie | TmdbTv) => ('release_date' in x && x.release_date) || ('first_air_date' in x && x.first_air_date) || '';
    type Rows = typeof rows;
    const row = async <K extends keyof Rows>(key: K, get: () => Promise<Rows[K]>) => {
      const items = await get();
      if (mine === turn.current) setRows((r) => ({ ...r, [key]: items }));
    };
    const done = await Promise.allSettled([
      row('trending', async () => (await tmdbApi.trendingAll(config, 'week', 1)).results.filter((r) => r.media_type !== 'person')),
      row('popular', async () => {
        const [m, t] = await Promise.all([tmdbApi.popularMovies(config, 1), tmdbApi.popularTv(config, 1)]);
        return interleave<TmdbMovie | TmdbTv>(m.results, t.results);
      }),
      row('upcoming', async () => {
        const [m, t] = await Promise.all([tmdbApi.upcomingMovies(config, 1), tmdbApi.upcomingTv(config, 1)]);
        return interleave<TmdbMovie | TmdbTv>(m.results.filter((x) => known(x, 'movie')), t.results.filter((x) => known(x, 'tv')));
      }),
      row('atHome', async () =>
        (
          await tmdbApi.discoverMovies(config, {
            watch_region: region,
            with_watch_monetization_types: 'flatrate|rent|buy',
            'primary_release_date.gte': day(-150),
            'primary_release_date.lte': day(0),
            'vote_count.gte': '20',
            sort_by: 'popularity.desc',
          })
        ).results
      ),
      row('soon', async () => {
        const [m, t] = await Promise.all([
          tmdbApi
            .discoverMovies(config, { 'primary_release_date.gte': day(0), 'primary_release_date.lte': day(30), sort_by: 'popularity.desc', region })
            .catch(() => ({ results: [] as TmdbMovie[] })),
          tmdbApi
            .discoverTv(config, { 'first_air_date.gte': day(0), 'first_air_date.lte': day(30), sort_by: 'popularity.desc', with_original_language: 'en' })
            .catch(() => ({ results: [] as TmdbTv[] })),
        ]);
        return [
          ...m.results.filter((x) => known(x, 'movie')).slice(0, 15).map((x) => ({ ...x, media_type: 'movie' as const })),
          ...t.results.filter((x) => known(x, 'tv')).slice(0, 10).map((x) => ({ ...x, media_type: 'tv' as const })),
        ].sort((a, b) => dated(a).localeCompare(dated(b)));
      }),
      row('providers', async () => {
        const [m, t] = await Promise.all([loadProviders(config, 'movie', region), loadProviders(config, 'tv', region)]);
        return mergeProviderItems(m, t);
      }),
    ]);
    if (mine !== turn.current) return;
    const failed = done.find((d): d is PromiseRejectedResult => d.status === 'rejected');
    setError(failed ? (failed.reason instanceof Error ? failed.reason.message : 'Couldn’t load Discover') : null);
    setLoading(false);
  }, [config, region]);

  useEffect(() => {
    void reload();
    return () => {
      turn.current++;
    };
  }, [reload]);

  // Top picks: the first page of their See all.
  useEffect(() => {
    if (!config || !seedKey) return setPicksRaw([]);
    let gone = false;
    const list = seedKey.split(',').map((k): Seed => {
      const [type, id] = k.split(':');
      return { type: type as Seed['type'], id: Number(id) };
    });
    picksPage(config, list, 1)
      .then((r) => !gone && setPicksRaw(r.results))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [config, seedKey]);
  const picks = useMemo(() => picksRaw.filter((x) => !exclude.has(pickKey(x))).slice(0, 20), [picksRaw, exclude]);

  // Studios: a fixed list whose logos are resolved once and cached.
  useEffect(() => {
    if (!config) return;
    getCachedStudios().then((cached) => {
      if (cached) return setStudios(cached);
      let missed = false;
      const look = (s: (typeof TMDB_STUDIOS)[number]) =>
        tmdbApi.company(config, s.id).catch(() => {
          missed = true;
          return { id: s.id, name: s.name, logo_path: undefined };
        });
      Promise.all(TMDB_STUDIOS.map(look))
        .then((companies) => {
          const items = companies.map((c) => ({ id: c.id, name: c.name, logoUrl: tmdbImageUrl(c.logo_path, 'w185') }));
          setStudios(items);
          if (!missed) setCachedStudios(items); // kept for a month, so not with gaps
        })
        .catch(() => {});
    });
  }, [config]);

  // The same object until something in it changes: LibraryView works out its rows again when it does.
  return useMemo(() => ({ ...rows, picks, studios, loading, error, reload: () => void reload() }), [rows, picks, studios, loading, error, reload]);
}

// What Top Picks is based on: everything you've watched and everything in My List, newest first and
// taking turns, so the Home row (the first 10) is about half and half. None of it is ever a pick.
// Native's pickInput and picksPage have the same rules.
export function picksInput(watch: State): { seeds: Seed[]; exclude: Set<string> } {
  const keys = (items: { type: 'movie' | 'tv'; tmdbId: number }[]) => [...new Set(items.map((i) => `${i.type}:${i.tmdbId}`))];
  const watched = keys(Object.values(watch.progress).sort((a, b) => b.updatedAt - a.updatedAt));
  const added = keys([...watch.list].sort((a, b) => b.addedAt - a.addedAt));
  const exclude = new Set(interleave(watched, added));
  const seeds = [...exclude].map((k): Seed => {
    const [type, id] = k.split(':');
    return { type: type as Seed['type'], id: Number(id) };
  });
  return { seeds, exclude };
}

const PICK_BATCH = 10;
export const pickKey = (x: TmdbMovie | TmdbTv) => `${(x as { media_type?: string }).media_type}:${x.id}`;

/**
 * A page of picks. Each batch of 10 titles gives two pages (TMDB has two pages of recommendations for
 * each), then come your next 10, further back. In a page: recommended by more of them first, then
 * higher in each list.
 */
export async function picksPage(config: ServiceConfig, seeds: Seed[], page: number): Promise<{ results: (TmdbMovie | TmdbTv)[]; total_pages: number }> {
  const from = Math.floor((page - 1) / 2) * PICK_BATCH;
  const part = ((page - 1) % 2) + 1;
  const lists = await Promise.allSettled(
    seeds.slice(from, from + PICK_BATCH).map(async (s) => {
      const r = s.type === 'movie' ? await tmdbApi.movieRecommendations(config, s.id, part) : await tmdbApi.tvRecommendations(config, s.id, part);
      return r.results.map((x) => ({ ...x, media_type: s.type })) as (TmdbMovie | TmdbTv)[];
    })
  );
  const failed = lists.find((l): l is PromiseRejectedResult => l.status === 'rejected');
  if (failed && lists.every((l) => l.status === 'rejected')) throw failed.reason;
  const score = new Map<string, { item: TmdbMovie | TmdbTv; s: number }>();
  lists.forEach((l, li) => {
    if (l.status !== 'fulfilled') return;
    l.value.forEach((item, i) => {
      if (!item.poster_path) return;
      const cur = score.get(pickKey(item)) ?? { item, s: 0 };
      cur.s += 30 - i - li * 0.5;
      score.set(pickKey(item), cur);
    });
  });
  return { results: [...score.values()].sort((a, b) => b.s - a.s).map((x) => x.item), total_pages: Math.ceil(seeds.length / PICK_BATCH) * 2 };
}

/** "Today" / "Tomorrow" / "Fri 26 Dec" for a release date (YYYY-MM-DD). */
export function releaseLabel(date?: string): string | undefined {
  if (!date) return undefined;
  const [y, m, d] = date.split('-').map(Number);
  const when = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((when.getTime() - today.getTime()) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return when.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}
export const releaseDateOf = (x: { release_date?: string; first_air_date?: string }) => x.release_date || x.first_air_date;
