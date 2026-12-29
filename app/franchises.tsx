// Franchises: every title of a big series in the order to watch it. Each card shows how far you are.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, Stack } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { tmdbImageUrl } from '../src/api/tmdb';
import { HeaderTitle } from '../src/components/HeaderTitle';
import { sectionErrorBoundary } from '../src/components/SectionErrorBoundary';
import { useProfiles } from '../src/context/ProfilesContext';
import { useSectionNames } from '../src/context/SectionNamesContext';
import { Franchise, greyedOut, itemsOf, lastWatched, NOT_FOR_KIDS, Seen, tally, tallyText, useFranchises, useSeen } from '../src/lib/franchises';
import { chunk, useContentWidth } from '../src/lib/responsive';
import { SECTION_META } from '../src/lib/sectionMeta';
import { useTabBarClearance } from '../src/lib/tabBarClearance';
import { useWatchState } from '../src/lib/watchState';
import { colors } from '../src/theme/colors';

export const ErrorBoundary = sectionErrorBoundary('Franchises', colors.franchises);

export default function FranchisesScreen() {
  const { names } = useSectionNames();
  const { activeProfileId } = useProfiles();
  const clearance = useTabBarClearance();
  const width = useContentWidth();
  const { all, error, retry } = useFranchises();
  const seen = useSeen(useWatchState(activeProfileId));

  // The ones you're in the middle of come first, latest first.
  const started = (all ?? [])
    .filter((f) => !f.locked)
    .map((f) => ({ f, t: tally(itemsOf(f.orders[0]), seen), at: lastWatched(itemsOf(f.orders[0]), seen) }))
    .filter((x) => x.at > 0 && x.t.done < x.t.of)
    .sort((a, b) => b.at - a.at)
    .slice(0, 3)
    .map((x) => x.f);
  const rest = (all ?? []).filter((f) => !started.includes(f)).sort((a, b) => Number(!!a.locked) - Number(!!b.locked)); // the ones you can open come first
  const shelves = [...new Set(rest.map((f) => f.shelf))].map((name) => ({ name, list: rest.filter((f) => f.shelf === name) }));
  const columns = width >= 1300 ? 4 : width >= 900 ? 3 : width >= 560 ? 2 : 1;
  const shelf = (name: string, list: Franchise[]) => (
    <View key={name} style={styles.shelf}>
      <Text style={styles.shelfName}>{name}</Text>
      {chunk(list, columns).map((row, i) => (
        <View key={i} style={styles.row}>
          {row.map((f) => (
            <Card key={f.id} f={f} seen={seen} height={columns === 1 ? 142 : 168} />
          ))}
          {Array.from({ length: columns - row.length }, (_, n) => (
            <View key={n} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackVisible: false,
          headerLeft: () => null,
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerTintColor: colors.textPrimary,
          headerTitleAlign: 'left',
          headerTitle: () => <HeaderTitle icon={SECTION_META.franchises.icon} tint={colors.franchises} title={names.franchises} />,
        }}
      />
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: clearance + 24 }]}>
        {error ? (
          <View style={{ gap: 12, alignItems: 'flex-start' }}>
            <Text style={styles.error}>{error}</Text>
            <TouchableOpacity onPress={retry} style={styles.again}>
              <Text style={styles.againText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : !all ? (
          <ActivityIndicator color={colors.franchises} style={{ marginTop: 40 }} />
        ) : (
          <>
            {!all.length ? <Text style={styles.empty}>Nothing here suits this profile yet.</Text> : null}
            {started.length ? shelf('Carry on', started) : null}
            {shelves.map((s) => shelf(s.name, s.list))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Card({ f, seen, height }: { f: Franchise; seen: Seen; height: number }) {
  if (f.locked)
    return (
      <View style={[styles.card, { height }]} aria-disabled accessibilityLabel={`${f.name}, ${NOT_FOR_KIDS.toLowerCase()}`}>
        {f.art ? <Image source={{ uri: tmdbImageUrl(f.art, 'w780') }} style={[StyleSheet.absoluteFill, greyedOut]} contentFit="cover" contentPosition="top" cachePolicy="memory-disk" /> : null}
        <Ionicons name="lock-closed" size={18} color={colors.textSecondary} style={styles.lock} />
        <View style={styles.words}>
          <Text style={[styles.name, { color: colors.textSecondary }]} numberOfLines={1}>
            {f.name}
          </Text>
          <Text style={[styles.line, { color: colors.textSecondary }]}>{NOT_FOR_KIDS}</Text>
        </View>
      </View>
    );
  const t = tally(itemsOf(f.orders[0]), seen);
  const all = t.of > 0 && t.done >= t.of;
  return (
    <Pressable style={({ pressed }) => [styles.card, { height }, pressed && { opacity: 0.85 }]} onPress={() => router.push(`/franchises/${f.id}` as never)} accessibilityRole="button" accessibilityLabel={`${f.name}, ${tallyText(t)}`}>
      {f.art ? <Image source={{ uri: tmdbImageUrl(f.art, 'w780') }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" cachePolicy="memory-disk" /> : null}
      <LinearGradient colors={['rgba(19,20,25,0.05)', 'rgba(19,20,25,0.55)', 'rgba(19,20,25,0.96)']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      {all ? (
        <View style={styles.tick}>
          <Ionicons name="checkmark" size={16} color={colors.background} />
        </View>
      ) : null}
      <View style={styles.words}>
        <Text style={styles.name} numberOfLines={1}>
          {f.name}
        </Text>
        <Text style={styles.line} numberOfLines={1}>
          {t.done ? tallyText(t) : `${t.of} to watch`}
        </Text>
      </View>
      <View style={styles.track}>
        <View style={{ width: `${t.of ? (t.done / t.of) * 100 : 0}%`, height: 4, backgroundColor: f.color }} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  list: { padding: 16, gap: 26 },
  shelf: { gap: 12 },
  shelfName: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 12 },
  card: { flex: 1, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surface, justifyContent: 'flex-end' },
  words: { paddingHorizontal: 14, paddingBottom: 14 },
  name: { color: colors.textPrimary, fontSize: 19, fontWeight: '800' },
  line: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600', marginTop: 2 },
  track: { height: 4, backgroundColor: 'rgba(255,255,255,0.14)' },
  tick: { position: 'absolute', top: 10, right: 10, width: 28, height: 28, borderRadius: 14, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' },
  error: { color: colors.danger, fontSize: 14 },
  lock: { position: 'absolute', top: 12, right: 12 },
  empty: { color: colors.textSecondary, fontSize: 15 },
  again: { backgroundColor: colors.surface, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 11 },
  againText: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
});
