// Discover search on the TV (the phone's search box above Discover): searches movies and shows on
// TMDB 350 ms after typing stops. OK on a result opens its page (Play / Choose release / My List).
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, View } from 'react-native';
import { tmdbApi, tmdbImageUrl, TmdbSearchResult } from '../../../src/api/tmdb';
import { colors } from '../../../src/theme/colors';
import { VoiceButton } from '../../../src/components/VoiceButton';
import { errText, listStyles, ListFrame, ListRow, Loading, Message, ScreenHeader, SIDE, Thumb, TV_LIST, TvTextField } from '../../components/ui';
import { useEnabledServers } from '../../lib/useEnabledServers';

const tint = colors.sectionGreen;

export default function TvDiscoverSearch() {
  const { servers } = useEnabledServers();
  const { voice, q } = useLocalSearchParams<{ voice?: string; q?: string }>();
  const [query, setQuery] = useState(q ?? '');
  const [media, setMedia] = useState<TmdbSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const q = query.trim();
    if (!q) {
      setMedia([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    timer.current = setTimeout(async () => {
      try {
        setError(null);
        if (servers.tmdb) setMedia((await tmdbApi.searchMulti(servers.tmdb, q)).results.filter((r) => r.media_type === 'movie' || r.media_type === 'tv'));
      } catch (e) {
        setError(errText(e));
      } finally {
        setSearching(false);
      }
    }, 350);
  }, [query, servers.tmdb]);

  const openMedia = (r: TmdbSearchResult) => router.push(`/discover/${r.media_type === 'movie' ? 'movie' : 'tv'}/${r.id}` as never);

  const unavailable = !servers.tmdb && 'Add a TMDB API key in Settings to search.';

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScreenHeader title="Search" tint={tint} />
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', paddingHorizontal: SIDE, marginBottom: 8 }}>
        <TvTextField value={query} onChangeText={setQuery} placeholder="Search movies & TV shows…" preferredFocus={voice !== '1'} style={{ flex: 1 }} />
        {/* Voice search: the TV's own speech recogniser through the remote's microphone. */}
        <VoiceButton onText={(t) => setQuery(t)} size={28} tvFocus={voice === '1'} autoStart={voice === '1'} />
      </View>
      {unavailable ? (
        <Message text={unavailable} />
      ) : searching ? (
        <Loading tint={tint} />
      ) : (
        <ListFrame>
          <FlatList
            {...TV_LIST}
            data={media}
            keyExtractor={(r) => `${r.media_type}-${r.id}`}
            contentContainerStyle={listStyles.list}
            ListEmptyComponent={query.trim() ? <Message text={error ?? `No results for "${query}".`} error={!!error} /> : null}
            renderItem={({ item: r }) => (
              <ListRow
                title={r.title ?? r.name ?? ''}
                subtitle={[r.media_type === 'movie' ? 'Movie' : 'TV Show', (r.release_date ?? r.first_air_date)?.slice(0, 4), r.vote_average ? `★ ${r.vote_average.toFixed(1)}` : ''].filter(Boolean).join(' · ')}
                thumb={<Thumb uri={tmdbImageUrl(r.poster_path, 'w185')} />}
                onPress={() => openMedia(r)}
              />
            )}
          />
        </ListFrame>
      )}
    </View>
  );
}
