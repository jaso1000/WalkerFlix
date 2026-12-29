// Home on the TV (My List and Discover in one page: Search / Voice search at the top, then Continue Watching, then New Episodes / Recently Released
// Movies rows, the last tile opening the full section) and the TV Shows / Movies sections (`only`: every title in a grid): Continue Watching (OK resumes straight away), then the saved
// TV Shows and Movies, as the phone's app/library.tsx. See src/lib/watchState.ts.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useProfiles } from '../../src/context/ProfilesContext';
import { useSectionNames } from '../../src/context/SectionNamesContext';
import { alert } from '../../src/lib/alert';
import { setPlayRequest } from '../../src/lib/playSession';
import { clearProgress, continueWatching, continueLabel, formatRemaining, Progress, toggleList, useWatchState } from '../../src/lib/watchState';
import { useServers } from '../../src/context/ServersContext';
import { releasedLabel, useRecentReleases, watchSummary } from '../../src/lib/recentReleases';
import { colors } from '../../src/theme/colors';
import { CATEGORY_LABELS, DiscoverCategory } from '../../src/lib/discoverCategories';
import { toListCardItems, toMixedCardItems, watchBadges } from '../../src/lib/discoverRows';
import { dismissNextUp, useNextUp } from '../../src/lib/continueNextUp';
import { picksInput, releaseDateOf, releaseLabel, useHomeDiscover } from '../../src/lib/homeDiscover';
import { useVoiceSearch } from '../../src/lib/voiceSearch';
import { LogoRowItem } from '../../src/components/LogoRow';
import { DiscoverPosterRow, LogoTileRow } from './DiscoverRows';
import { FocusCard } from './FocusCard';
import { useEffect, useMemo } from 'react';
import { SearchIndexItem, setSearchIndex } from '../../modules/player-extras';
import { tmdbImageUrl } from '../../src/api/tmdb';
import { PosterTile } from './Cards';
import { Hero } from './Hero';
import { Row } from './Row';
import { Shell } from './Shell';
import { SIDE, TV_LIST } from './ui';

function resume(p: Progress) {
  setPlayRequest({
    type: p.type,
    tmdbId: p.tmdbId,
    title: p.title,
    poster: p.poster ?? undefined,
    season: p.season,
    episode: p.episode,
    episodeTitle: p.episodeTitle,
    imdbId: p.imdbId,
    tvdbId: p.tvdbId,
    year: p.year,
    runtimeMinutes: p.runtimeMinutes,
    release: p.release,
    startAt: p.position,
  });
  router.push('/player' as never);
}

export function TvLibraryView({ section = 'library', only }: { section?: 'library' | 'shows' | 'movies'; only?: 'tv' | 'movie' }) {
  const { names } = useSectionNames();
  const { activeProfileId } = useProfiles();
  const watch = useWatchState(activeProfileId);
  const { servers } = useServers();
  const released = useRecentReleases(watch, servers.tmdb);
  useNextUp(watch, servers.tmdb);
  const cont = continueWatching(watch).filter((p) => !only || p.type === only);
  const types = only ? [only] : (['tv', 'movie'] as const);
  const anyListed = watch.list.some((i) => !only || i.type === only);
  const home = !only;
  const pick = useMemo(() => picksInput(watch), [watch]);
  const discover = useHomeDiscover(home ? servers.tmdb : undefined, pick.seeds, pick.exclude);
  const voice = useVoiceSearch(() => {}).available; // whether to offer the Voice search button
  const badges = watchBadges(watch.list, watch.progress);
  const myList = home ? toListCardItems([...watch.list].sort((a, b) => b.addedAt - a.addedAt).slice(0, 30)) : [];
  // What the TV's own search can find in WalkerFlix: your list, what you're watching, Home's rows.
  useEffect(() => {
    if (!home) return;
    const seen = new Set<string>();
    const out: SearchIndexItem[] = [];
    const add = (x: SearchIndexItem) => {
      const k = `${x.type}:${x.id}`;
      if (x.title && !seen.has(k)) seen.add(k), out.push(x);
    };
    continueWatching(watch).forEach((p) => add({ type: p.type, id: p.tmdbId, title: p.title, year: p.year ? String(p.year) : undefined, poster: p.poster ?? undefined, note: continueLabel(p) }));
    watch.list.forEach((i) => add({ type: i.type, id: i.tmdbId, title: i.title, year: i.year, poster: i.poster ?? undefined, note: 'In My List' }));
    for (const c of ['trending', 'popular', 'upcoming'] as const)
      discover[c].forEach((t) => {
        const m = t as { id: number; title?: string; name?: string; release_date?: string; first_air_date?: string; poster_path?: string; media_type?: string };
        add({ type: m.media_type === 'tv' || (!m.title && m.name) ? 'tv' : 'movie', id: m.id, title: m.title ?? m.name ?? '', year: (m.release_date ?? m.first_air_date ?? '').slice(0, 4) || undefined, poster: tmdbImageUrl(m.poster_path) });
      });
    void setSearchIndex(out);
  }, [home, watch, discover.trending, discover.popular, discover.upcoming]); // eslint-disable-line react-hooks/exhaustive-deps

  const seeAll = (c: DiscoverCategory) => router.push(`/discover/category?category=${c}&mediaType=all` as never);
  const openProvider = (p: LogoRowItem) =>
    router.push(`/discover/category?category=popular&mediaType=all&providerId=${p.id}&providerName=${encodeURIComponent(p.name)}` as never);
  const openStudio = (st: LogoRowItem) =>
    router.push(`/discover/category?category=popular&mediaType=movie&studioId=${st.id}&studioName=${encodeURIComponent(st.name)}` as never);

  return (
    <Shell active={section}>
      <Hero />
      <ScrollView {...TV_LIST} contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {home ? (
          <View style={styles.searchBar}>
            <FocusCard radius={22} scale={1.04} style={styles.searchBtn} onPress={() => router.push('/discover/search' as never)}>
              <Ionicons name="search" size={20} color={colors.textSecondary} />
              <Text style={styles.searchText}>Search movies & TV shows</Text>
            </FocusCard>
            {voice ? (
              <FocusCard radius={22} scale={1.04} style={styles.voiceBtn} onPress={() => router.push('/discover/search?voice=1' as never)}>
                <Ionicons name="mic" size={20} color={colors.textPrimary} />
                <Text style={styles.voiceText}>Voice search</Text>
              </FocusCard>
            ) : null}
          </View>
        ) : null}
        {cont.length ? (
          <Row title="Continue Watching" accent={colors.brand}>
            {cont.map((p, i) => (
              <PosterTile
                key={`${p.type}:${p.tmdbId}`}
                title={p.title}
                subtitle={continueLabel(p)}
                poster={p.poster ?? undefined}
                recyclingKey={`cont-${p.type}-${p.tmdbId}`}
                progress={p.duration ? p.position / p.duration : undefined}
                hero={{ type: p.type, id: p.tmdbId, line: p.type === 'tv' ? continueLabel(p) : p.position > 0 ? continueLabel(p) : undefined }}
                preferredFocus={i === 0}
                onPress={() => resume(p)}
                onLongPress={() =>
                  alert(p.title, undefined, [
                    { text: 'Open', onPress: () => router.push(`/discover/${p.type}/${p.tmdbId}` as never) },
                    { text: 'Remove from Continue Watching', style: 'destructive', onPress: () => (p.nextUp ? dismissNextUp(p) : clearProgress(p.type, p.tmdbId)) },
                    { text: 'Cancel', style: 'cancel' },
                  ])
                }
              />
            ))}
          </Row>
        ) : null}
        {/* Home only: TV Shows / Movies are Continue Watching, then the whole list. */}
        {(only ? [] : (['tv', 'movie'] as const)).map((type, idx) => {
          const items = released[type];
          if (!items.length) return null;
          return (
            <Row key={`new-${type}`} title={type === 'tv' ? 'New Episodes in My List' : 'New Movies in My List'} accent={colors.success}>
              {items.slice(0, 20).map((r, i) => (
                <PosterTile
                  key={`${r.item.type}:${r.item.tmdbId}`}
                  title={r.item.title}
                  subtitle={[r.season !== undefined ? `S${r.season} E${r.episode}` : null, releasedLabel(r.date)].filter(Boolean).join(' · ')}
                  poster={r.item.poster ?? undefined}
                  recyclingKey={`new-${r.item.type}-${r.item.tmdbId}`}
                  hero={{ type: r.item.type, id: r.item.tmdbId, line: r.season !== undefined ? `New: S${r.season} E${r.episode}${r.episodeTitle ? ` · ${r.episodeTitle}` : ''}` : undefined }}
                  preferredFocus={!cont.length && idx === 0 && i === 0}
                  onPress={() => router.push(`/discover/${r.item.type}/${r.item.tmdbId}` as never)}
                />
              ))}
              {only ? null : (
                <PosterTile
                  key="see-all"
                  title={type === 'tv' ? 'All TV Shows' : 'All Movies'}
                  subtitle={`${watch.list.filter((i) => i.type === type).length} in your list`}
                  recyclingKey={`see-all-${type}`}
                  badge={{ icon: 'grid', color: colors.brand }}
                  onPress={() => router.push((type === 'tv' ? '/shows' : '/movies') as never)}
                />
              )}
            </Row>
          );
        })}
        {home && myList.length ? (
          <DiscoverPosterRow title="My List" items={myList} onPressItem={(i) => router.push(`/discover/${i.mediaType}/${i.id}` as never)} preferredFocus={!cont.length && !released.tv.length && !released.movie.length} />
        ) : null}
        {home
          ? (
              [
                { key: 'picks', title: 'Top Picks for You', items: toMixedCardItems(discover.picks, badges) },
                { key: 'trending', title: CATEGORY_LABELS.trending, items: toMixedCardItems(discover.trending, badges), all: () => seeAll('trending') },
                {
                  key: 'athome',
                  title: 'New to Watch at Home',
                  items: toMixedCardItems(discover.atHome.map((m) => ({ ...m, media_type: 'movie' })), badges),
                },
                { key: 'popular', title: CATEGORY_LABELS.popular, items: toMixedCardItems(discover.popular, badges), all: () => seeAll('popular') },
                {
                  key: 'soon',
                  title: 'Coming Soon',
                  items: toMixedCardItems(discover.soon, badges).map((it, i) => ({ ...it, subtitle: releaseLabel(releaseDateOf(discover.soon[i])) })),
                },
                { key: 'upcoming', title: CATEGORY_LABELS.upcoming, items: toMixedCardItems(discover.upcoming, badges), all: () => seeAll('upcoming') },
              ] as { key: string; title: string; items: ReturnType<typeof toMixedCardItems>; all?: () => void }[]
            )
              .filter((r) => r.items.length)
              .map((r, i) => (
                <DiscoverPosterRow
                  key={r.key}
                  title={r.title}
                  items={r.items}
                  onPressItem={(it) => router.push(`/discover/${it.mediaType ?? 'movie'}/${it.id}` as never)}
                  onSeeAll={r.all}
                  preferredFocus={i === 0 && !cont.length && !myList.length && !released.tv.length && !released.movie.length}
                />
              ))
          : null}
        {home && discover.providers.length ? <LogoTileRow title="Streaming Services" items={discover.providers} onPressItem={openProvider} /> : null}
        {home && discover.studios.length ? <LogoTileRow title="Studios" items={discover.studios} onPressItem={openStudio} light /> : null}
        {only && anyListed ? (
          types.map((type, idx) => {
            const items = watch.list.filter((i) => i.type === type);
            if (!items.length) return null;
            const firstSection = idx === 0 || !watch.list.some((i) => i.type === 'tv');
            return (
              <View key={type}>
                <Text style={styles.heading}>
                  {type === 'tv' ? 'TV Shows in My List' : 'Movies in My List'} <Text style={styles.count}>{items.length}</Text>
                </Text>
                <View style={styles.grid}>
                  {items.map((item, i) => (
                    <PosterTile
                      key={`${item.type}:${item.tmdbId}`}
                      title={item.title}
                      subtitle={watchSummary(watch, item).label ?? item.year}
                      poster={item.poster ?? undefined}
                      recyclingKey={`list-${item.type}-${item.tmdbId}`}
                      hero={{ type: item.type, id: item.tmdbId }}
                      badge={watchSummary(watch, item).done ? { icon: 'checkmark', color: colors.success } : undefined}
                      preferredFocus={!cont.length && firstSection && i === 0}
                      onPress={() => router.push(`/discover/${item.type}/${item.tmdbId}` as never)}
                      onLongPress={() =>
                        alert(item.title, 'Remove from My List?', [
                          { text: 'Remove', style: 'destructive', onPress: () => toggleList(item) },
                          { text: 'Cancel', style: 'cancel' },
                        ])
                      }
                    />
                  ))}
                </View>
              </View>
            );
          })
        ) : !watch.list.length && only ? (
          <Text style={styles.empty}>Choose My List on any movie or show to save it here, or import your library from the web app's Settings.</Text>
        ) : null}
      </ScrollView>
    </Shell>
  );
}

const styles = StyleSheet.create({
  heading: { color: colors.textPrimary, fontSize: 20, fontWeight: '700', paddingHorizontal: SIDE, marginTop: 18, marginBottom: 12 },
  count: { color: colors.textMuted, fontSize: 16, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 22, paddingHorizontal: SIDE, rowGap: 26 },
  empty: { color: colors.textMuted, fontSize: 16, paddingHorizontal: SIDE },
  searchBar: { flexDirection: 'row', gap: 14, paddingHorizontal: SIDE, marginTop: 6, marginBottom: 6 },
  searchBtn: { flex: 1, maxWidth: 560, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 12, backgroundColor: colors.surfaceAlt },
  searchText: { color: colors.textMuted, fontSize: 17, fontWeight: '600' },
  voiceBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingVertical: 12, backgroundColor: colors.surfaceAlt },
  voiceText: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
});
