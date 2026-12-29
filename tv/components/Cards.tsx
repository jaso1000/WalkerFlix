// The TV poster tile used across Discover, search, filmographies and My List. Colours come from the
// shared palette (src/theme/colors).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../../src/theme/colors';
import { HeroTarget, setHeroTarget } from '../lib/hero';
import { FocusCard } from './FocusCard';

export const POSTER_W = 128;
export const POSTER_H = 192;

export interface Badge {
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}

/**
 * Discover's poster card at TV size: the poster with a round status badge in its corner (the same
 * icons and colours as the phone's libraryStatus badges), then the title on up to two lines and one
 * line of detail under it.
 */
export function PosterTile({
  title,
  poster,
  recyclingKey,
  subtitle,
  badge,
  onPress,
  onLongPress,
  onFocus,
  preferredFocus,
  progress,
  hero,
}: {
  title: string;
  poster?: string;
  recyclingKey: string;
  subtitle?: React.ReactNode;
  badge?: Badge;
  onPress?: () => void;
  onLongPress?: () => void;
  onFocus?: () => void;
  preferredFocus?: boolean;
  /** 0-1: a thin bar along the bottom of the poster (Continue Watching). */
  progress?: number;
  /** Show this title in the page's hero (tv/components/Hero.tsx) while focused. */
  hero?: HeroTarget;
}) {
  return (
    <View style={{ width: POSTER_W }}>
      <FocusCard
        style={styles.poster}
        onPress={onPress}
        onLongPress={onLongPress}
        onFocus={() => {
          if (hero) setHeroTarget(hero);
          onFocus?.();
        }}
        preferredFocus={preferredFocus}
        focusMargin={16}
      >
        {poster ? (
          <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" recyclingKey={recyclingKey} transition={120} />
        ) : (
          <Text style={styles.posterFallback} numberOfLines={4}>
            {title}
          </Text>
        )}
        {badge ? (
          <View style={[styles.badge, { backgroundColor: badge.color }]}>
            <Ionicons name={badge.icon} size={14} color={colors.background} />
          </View>
        ) : null}
        {progress ? <ProgressBar value={progress} /> : null}
      </FocusCard>
      <Text style={styles.cardTitle} numberOfLines={2}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={styles.cardSub} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

function ProgressBar({ value }: { value: number }) {
  return (
    <View style={styles.progTrack}>
      <View style={[styles.progFill, { width: `${Math.max(3, Math.min(100, value * 100))}%` }]} />
    </View>
  );
}

export const EPISODE_W = 224;
const EPISODE_H = 126;

/** An episode: its 16:9 still with watched/progress on it, then "3. Title" and one line of detail. */
export function EpisodeTile({
  title,
  still,
  recyclingKey,
  subtitle,
  badge,
  progress,
  dim,
  onPress,
  onLongPress,
  preferredFocus,
}: {
  title: string;
  still?: string;
  recyclingKey: string;
  subtitle?: string;
  badge?: Badge;
  progress?: number;
  /** Not aired yet. */
  dim?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  preferredFocus?: boolean;
}) {
  return (
    <View style={{ width: EPISODE_W, opacity: dim ? 0.55 : 1 }}>
      <FocusCard style={styles.still} onPress={onPress} onLongPress={onLongPress} preferredFocus={preferredFocus} focusMargin={16}>
        {still ? (
          <Image source={{ uri: still }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" recyclingKey={recyclingKey} transition={120} />
        ) : (
          <Ionicons name="tv-outline" size={30} color={colors.textMuted} />
        )}
        {badge ? (
          <View style={[styles.badge, { backgroundColor: badge.color }]}>
            <Ionicons name={badge.icon} size={14} color={colors.background} />
          </View>
        ) : null}
        {progress ? <ProgressBar value={progress} /> : null}
      </FocusCard>
      <Text style={styles.cardTitle} numberOfLines={1}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={styles.cardSub} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  still: { width: EPISODE_W, height: EPISODE_H, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceAlt },
  progTrack: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: 'rgba(0,0,0,0.55)' },
  progFill: { height: 4, backgroundColor: colors.brand },
  poster: { width: POSTER_W, height: POSTER_H, alignItems: 'center', justifyContent: 'center' },
  posterFallback: { color: colors.textSecondary, fontSize: 14, textAlign: 'center', padding: 10 },
  badge: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', marginTop: 9, lineHeight: 18 },
  cardSub: { color: colors.textSecondary, fontSize: 12, marginTop: 3 },
  cardWhen: { color: colors.textPrimary },
  wide: { width: 300, height: 104, padding: 14, backgroundColor: colors.surfaceAlt },
  wideTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  wideSub: { color: colors.textSecondary, fontSize: 12, marginTop: 3 },
  track: { height: 5, borderRadius: 3, backgroundColor: colors.border, marginTop: 12, overflow: 'hidden' },
  fill: { height: 5, borderRadius: 3 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 7, gap: 10 },
  meta: { color: colors.textMuted, fontSize: 11 },
});
