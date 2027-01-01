// What people wrote about a title on TMDB: a row of cards, each opening the whole review.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { tmdbImageUrl } from '../api/tmdb';
import { formatDate } from '../lib/format';
import type { Review } from '../lib/ratings';
import { colors } from '../theme/colors';
import { Sheet } from './Sheet';

const COLOURS = ['#C2455B', '#3F6FD8', '#2F8F6B', '#9A5BC7', '#B9772B', '#2C8CA6'];

export function Reviews({ reviews }: { reviews: Review[] }) {
  const [open, setOpen] = useState<Review | null>(null);
  const [shown, setShown] = useState(false);
  if (!reviews.length) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Reviews</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {reviews.map((r) => (
          <TouchableOpacity
            key={r.id}
            style={styles.card}
            accessibilityLabel={`Review by ${r.who}`}
            onPress={() => {
              setOpen(r);
              setShown(true);
            }}
          >
            <Who r={r} />
            <Text style={styles.text} numberOfLines={4}>
              {r.text.replace(/\n+/g, ' ')}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
      <Sheet visible={shown} onClose={() => setShown(false)} cancel="Close">
        {open ? (
          <View style={styles.whole}>
            <Who r={open} />
            <Text style={styles.wholeText}>{open.text}</Text>
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}

function Who({ r }: { r: Review }) {
  return (
    <View style={styles.who}>
      {r.face ? (
        <Image source={{ uri: tmdbImageUrl(r.face, 'w185') }} style={styles.face} />
      ) : (
        <View style={[styles.face, { backgroundColor: COLOURS[[...r.who].reduce((n, c) => n + c.charCodeAt(0), 0) % COLOURS.length] }]}>
          <Text style={styles.letter}>{[...r.who][0].toUpperCase()}</Text>
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>
          {r.who}
        </Text>
        {r.date ? <Text style={styles.date}>{formatDate(r.date)}</Text> : null}
      </View>
      {r.score ? (
        <View style={styles.score} accessibilityLabel={`${r.score} out of 10`}>
          <Ionicons name="star" size={12} color="#F5C518" />
          <Text style={styles.scoreText}>{r.score}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 18, gap: 10 },
  heading: { color: colors.textPrimary, fontSize: 17, fontWeight: '700', paddingHorizontal: 16 },
  row: { paddingHorizontal: 16, gap: 10 },
  card: { width: 290, backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 10 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  face: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  letter: { color: '#fff', fontSize: 16, fontWeight: '700' },
  name: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  date: { color: colors.textMuted, fontSize: 12 },
  score: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(245,197,24,0.16)', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  scoreText: { color: '#F5C518', fontSize: 13, fontWeight: '800' },
  text: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  whole: { padding: 14, gap: 14 },
  wholeText: { color: colors.textPrimary, fontSize: 15, lineHeight: 23 },
});
