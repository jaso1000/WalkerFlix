// Search on a TV: everything on TMDB, yours first (SearchScreen.kt is the Android TV app's).
import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { tmdbApi, tmdbImageUrl, TmdbSearchResult } from '../api/tmdb';
import { useProfiles } from '../context/ProfilesContext';
import { useServers } from '../context/ServersContext';
import { menu } from '../lib/alert';
import { watchSummary } from '../lib/recentReleases';
import { ListItem, toggleList, useWatchState } from '../lib/watchState';
import { colors } from '../theme/colors';
import { tvFirst } from './tv';
import { CARD_GAP, SIDE, TvPoster } from './TvParts';

const asItem = (x: TmdbSearchResult): ListItem => ({ type: x.media_type as 'movie' | 'tv', tmdbId: x.id, title: x.title ?? x.name ?? '', poster: tmdbImageUrl(x.poster_path) ?? null, year: (x.release_date ?? x.first_air_date ?? '').slice(0, 4) || undefined, addedAt: 0 });

export function TvSearch() {
  const { servers } = useServers();
  const { activeProfileId } = useProfiles();
  const watch = useWatchState(activeProfileId);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<ListItem[] | null>([]);
  const q = query.trim();
  useEffect(() => {
    if (!q || !servers.tmdb) return setFound([]);
    setFound(null);
    let gone = false;
    const config = servers.tmdb;
    const t = setTimeout(() => {
      tmdbApi.searchMulti(config, q).then(
        (r) => !gone && setFound(r.results.filter((x) => x.media_type === 'movie' || x.media_type === 'tv').map(asItem)),
        () => !gone && setFound([])
      );
    }, 350);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [q, servers.tmdb]);
  const listed = new Set(watch.list.map((i) => `${i.type}:${i.tmdbId}`));
  const isListed = (i: ListItem) => listed.has(`${i.type}:${i.tmdbId}`);
  const items = [...(found ?? [])].sort((a, b) => Number(isListed(b)) - Number(isListed(a)));
  return (
    <View style={styles.page}>
      <Stack.Screen options={{ headerShown: false }} />
      <Text style={styles.title}>Search</Text>
      <View style={styles.field} {...tvFirst}>
        <Ionicons name="search" size={18} color={colors.textSecondary} />
        <TextInput style={styles.input} value={query} onChangeText={setQuery} placeholder="Movies and TV shows" placeholderTextColor={colors.textMuted} autoCorrect={false} returnKeyType="search" />
      </View>
      <ScrollView contentContainerStyle={styles.grid}>
        {found === null && !items.length ? <ActivityIndicator color={colors.brand} /> : null}
        {found && q && !items.length ? <Text style={styles.none}>{servers.tmdb ? `No results for “${q}”.` : 'Add a TMDB API key in Settings to search.'}</Text> : null}
        {items.map((i) => (
          <TvPoster
            key={`${i.type}:${i.tmdbId}`}
            title={i.title}
            poster={i.poster}
            sub={[i.type === 'tv' ? 'TV' : 'Movie', i.year].filter(Boolean).join(' · ')}
            listed={isListed(i)}
            watched={watchSummary(watch, i).done}
            onPress={() => router.push(`/discover/${i.type}/${i.tmdbId}`)}
            onHold={() => menu(i.title, [{ text: isListed(i) ? 'Remove from My List' : 'Add to My List', icon: isListed(i) ? 'close' : 'add', onPress: () => toggleList(i) }])}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  title: { color: colors.textPrimary, fontSize: 24, lineHeight: 30, fontWeight: '700', paddingHorizontal: SIDE, paddingTop: 26, paddingBottom: 14 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 46, marginHorizontal: SIDE, paddingHorizontal: 14, borderRadius: 10, backgroundColor: colors.surfaceAlt },
  input: { flex: 1, height: 44, color: colors.textPrimary, fontSize: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: CARD_GAP, rowGap: 20, paddingHorizontal: SIDE, paddingTop: 20, paddingBottom: 40 },
  none: { color: colors.textSecondary, fontSize: 15 },
});
