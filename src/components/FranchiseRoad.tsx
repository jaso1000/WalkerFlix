// One chapter's titles as posters along a winding road: left to right, then back again, so the line
// between them is always the next one to watch. The stretch you've done takes the franchise's colour.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { tmdbImageUrl } from '../api/tmdb';
import { countdown, FranchiseItem, greyedOut, itemId, lineOf, nameOf, NOT_FOR_KIDS, openTitle, Seen, standingOf } from '../lib/franchises';
import { chunk } from '../lib/responsive';
import { colors } from '../theme/colors';
import { HoldCard } from './HoldCard';

const CAPTION = 62;
const ROW_GAP = 18;
const LINE = 6;
const TURN = 20;
const ROAD = '#2C2F3B';

export function roadFit(width: number) {
  const wide = width >= 680;
  const pad = wide ? 40 : 34;
  const gap = wide ? 30 : 18;
  const room = width - pad * 2;
  const columns = Math.max(wide ? 4 : 3, Math.floor((room + gap) / ((wide ? 138 : 104) + gap)));
  return { pad, gap, columns, card: Math.floor((room - gap * (columns - 1)) / columns) };
}

export function FranchiseRoad({ items, first, width, color, seen, next, onHold }: { items: FranchiseItem[]; first: number; width: number; color: string; seen: Seen; next?: string; onHold: (i: FranchiseItem) => void }) {
  const { pad, gap, columns, card } = roadFit(width);
  const poster = card * 1.5;
  const rowHeight = poster + CAPTION + ROW_GAP;
  const rows = chunk(items, columns);
  const done = items.map((i) => !i.locked && standingOf(i, seen).done);
  const lineTop = poster / 2 - LINE / 2;
  return (
    <View style={{ paddingHorizontal: pad }}>
      {rows.map((row, r) => {
        const back = r % 2 === 1;
        // Where the nth of this row sits, from the left.
        const x = (n: number) => (back ? columns - 1 - n : n) * (card + gap);
        const end = r * columns + row.length - 1;
        return (
          <View key={r} style={{ height: r === rows.length - 1 ? poster + CAPTION : rowHeight }}>
            {row.slice(1).map((_, n) => (
              <View key={n} style={{ position: 'absolute', top: lineTop, height: LINE, width: gap, left: Math.min(x(n), x(n + 1)) + card, backgroundColor: done[r * columns + n] ? color : ROAD }} />
            ))}
            {r < rows.length - 1 ? (
              <View
                style={{
                  position: 'absolute',
                  top: lineTop,
                  height: rowHeight + LINE,
                  width: TURN,
                  borderColor: done[end] ? color : ROAD,
                  borderTopWidth: LINE,
                  borderBottomWidth: LINE,
                  ...(back ? { left: -TURN, borderLeftWidth: LINE, borderTopLeftRadius: TURN, borderBottomLeftRadius: TURN } : { right: -TURN, borderRightWidth: LINE, borderTopRightRadius: TURN, borderBottomRightRadius: TURN }),
                }}
              />
            ) : null}
            {row.map((item, n) => (
              <View key={itemId(item)} style={{ position: 'absolute', top: 0, left: x(n), width: card }}>
                <Poster item={item} number={first + r * columns + n} width={card} color={color} seen={seen} next={itemId(item) === next} onHold={() => onHold(item)} />
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

function Poster({ item, number, width, color, seen, next, onHold }: { item: FranchiseItem; number: number; width: number; color: string; seen: Seen; next: boolean; onHold: () => void }) {
  if (item.locked)
    return (
      <View aria-disabled accessibilityLabel={`${number}. ${nameOf(item)}, ${NOT_FOR_KIDS.toLowerCase()}`}>
        <View style={[styles.poster, { width, height: width * 1.5 }]}>
          {item.title.poster ? <Image source={{ uri: tmdbImageUrl(item.title.poster) }} style={[StyleSheet.absoluteFill, greyedOut]} cachePolicy="memory-disk" /> : null}
          <View style={styles.corner}>
            <Text style={styles.number}>{number}</Text>
          </View>
          <Ionicons name="lock-closed" size={24} color={colors.textSecondary} />
        </View>
        <Text style={[styles.title, { color: colors.textMuted }]} numberOfLines={2}>
          {nameOf(item)}
        </Text>
        <Text style={styles.line}>{item.year ?? item.title.year}</Text>
      </View>
    );
  const { done, part } = standingOf(item, seen);
  const waiting = !done && item.state !== 'out';
  const uri = tmdbImageUrl(item.title.poster);
  return (
    <HoldCard activeOpacity={0.8} onPress={() => openTitle(item)} onHold={onHold} accessibilityRole="button" accessibilityLabel={`${number}. ${nameOf(item)}${item.part ? `, ${item.part}` : ''}${done ? ', watched' : ''}`}>
      <View style={[styles.poster, { width, height: width * 1.5 }, next && { borderWidth: 3, borderColor: color }]}>
        {uri ? <Image source={{ uri }} style={[StyleSheet.absoluteFill, waiting && { opacity: 0.45 }]} cachePolicy="memory-disk" recyclingKey={uri} /> : <Text style={styles.noPoster}>{nameOf(item)}</Text>}
        {done ? <View style={styles.dim} /> : null}
        <View style={styles.corner}>
          <Text style={styles.number}>{number}</Text>
        </View>
        {done ? (
          <View style={styles.tick}>
            <Ionicons name="checkmark" size={14} color={colors.background} />
          </View>
        ) : null}
        {waiting && item.state === 'soon' && item.date ? (
          <View style={styles.wait}>
            <Text style={styles.waitText}>{countdown(item.date)}</Text>
          </View>
        ) : null}
        {part > 0 && !done ? (
          <View style={styles.track}>
            <View style={{ width: `${Math.max(3, part * 100)}%`, height: 4, backgroundColor: colors.brand }} />
          </View>
        ) : null}
      </View>
      <Text style={styles.title} numberOfLines={2}>
        {nameOf(item)}
      </Text>
      <Text style={[styles.line, item.state === 'theatres' && !done && { color: colors.accent }]} numberOfLines={1}>
        {lineOf(item)}
      </Text>
    </HoldCard>
  );
}

const styles = StyleSheet.create({
  poster: { borderRadius: 10, overflow: 'hidden', backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  noPoster: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', textAlign: 'center', padding: 8 },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(19,20,25,0.45)' },
  corner: { position: 'absolute', top: 0, left: 0, minWidth: 26, paddingHorizontal: 7, paddingVertical: 4, borderBottomRightRadius: 8, backgroundColor: 'rgba(19,20,25,0.82)', alignItems: 'center' },
  number: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },
  tick: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
  wait: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingVertical: 6, backgroundColor: 'rgba(19,20,25,0.82)', alignItems: 'center' },
  waitText: { color: colors.textPrimary, fontSize: 13, fontWeight: '800' },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: 'rgba(0,0,0,0.55)' },
  title: { color: colors.textPrimary, fontSize: 13, lineHeight: 17, fontWeight: '600', marginTop: 6 },
  line: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
});
