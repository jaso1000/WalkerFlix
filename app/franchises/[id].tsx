// One franchise: what's next, what's coming, and every title in order, chapter by chapter along a road.
// The Android apps' page is native/.../ui/FranchiseScreens.kt: change them together.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { tmdbApi, tmdbImageUrl } from '../../src/api/tmdb';
import { FranchiseRoad } from '../../src/components/FranchiseRoad';
import { sectionErrorBoundary } from '../../src/components/SectionErrorBoundary';
import { useProfiles } from '../../src/context/ProfilesContext';
import { useServers } from '../../src/context/ServersContext';
import { alert, menu } from '../../src/lib/alert';
import {
  Chapter,
  collectionOf,
  comingNext,
  countdown,
  FranchiseItem,
  greyedOut,
  NOT_FOR_KIDS,
  itemId,
  itemsOf,
  lineOf,
  nameOf,
  openTitle,
  seasonsOf,
  inPart,
  standingOf,
  tally,
  tallyText,
  titlesOf,
  UpNext,
  upNext,
  useCollection,
  useFranchises,
  useSeen,
  yearsOf,
} from '../../src/lib/franchises';
import { formatDate } from '../../src/lib/format';
import { enterFullscreen } from '../../src/lib/fullscreen';
import { hideFromKids, useCanHide } from '../../src/lib/hideTitles';
import { addForOthers } from '../../src/lib/othersLists';
import { setPlayRequest } from '../../src/lib/playSession';
import { useContentWidth } from '../../src/lib/responsive';
import { useListAccess } from '../../src/lib/statsAccess';
import { useTabBarClearance } from '../../src/lib/tabBarClearance';
import { currentWatchState, formatRemaining, inList, markAllWatched, markWatched, toggleList, unmarkSeasons, useWatchState } from '../../src/lib/watchState';
import { colors, overEdges } from '../../src/theme/colors';
import { isTv } from '../../src/tv/tv';
import { TvFranchise } from '../../src/tv/TvFranchise';

export const ErrorBoundary = sectionErrorBoundary('Franchises', colors.franchises);

const posterOf = (i: FranchiseItem) => tmdbImageUrl(i.title.poster);
const listItem = (t: FranchiseItem['title']) => ({ tmdbId: t.id, type: t.type, title: t.title, poster: tmdbImageUrl(t.poster), year: String(t.year) });
const baseOf = (i: FranchiseItem) => ({ tmdbId: i.title.id, type: i.title.type, title: i.title.title, poster: posterOf(i), imdbId: i.title.imdb, tvdbId: i.title.tvdb, year: i.title.year });

export default function FranchiseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { activeProfileId } = useProfiles();
  const { servers } = useServers();
  const clearance = useTabBarClearance();
  const width = useContentWidth();
  const collection = collectionOf(id);
  const whole = useFranchises(!!collection);
  const part = useCollection(collection);
  const { error, retry } = collection ? part : whole;
  const watch = useWatchState(activeProfileId);
  const seen = useSeen(watch);
  const forOthers = useListAccess();
  const canHide = useCanHide();
  const [picked, setPicked] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const profileNow = useRef(activeProfileId);
  profileNow.current = activeProfileId;

  const all = collection ? part.loaded : whole.all;
  const f = collection ? part.f : whole.all?.find((x) => x.id === id && !x.locked);
  const header = (
    <Stack.Screen options={{ headerShown: true, title: '', headerStyle: { backgroundColor: colors.background }, headerShadowVisible: false, headerTintColor: colors.textPrimary }} />
  );
  if (!f)
    return (
      <View style={[styles.screen, styles.middle]}>
        {header}
        {all || error ? (
          <>
            <Text style={styles.plain}>{error ?? (collection ? 'This collection isn’t here.' : 'This franchise isn’t here.')}</Text>
            {error ? (
              <TouchableOpacity onPress={retry} style={styles.button}>
                <Text style={styles.buttonText}>Try again</Text>
              </TouchableOpacity>
            ) : null}
          </>
        ) : (
          <ActivityIndicator color={colors.franchises} />
        )}
      </View>
    );

  const order = f.orders.find((o) => o.id === picked) ?? f.orders[0];
  const items = itemsOf(order);
  const total = tally(items, seen);
  const next = upNext(order, seen);
  const coming = comingNext(order);
  const titles = titlesOf(order);
  const missing = titles.filter((t) => !inList(t.type, t.id));
  const wide = width >= 820;

  const play = async (u: UpNext) => {
    const p = u.from;
    const base = baseOf(u.item);
    if (u.season === undefined) {
      setPlayRequest({ ...base, runtimeMinutes: u.item.title.runtime, startAt: p?.position, release: p?.release });
    } else {
      setStarting(true);
      const eps = p?.episodeTitle || !servers.tmdb ? undefined : await tmdbApi.tvSeason(servers.tmdb, base.tmdbId, u.season).catch(() => undefined);
      setStarting(false);
      const e = eps?.episodes.find((x) => x.episode_number === u.episode);
      setPlayRequest({ ...base, season: u.season, episode: u.episode, episodeTitle: p?.episodeTitle ?? e?.name, runtimeMinutes: p?.runtimeMinutes ?? e?.runtime ?? undefined, startAt: p?.position, release: p?.release });
    }
    enterFullscreen();
    router.push('/player');
  };

  const mark = async (i: FranchiseItem) => {
    const base = baseOf(i);
    if (i.title.type === 'movie') return markWatched({ ...base, runtimeMinutes: i.title.runtime }, true);
    const profile = activeProfileId;
    const lists = await Promise.all(
      seasonsOf(i).map(async (s) => {
        const eps = servers.tmdb ? await tmdbApi.tvSeason(servers.tmdb, base.tmdbId, s.n).then((x) => x.episodes, () => []) : [];
        if (!eps.length) return Array.from({ length: s.to - s.from + 1 }, (_, n) => ({ ...base, season: s.n, episode: s.from + n }));
        return eps
          .sort((a, b) => a.episode_number - b.episode_number)
          .slice(0, s.to)
          .filter((e) => inPart(i, e.episode_number))
          .map((e) => ({ ...base, season: s.n, episode: e.episode_number, episodeTitle: e.name, runtimeMinutes: e.runtime ?? undefined }));
      })
    );
    // Someone else is watching now: this isn't theirs.
    if (profileNow.current === profile) markAllWatched(lists.flat());
  };
  const unmark = (i: FranchiseItem) => {
    const seasons = seasonsOf(i).map((s) => s.n);
    if (i.title.type === 'movie') return markWatched(baseOf(i), false);
    const n = Object.values(currentWatchState().progress).filter((p) => p.type === 'tv' && p.tmdbId === i.title.id && p.watched && seasons.includes(p.season ?? -1) && inPart(i, p.episode ?? 0)).length;
    alert(`Mark ${i.from ? i.part : (i.part?.toLowerCase() ?? 'the whole series')} unwatched?`, `This forgets that you watched ${n} episode${n === 1 ? '' : 's'}, and when.`, [
      { text: 'Mark unwatched', style: 'destructive', onPress: () => unmarkSeasons(i.title.id, seasons, (e) => inPart(i, e)) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };
  const hold = (i: FranchiseItem) => {
    const listed = inList(i.title.type, i.title.id);
    const done = standingOf(i, seen).done;
    menu(i.part ? `${nameOf(i)} · ${i.part}` : nameOf(i), [
      { text: 'Open', icon: 'information-circle-outline', onPress: () => openTitle(i) },
      ...(done
        ? [{ text: 'Mark unwatched', icon: 'eye-outline' as const, onPress: () => unmark(i) }]
        : i.state === 'out' || i.state === 'theatres'
          ? [{ text: 'Mark watched', icon: 'eye' as const, onPress: () => void mark(i) }]
          : []),
      { text: listed ? 'Remove from My List' : 'Add to My List', icon: listed ? 'close' : 'add', onPress: () => toggleList(listItem(i.title)) },
      ...(forOthers ? [{ text: 'Add to someone else’s list', icon: 'person-add-outline' as const, onPress: () => void addForOthers(activeProfileId, listItem(i.title), servers.tmdb) }] : []),
      ...(canHide ? [{ text: 'Hide from kids', icon: 'eye-off-outline' as const, onPress: () => void hideFromKids(listItem(i.title)) }] : []),
    ]);
  };
  const listAll = () => {
    if (missing.length) return [...missing].reverse().forEach((t) => toggleList(listItem(t)));
    alert('Take these off My List?', `All ${titles.length} titles in this order come off. What you’ve watched is kept.`, [
      { text: 'Take them off', style: 'destructive', onPress: () => titles.filter((t) => inList(t.type, t.id)).forEach((t) => toggleList(listItem(t))) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const listLabel = !missing.length ? 'All in My List' : missing.length < titles.length ? `Add the other ${missing.length} to My List` : 'Add all to My List';
  if (isTv) return <TvFranchise f={f} order={order} total={total} seen={seen} next={next} coming={coming} starting={starting} listLabel={listLabel} listed={!missing.length} onPlay={(u) => void play(u)} onList={listAll} onOrder={setPicked} onHold={hold} />;

  let number = 1;
  return (
    <View style={styles.screen}>
      {header}
      <ScrollView contentContainerStyle={{ paddingBottom: clearance + 32 }}>
        <View style={{ height: wide ? 340 : 230 }}>
          {f.art ? <Image source={{ uri: `https://image.tmdb.org/t/p/w1280${f.art}` }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" cachePolicy="memory-disk" /> : null}
          <LinearGradient colors={['transparent', 'rgba(19,20,25,0.6)', colors.background]} locations={[0.25, 0.65, 1]} style={overEdges} />
          <View style={styles.heroWords}>
            <Text style={[styles.name, wide && { fontSize: 36, lineHeight: 42 }]}>{f.name}</Text>
            <Text style={styles.tagline}>{f.line}</Text>
          </View>
        </View>

        <View style={styles.standing}>
          <Text style={styles.count}>{tallyText(total)}</Text>
          <View style={styles.bars}>
            {order.chapters.map((c) => {
              const t = tally(c.items, seen);
              return (
                <View key={c.name} style={[styles.bar, { flex: c.all.length }]}>
                  <View style={{ width: `${t.of ? (t.done / t.of) * 100 : 0}%`, height: 6, backgroundColor: f.color }} />
                </View>
              );
            })}
          </View>
        </View>

        <View style={[styles.cards, wide && { flexDirection: 'row' }]}>
          {next ? (
            <View style={[styles.next, wide && { flex: 1 }]}>
              <Pressable style={styles.nextBody} onPress={() => openTitle(next.item)}>
                <Thumb item={next.item} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.kicker, { color: f.color }]}>{total.done ? 'Up next' : 'Start here'}</Text>
                  <Text style={styles.nextTitle} numberOfLines={2}>
                    {nameOf(next.item)}
                  </Text>
                  <Text style={styles.nextLine} numberOfLines={1}>
                    {[next.season === undefined ? lineOf(next.item) : `S${next.season} E${next.episode}`, next.from?.duration ? formatRemaining(next.from) : undefined].filter(Boolean).join(' · ')}
                  </Text>
                </View>
              </Pressable>
              <TouchableOpacity style={[styles.play, width < 480 && styles.roundPlay]} disabled={starting} onPress={() => void play(next)} accessibilityRole="button" accessibilityLabel={next.from ? 'Resume' : 'Play'}>
                {starting ? <ActivityIndicator size={18} color="#FFFFFF" /> : <Ionicons name="play" size={18} color="#FFFFFF" />}
                {width < 480 ? null : <Text style={styles.playText}>{next.from ? 'Resume' : 'Play'}</Text>}
              </TouchableOpacity>
            </View>
          ) : (
            <View style={[styles.next, wide && { flex: 1 }]}>
              <View style={styles.nextBody}>
                <View style={styles.allDone}>
                  <Ionicons name="checkmark" size={26} color={colors.background} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.nextTitle}>{total.done ? 'You’re all caught up' : 'Nothing out yet'}</Text>
                  <Text style={styles.nextLine}>{coming ? 'The next one is on its way.' : 'You’ve watched everything in this order.'}</Text>
                </View>
              </View>
            </View>
          )}
          {coming ? (
            <Pressable style={[styles.next, wide && { flex: 1 }]} onPress={() => openTitle(coming)}>
              <View style={styles.nextBody}>
                <Thumb item={coming} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.kicker, { color: f.color }]}>Coming next</Text>
                  <Text style={styles.nextTitle} numberOfLines={2}>
                    {nameOf(coming)}
                  </Text>
                  <Text style={styles.nextLine} numberOfLines={1}>
                    {[coming.part, formatDate(coming.date)].filter(Boolean).join(' · ')}
                  </Text>
                </View>
              </View>
              <Text style={styles.days}>{countdown(coming.date!)}</Text>
            </Pressable>
          ) : null}
        </View>

        <TouchableOpacity style={[styles.button, styles.listAll]} onPress={listAll} accessibilityRole="button">
          <Ionicons name={missing.length ? 'add' : 'checkmark'} size={18} color={missing.length ? colors.textPrimary : colors.success} />
          <Text style={styles.buttonText}>{listLabel}</Text>
        </TouchableOpacity>

        {f.orders.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
            {f.orders.map((o) => (
              <Pressable key={o.id} onPress={() => setPicked(o.id)} style={styles.tab} accessibilityRole="tab" accessibilityState={{ selected: o === order }}>
                <Text style={[styles.tabText, o === order && { color: colors.textPrimary }]}>{o.name}</Text>
                <View style={[styles.tabLine, o === order && { backgroundColor: f.color }]} />
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <Text style={styles.about}>{order.about + (order.chapters.some((c) => c.all.length > c.items.length) ? ' The greyed-out ones are rated too high for this profile.' : '')}</Text>

        {order.chapters.map((c, n) => {
          const first = number;
          number += c.all.length;
          return (
            <View key={`${order.id}-${c.name}`} style={styles.chapter}>
              <ChapterHead chapter={c} n={n + 1} of={order.chapters.length} text={c.items.length ? tallyText(tally(c.items, seen)) : NOT_FOR_KIDS} color={f.color} skip={f.art} />
              <FranchiseRoad items={c.all} first={first} width={width} color={f.color} seen={seen} next={next ? itemId(next.item) : undefined} onHold={hold} />
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

function Thumb({ item }: { item: FranchiseItem }) {
  const uri = tmdbImageUrl(item.title.backdrop ?? item.title.poster, 'w342');
  return uri ? <Image source={{ uri }} style={styles.thumb} contentFit="cover" cachePolicy="memory-disk" /> : <View style={styles.thumb} />;
}

function ChapterHead({ chapter, n, of, text, color, skip }: { chapter: Chapter; n: number; of: number; text: string; color: string; skip?: string }) {
  // A picture from the chapter itself, but not the one already at the top of the page.
  const art = (chapter.items.find((i) => i.title.backdrop && i.title.backdrop !== skip) ?? chapter.all[0]).title.backdrop;
  return (
    <View style={styles.head}>
      {art ? <Image source={{ uri: tmdbImageUrl(art, 'w780') }} style={[StyleSheet.absoluteFill, chapter.items.length ? { opacity: 0.75 } : greyedOut]} contentFit="cover" cachePolicy="memory-disk" /> : null}
      <LinearGradient colors={['rgba(19,20,25,0.95)', 'rgba(19,20,25,0.7)', 'rgba(19,20,25,0.15)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
      <View style={[styles.edge, { backgroundColor: color }]} />
      <View style={styles.headWords}>
        {of > 1 ? <Text style={[styles.kicker, { color }]}>Chapter {n}</Text> : null}
        <Text style={styles.headName} numberOfLines={1}>
          {chapter.name}
        </Text>
        <Text style={styles.headLine}>
          {yearsOf(chapter.all)} · {text}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  middle: { alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  plain: { color: colors.textSecondary, fontSize: 15, textAlign: 'center' },
  heroWords: { position: 'absolute', left: 16, right: 16, bottom: 8 },
  name: { color: colors.textPrimary, fontSize: 28, lineHeight: 34, fontWeight: '800' },
  tagline: { color: 'rgba(255,255,255,0.75)', fontSize: 14, lineHeight: 20, marginTop: 2 },
  standing: { paddingHorizontal: 16, paddingTop: 10, gap: 8 },
  count: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  bars: { flexDirection: 'row', gap: 4 },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  cards: { paddingHorizontal: 16, paddingTop: 16, gap: 12 },
  next: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: 14, padding: 12 },
  nextBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 104, height: 62, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  kicker: { fontSize: 12, fontWeight: '700' },
  nextTitle: { color: colors.textPrimary, fontSize: 15, lineHeight: 19, fontWeight: '700', marginTop: 1 },
  nextLine: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  play: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.brand, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11 },
  roundPlay: { width: 44, height: 44, borderRadius: 22, paddingHorizontal: 0, paddingVertical: 0, justifyContent: 'center' },
  playText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  days: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  allDone: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 11 },
  buttonText: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  listAll: { alignSelf: 'flex-start', marginHorizontal: 16, marginTop: 12 },
  tabs: { paddingHorizontal: 10, paddingTop: 18, gap: 6 },
  tab: { paddingHorizontal: 6, paddingTop: 7 },
  tabText: { color: colors.textSecondary, fontSize: 15, fontWeight: '700' },
  tabLine: { height: 3, borderRadius: 2, marginTop: 6 },
  about: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, paddingHorizontal: 16, paddingTop: 12 },
  chapter: { paddingTop: 22, gap: 20 },
  head: { marginHorizontal: 16, height: 104, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surface, justifyContent: 'center' },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  headWords: { paddingHorizontal: 18 },
  headName: { color: colors.textPrimary, fontSize: 21, fontWeight: '800', marginTop: 1 },
  headLine: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600', marginTop: 3 },
});
