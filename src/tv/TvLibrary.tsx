// Home and My List on a TV, drawn from what LibraryView has worked out. Home: the highlighted title across the top,
// and rows that stop with the one you're on beneath it. My List: a wall of posters with the letters down the right.
import { Ionicons } from '@expo/vector-icons';
import { Stack } from 'expo-router';
import { ReactNode, RefObject, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LETTERS } from '../components/LetterStrip';
import { colors } from '../theme/colors';
import { tvFirst, tvSnap, tvZone } from './tv';
import { Clock, Hero, HERO_HEIGHT, HeroTarget, SIDE } from './TvParts';

const noHeader = <Stack.Screen options={{ headerShown: false }} />;

/** `row` draws one, and says what it's showing as the remote moves along it. */
export function TvHome<T>({ rows, keyOf, row, first }: { rows: T[]; keyOf: (r: T, i: number) => string; row: (r: T, onFocus: (t: HeroTarget) => void) => ReactNode; first: HeroTarget | null }) {
  const [target, setTarget] = useState<HeroTarget | null>(null);
  return (
    <View style={styles.page}>
      {noHeader}
      <Hero target={target ?? first} />
      <Clock />
      <FlatList
        {...tvSnap(1)}
        style={{ marginTop: HERO_HEIGHT }}
        data={rows}
        keyExtractor={keyOf}
        renderItem={({ item }) => <>{row(item, setTarget)}</>}
        contentContainerStyle={{ paddingTop: 6, paddingBottom: 150 }}
        initialNumToRender={4}
        windowSize={7}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

export function TvChip({ label, icon, on, onPress, name }: { label: string; icon: keyof typeof Ionicons.glyphMap; on?: boolean; onPress: () => void; name?: string }) {
  return (
    <TouchableOpacity style={[styles.chip, on && { backgroundColor: colors.brand }]} onPress={onPress} accessibilityRole="button" accessibilityLabel={name}>
      <Ionicons name={icon} size={16} color={on ? '#fff' : colors.textSecondary} />
      <Text style={[styles.chipText, on && { color: '#fff' }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function TvWall({ title, count, chips, letters, children }: { title: string; count: number; chips: ReactNode; letters?: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.page}>
      {noHeader}
      <Clock />
      <View style={styles.top}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.count}>{count}</Text>
        {chips}
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flex: 1 }} {...tvFirst}>
          {children}
        </View>
        {letters}
      </View>
    </View>
  );
}

/** Landing on a letter goes to it; OK steps onto its first title. */
export function TvLetters({ has, here, onLetter, list }: { has: Set<string>; here?: string; onLetter: (l: string) => number; list: RefObject<FlatList | null> }) {
  const [on, setOn] = useState<string | null>(null);
  // Scrolled some other way since.
  useEffect(() => setOn(null), [here]);
  const now = on ?? here;
  return (
    <View style={styles.letters} {...tvZone} testID="letters">
      {LETTERS.map((l) => (
        <TouchableOpacity
          key={l}
          disabled={!has.has(l)}
          style={[styles.letter, l === now && { backgroundColor: colors.brandMuted }]}
          {...({ dataSet: { tvOn: l === now ? '1' : '0' } } as object)}
          accessibilityLabel={l === '#' ? 'Numbers' : l}
          onFocus={() => {
            if (l === now) return;
            onLetter(l);
            setOn(l);
          }}
          onPress={() => {
            const at = onLetter(l);
            setTimeout(() => (list.current?.getScrollableNode() as HTMLElement | undefined)?.querySelector<HTMLElement>(`[data-tv-item="${at}"]`)?.focus(), 120);
          }}
        >
          <Text style={[styles.letterText, !has.has(l) && { color: colors.textMuted, opacity: 0.5 }, l === now && { color: '#fff', fontWeight: '800' }]}>{l}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export const TvLine = ({ text }: { text?: string }) => <View style={{ paddingHorizontal: SIDE, paddingVertical: 14 }}>{text ? <Text style={styles.line}>{text}</Text> : <ActivityIndicator color={colors.brand} />}</View>;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background, overflow: 'hidden' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 28, paddingTop: 12, paddingBottom: 8, minHeight: 56 },
  title: { color: colors.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '700' },
  count: { color: colors.textMuted, fontSize: 15, fontWeight: '700', marginRight: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  chipText: { color: colors.textSecondary, fontSize: 13, lineHeight: 17, fontWeight: '600' },
  letters: { position: 'absolute', right: 8, top: 0, bottom: 8, width: 36 },
  letter: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 4 },
  letterText: { color: colors.textSecondary, fontSize: 11, lineHeight: 13, fontWeight: '600' },
  line: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
});
