// A franchise on a TV, to the Android TV app's layout (TvFranchise in native/.../ui/FranchiseScreens.kt): how far you
// are and what's next at the top, then a row for each chapter, its titles joined along a line.
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack } from 'expo-router';
import { Fragment } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { tmdbImageUrl } from '../api/tmdb';
import { Chapter, collectionOf, countdown, Franchise, FranchiseItem, greyedOut, itemId, lineOf, nameOf, NOT_FOR_KIDS, openTitle, Seen, standingOf, tally, tallyText, UpNext, yearsOf } from '../lib/franchises';
import { formatRemaining } from '../lib/watchState';
import { colors, overEdges } from '../theme/colors';
import { tvButtons, tvRow, tvSnap } from './tv';
import { CARD, CARD_GAP, SIDE, TvButton, TvPoster } from './TvParts';

interface Props {
  f: Franchise;
  order: Franchise['orders'][number];
  total: { done: number; of: number };
  seen: Seen;
  next: UpNext | null | undefined;
  coming: FranchiseItem | null | undefined;
  starting: boolean;
  listLabel: string;
  listed: boolean;
  onPlay: (u: UpNext) => void;
  onList: () => void;
  onOrder: (id: string) => void;
  onHold: (i: FranchiseItem) => void;
}
export function TvFranchise({ f, order, total, seen, next, coming, starting, listLabel, listed, onPlay, onList, onOrder, onHold }: Props) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 36 }} showsVerticalScrollIndicator={false}>
        {f.art ? (
          <View style={styles.art} pointerEvents="none">
            <Image source={{ uri: `https://image.tmdb.org/t/p/w1280${f.art}` }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" cachePolicy="memory-disk" />
            <LinearGradient colors={[colors.background, 'rgba(19,20,25,0)']} start={{ x: 0, y: 0 }} end={{ x: 0.5, y: 0 }} style={overEdges} />
            <LinearGradient colors={['rgba(19,20,25,0)', colors.background]} locations={[0.4, 1]} style={overEdges} />
          </View>
        ) : null}
        <View style={{ paddingHorizontal: SIDE, paddingTop: 34 }}>
          <Text style={styles.name}>{f.name}</Text>
          <Text style={styles.line}>{f.line}</Text>
          {collectionOf(f.id) && order.about ? (
            <Text style={styles.about} numberOfLines={3}>
              {order.about}
            </Text>
          ) : null}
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
          <Text style={styles.next} numberOfLines={1}>
            {next ? [total.done ? 'Up next' : 'Start here', nameOf(next.item), next.season === undefined ? lineOf(next.item) : `S${next.season} E${next.episode}`, next.from?.duration ? formatRemaining(next.from) : ''].filter(Boolean).join('  ·  ') : total.done ? 'You’re all caught up' : 'Nothing out yet'}
          </Text>
          <Text style={styles.coming} numberOfLines={1}>
            {coming ? ['Coming next', nameOf(coming), countdown(coming.date!)].join('  ·  ') : ' '}
          </Text>
          <View style={styles.buttons} {...tvButtons}>
            {next ? <TvButton primary fill={f.color} icon="play" busy={starting} label={next.from ? 'Resume' : 'Play'} onPress={() => onPlay(next)} /> : null}
            <TvButton icon={listed ? 'checkmark' : 'add'} tint={listed ? colors.success : undefined} label={listLabel} onPress={onList} />
          </View>
          {f.orders.length > 1 ? (
            <View style={styles.buttons}>
              {f.orders.map((o) => (
                <TouchableOpacity key={o.id} style={[styles.tab, o === order && { backgroundColor: colors.brandMuted }]} onPress={() => onOrder(o.id)} accessibilityRole="tab" accessibilityState={{ selected: o === order }}>
                  <Text style={[styles.tabText, o === order && { color: colors.textPrimary }]}>{o.name}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </View>
        {order.chapters.map((c) => (
          <Row key={`${order.id}-${c.name}`} chapter={c} color={f.color} seen={seen} next={next ? itemId(next.item) : undefined} onHold={onHold} />
        ))}
      </ScrollView>
    </View>
  );
}

function Row({ chapter: c, color, seen, next, onHold }: { chapter: Chapter; color: string; seen: Seen; next?: string; onHold: (i: FranchiseItem) => void }) {
  return (
    <View {...tvRow} style={{ paddingTop: 16 }}>
      <Text style={styles.chapter}>
        {c.name}
        <Text style={styles.chapterLine}>{`   ${yearsOf(c.all)}  ·  ${c.items.length ? tallyText(tally(c.items, seen)) : NOT_FOR_KIDS}`}</Text>
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} {...tvSnap(SIDE)} contentContainerStyle={{ paddingHorizontal: SIDE, paddingVertical: 8 }}>
        {c.all.map((i, n) => {
          const s = standingOf(i, seen);
          const may = c.items.includes(i);
          return (
            <Fragment key={itemId(i)}>
              {n ? <View style={[styles.join, { backgroundColor: standingOf(c.all[n - 1], seen).done ? color : colors.surfaceAlt }]} /> : null}
              <View style={may ? undefined : greyedOut} pointerEvents={may ? 'auto' : 'none'} {...({ inert: may ? undefined : true } as object)}>
                <TvPoster title={nameOf(i)} poster={tmdbImageUrl(i.title.poster, 'w342')} sub={lineOf(i)} watched={s.done} note={itemId(i) === next ? 'Up next' : undefined} onPress={() => openTitle(i)} onHold={() => onHold(i)} />
              </View>
            </Fragment>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  art: { position: 'absolute', top: 0, right: 0, width: '62%', height: 300 },
  name: { color: colors.textPrimary, fontSize: 30, lineHeight: 35, fontWeight: '800' },
  line: { color: colors.textSecondary, fontSize: 14, lineHeight: 19, marginTop: 2 },
  about: { color: colors.textPrimary, fontSize: 14, lineHeight: 20, marginTop: 8, maxWidth: 560 },
  count: { color: colors.textPrimary, fontSize: 14, lineHeight: 18, fontWeight: '700', marginTop: 14 },
  bars: { flexDirection: 'row', gap: 4, width: 420, marginTop: 7 },
  bar: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  next: { color: colors.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '600', marginTop: 14, maxWidth: 620 },
  coming: { color: colors.textSecondary, fontSize: 13, lineHeight: 17, marginTop: 3 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  tab: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  tabText: { color: colors.textSecondary, fontSize: 13, lineHeight: 17, fontWeight: '700' },
  chapter: { color: colors.textPrimary, fontSize: 20, lineHeight: 26, fontWeight: '700', paddingHorizontal: SIDE },
  chapterLine: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  join: { width: CARD_GAP, height: 5, marginTop: (CARD * 1.5) / 2 - 2 },
});
