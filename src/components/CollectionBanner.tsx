// On a film's page: the collection it's part of, and how far through it you are. Opens as a franchise does.
// The Android apps' is CollectionBanner in native/.../ui/FranchiseScreens.kt.
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { tmdbImageUrl } from '../api/tmdb';
import { Franchise, itemsOf, tally, tallyText, useSeen } from '../lib/franchises';
import { State } from '../lib/watchState';
import { colors, overEdges } from '../theme/colors';
import { isTv } from '../tv/tv';
import { SIDE } from '../tv/TvParts';

/** "Part of the Avengers Collection", whether or not its name starts with The. */
export const partOf = (name: string) => `Part of the ${name.replace(/^The /, '')}`;

/** So thin a strip from the very top would be sky and hair: faces are a little further down. */
const FACES = { top: '25%', left: '50%' } as const;

export function CollectionBanner({ f, watch }: { f: Franchise; watch: State }) {
  const seen = useSeen(watch);
  const t = tally(itemsOf(f.orders[0]), seen);
  const title = partOf(f.name);
  return (
    <TouchableOpacity style={[styles.card, isTv && styles.tv]} onPress={() => router.push(`/franchises/${f.id}` as never)} accessibilityRole="button" accessibilityLabel={title}>
      {f.art ? <Image source={{ uri: isTv ? `https://image.tmdb.org/t/p/w1280${f.art}` : tmdbImageUrl(f.art, 'w780') }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={FACES} cachePolicy="memory-disk" /> : null}
      <LinearGradient colors={['rgba(19,20,25,0.95)', 'rgba(19,20,25,0.7)', 'rgba(19,20,25,0.1)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={overEdges} />
      <Text style={[styles.kicker, { color: f.color }]}>Collection</Text>
      <Text style={styles.title} numberOfLines={2}>
        {title}
      </Text>
      <Text style={styles.line}>{[f.line, t.done ? tallyText(t) : null].filter(Boolean).join(' · ')}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginTop: 16, height: 132, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.surface, justifyContent: 'center', paddingHorizontal: 18 },
  tv: { marginHorizontal: SIDE, marginTop: 10, marginBottom: 14, height: 124 },
  kicker: { fontSize: 12, fontWeight: '700' },
  title: { color: colors.textPrimary, fontSize: 20, lineHeight: 25, fontWeight: '800', marginTop: 2, maxWidth: '80%' },
  line: { color: 'rgba(255,255,255,0.75)', fontSize: 13, fontWeight: '600', marginTop: 4 },
});
