// Making or changing a wheel: its name and options, then posters to tap on or off it - what's on it
// now, My List, or anything TMDB has (what's trending until you search).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { memo, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { tmdbApi, tmdbImageUrl, TmdbSearchResult } from '../../src/api/tmdb';
import { sortTitle } from '../../src/components/LetterStrip';
import { CardBlock, ListRow } from '../../src/components/SettingsKit';
import { useProfiles } from '../../src/context/ProfilesContext';
import { useServers } from '../../src/context/ServersContext';
import { alert } from '../../src/lib/alert';
import { isOutNow, useRecentReleases, watchSummary } from '../../src/lib/recentReleases';
import { useTabBarClearance } from '../../src/lib/tabBarClearance';
import { useWatchState } from '../../src/lib/watchState';
import { getWheels, newWheelId, saveWheel, Wheel, WheelItem, wheelItem } from '../../src/lib/wheels';
import { colors } from '../../src/theme/colors';

type Tab = 'wheel' | 'list' | 'all';
type Kind = 'both' | 'movie' | 'tv';
const KIND_LABEL: Record<Kind, string> = { both: 'Movies & TV', movie: 'Movies', tv: 'TV Shows' };
const NEXT_KIND: Record<Kind, Kind> = { both: 'movie', movie: 'tv', tv: 'both' };
const GAP = 12;
const PAD = 16;

const Poster = memo(function Poster({ item, width, on, onPress }: { item: WheelItem; width: number; on: boolean; onPress: (i: WheelItem) => void }) {
  return (
    <Pressable style={{ width }} onPress={() => onPress(item)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={item.title}>
      <View style={[styles.poster, { width, height: width * 1.5 }]}>
        {item.posterUrl ? <Image source={{ uri: item.posterUrl }} style={StyleSheet.absoluteFill} cachePolicy="memory-disk" /> : <Text style={styles.noPoster}>{item.title}</Text>}
        {on ? (
          <View style={styles.onOverlay}>
            <Ionicons name="checkmark" size={18} color="#fff" style={styles.tick} />
          </View>
        ) : null}
      </View>
      <Text style={styles.caption} numberOfLines={1}>
        {item.title}
      </Text>
    </Pressable>
  );
});

export default function WheelBuilderScreen() {
  const { wheelId } = useLocalSearchParams<{ wheelId?: string }>();
  const { activeProfileId, activeProfile } = useProfiles();
  const { servers } = useServers();
  const kids = !!activeProfile.kids;
  const clearance = useTabBarClearance();
  const watch = useWatchState(activeProfileId);
  const [width, setWidth] = useState(0);

  const [before, setBefore] = useState<Wheel | null>(null);
  const [loading, setLoading] = useState(!!wheelId);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [remove, setRemove] = useState(false);
  const [shared, setShared] = useState(false);
  const [items, setItems] = useState<WheelItem[]>([]);

  const [tab, setTab] = useState<Tab>(wheelId ? 'wheel' : 'list');
  // What was on the wheel when its tab was opened: one tapped off stays in view (to tap back on) until you leave the tab.
  const [onWheel, setOnWheel] = useState<WheelItem[]>([]);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('both');
  const [unwatched, setUnwatched] = useState(false);
  const [outOnly, setOutOnly] = useState(true);
  const [found, setFound] = useState<{ query: string; items: WheelItem[]; error?: string } | null>(null);

  useEffect(() => {
    if (!wheelId) return;
    getWheels(activeProfileId, kids)
      .then((all) => {
        const w = all.find((x) => x.id === wheelId);
        if (!w) throw new Error('This wheel isn’t here any more.');
        setBefore(w);
        setName(w.name);
        setRemove(w.removeAfterSpin);
        setShared(w.shared);
        setItems(w.items);
        setOnWheel(w.items);
        setLoading(false);
      })
      .catch((e) => {
        alert('Couldn’t open the wheel', e instanceof Error ? e.message : undefined);
        router.replace('/spin' as never);
      });
  }, [wheelId, activeProfileId, kids]);

  const q = query.trim();
  const tmdb = servers.tmdb;
  useEffect(() => {
    if (tab !== 'all' || !tmdb) return;
    let gone = false;
    const timer = setTimeout(
      async () => {
        try {
          const r = q ? await tmdbApi.searchMulti(tmdb, q) : await tmdbApi.trendingAll(tmdb);
          const titles = (r.results as TmdbSearchResult[])
            .filter((t) => t.media_type === 'movie' || t.media_type === 'tv')
            .map((t) => wheelItem({ type: t.media_type as 'movie' | 'tv', tmdbId: t.id, title: t.title ?? t.name ?? '', poster: tmdbImageUrl(t.poster_path) }));
          if (!gone) setFound({ query: q, items: titles });
        } catch (e) {
          if (!gone) setFound({ query: q, items: [], error: e instanceof Error ? e.message : 'Search failed' });
        }
      },
      q ? 350 : 0
    );
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [tab, q, tmdb]);

  // Looks up what's out, and says when more is known.
  const { tick } = useRecentReleases(watch, tmdb);
  const matching = useMemo(() => watch.list.filter((i) => (kind === 'both' || i.type === kind) && (!q || i.title.toLowerCase().includes(q.toLowerCase()))), [watch, kind, q]);
  const mine = useMemo(() => {
    const l = matching.filter((i) => {
      const s = watchSummary(watch, i);
      // Released works as it does in the library: one you've started stays.
      return !(unwatched && s.done) && (!outOnly || s.done || !!s.label || isOutNow(i));
    });
    return l.sort((a, b) => sortTitle(a.title).localeCompare(sortTitle(b.title))).map(wheelItem);
  }, [watch, matching, unwatched, outOnly, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const on = useMemo(() => new Set(items.map((i) => i.id)), [items]);
  const toggle = useMemo(() => (item: WheelItem) => setItems((l) => (l.some((i) => i.id === item.id) ? l.filter((i) => i.id !== item.id) : [...l, item])), []);
  const missing = mine.filter((i) => !on.has(i.id));

  const save = async () => {
    const n = name.trim() || 'My wheel';
    if (!items.length) return alert('Nothing on it yet', 'Tap some titles to put them on the wheel.');
    setSaving(true);
    const now = new Date().toISOString();
    try {
      await saveWheel(activeProfileId, { id: before?.id ?? newWheelId(), createdAt: before?.createdAt ?? now, name: n, items, removeAfterSpin: remove, shared: shared && !kids, updatedAt: now });
      if (router.canGoBack()) router.back();
      else router.replace('/spin' as never);
    } catch (e) {
      alert('Couldn’t save the wheel', e instanceof Error ? e.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const columns = Math.max(3, Math.floor((width - PAD * 2 + GAP) / (150 + GAP)));
  const cell = Math.floor((width - PAD * 2 - GAP * (columns - 1)) / columns);
  const looking = tab === 'all' && !!tmdb && found?.query !== q;
  const data = tab === 'wheel' ? onWheel : tab === 'list' ? mine : looking ? [] : (found?.items ?? []);
  const empty =
    tab === 'wheel' ? 'Nothing on it yet. Tap titles in My List or All titles.' : tab === 'list' ? (!watch.list.length ? 'My List is empty. Look in All titles.' : outOnly && matching.some((i) => !isOutNow(i)) ? 'Nothing here is out yet.' : 'Nothing here matches.') : !tmdb ? 'TMDB isn’t set up yet.' : (found?.error ?? 'No results.');

  const tabs: { id: Tab; label: string }[] = [
    { id: 'wheel', label: `On the wheel · ${items.length}` },
    { id: 'list', label: 'My List' },
    { id: 'all', label: 'All titles' },
  ];

  return (
    <View style={styles.screen} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackVisible: true,
          headerTitle: wheelId ? 'Edit wheel' : 'New wheel',
          headerTitleAlign: 'left',
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerTintColor: colors.textPrimary,
          headerRight: () => (
            <TouchableOpacity style={styles.save} onPress={save} disabled={saving || loading}>
              {saving ? <ActivityIndicator color={colors.spin} /> : <Text style={styles.saveText}>Save</Text>}
            </TouchableOpacity>
          ),
        }}
      />
      {loading || !width ? (
        <ActivityIndicator color={colors.spin} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          key={columns}
          data={data}
          numColumns={columns}
          keyExtractor={(i) => i.id}
          columnWrapperStyle={{ gap: GAP }}
          contentContainerStyle={{ paddingHorizontal: PAD, gap: GAP, paddingBottom: clearance + 24 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => <Poster item={item} width={cell} on={on.has(item.id)} onPress={toggle} />}
          ListEmptyComponent={looking ? <ActivityIndicator color={colors.spin} style={{ marginTop: 24 }} /> : <Text style={styles.empty}>{empty}</Text>}
          ListHeaderComponent={
            <View style={styles.head}>
              <TextInput style={styles.name} value={name} onChangeText={setName} placeholder="Name (My wheel)" placeholderTextColor={colors.textMuted} maxLength={60} />
              <CardBlock>
                {[
                  <ListRow key="r" label="Remove titles once picked" detail="No repeats" toggle={remove} onPress={() => setRemove(!remove)} />,
                  ...(kids ? [] : [<ListRow key="s" label="Share with other profiles" detail="Not kids profiles" toggle={shared} onPress={() => setShared(!shared)} />]),
                ]}
              </CardBlock>
              <View style={styles.tabs}>
                {tabs.map((t) => (
                  <TouchableOpacity key={t.id} style={[styles.tab, tab === t.id && { borderBottomColor: colors.spin }]} onPress={() => {
                      if (t.id === 'wheel') setOnWheel(items);
                      setTab(t.id);
                    }} accessibilityRole="tab">
                    <Text style={[styles.tabText, tab === t.id && { color: colors.textPrimary }]}>{t.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {tab === 'wheel' ? null : (
                <View style={styles.search}>
                  <Ionicons name="search" size={16} color={colors.textMuted} />
                  <TextInput style={styles.searchInput} value={query} onChangeText={setQuery} placeholder={tab === 'list' ? 'Search My List' : 'Search movies & TV shows'} placeholderTextColor={colors.textMuted} autoCorrect={false} />
                  {query ? (
                    <TouchableOpacity onPress={() => setQuery('')} accessibilityLabel="Clear search">
                      <Ionicons name="close-circle" size={16} color={colors.textMuted} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}
              {tab === 'list' ? (
                <View style={styles.tools}>
                  <TouchableOpacity style={styles.tool} onPress={() => setKind(NEXT_KIND[kind])}>
                    <Ionicons name="swap-vertical" size={16} color={colors.textSecondary} />
                    <Text style={styles.toolText}>{KIND_LABEL[kind]}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.tool} onPress={() => setOutOnly(!outOnly)} accessibilityRole="checkbox" accessibilityState={{ checked: outOnly }}>
                    <Ionicons name={outOnly ? 'checkbox' : 'square-outline'} size={16} color={outOnly ? colors.spin : colors.textSecondary} />
                    <Text style={styles.toolText}>Released only</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.tool} onPress={() => setUnwatched(!unwatched)} accessibilityRole="checkbox" accessibilityState={{ checked: unwatched }}>
                    <Ionicons name={unwatched ? 'checkbox' : 'square-outline'} size={16} color={unwatched ? colors.spin : colors.textSecondary} />
                    <Text style={styles.toolText}>Unwatched only</Text>
                  </TouchableOpacity>
                  {missing.length ? (
                    <TouchableOpacity style={styles.tool} onPress={() => setItems((l) => [...l, ...missing])}>
                      <Ionicons name="add" size={16} color={colors.spin} />
                      <Text style={[styles.toolText, { color: colors.spin }]}>Add all {missing.length}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  save: { paddingHorizontal: 16, paddingVertical: 6 },
  saveText: { color: colors.spin, fontWeight: '700', fontSize: 16 },
  head: { gap: 12, paddingTop: 4 },
  name: { backgroundColor: colors.surfaceAlt, color: colors.textPrimary, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  tabs: { flexDirection: 'row', gap: 18 },
  tab: { paddingVertical: 8, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  tabText: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surfaceAlt, borderRadius: 10, paddingHorizontal: 10 },
  searchInput: { flex: 1, color: colors.textPrimary, fontSize: 16, paddingVertical: 9 },
  tools: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6 },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 5 },
  toolText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  poster: { borderRadius: 10, backgroundColor: colors.surfaceAlt, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  noPoster: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', textAlign: 'center', padding: 6 },
  onOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'flex-end', padding: 6 },
  tick: { backgroundColor: colors.spin, borderRadius: 6, padding: 4, overflow: 'hidden' },
  caption: { color: colors.textPrimary, fontSize: 12, fontWeight: '600', marginTop: 5 },
  empty: { color: colors.textMuted, fontSize: 14, paddingVertical: 16 },
});
