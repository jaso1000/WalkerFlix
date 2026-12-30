import { Ionicons } from '@expo/vector-icons';
import { Image, Pressable, Text, View } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import type { NextEpisode } from '../../lib/nextEpisode';
import { styles } from './styles';

export function UpNextCard({ next, short, playText, bottom, insets, onPlay, onHide }: { next: NextEpisode; short: boolean; playText: string; bottom: number; insets: EdgeInsets; onPlay: () => void; onHide: () => void }) {
  return (
    <View style={[styles.upNext, short && styles.upNextShort, { bottom, right: 24 + insets.right }]}>
      <Pressable style={short ? styles.upNextSide : styles.upNextImage} onPress={onPlay} accessibilityLabel="Play next episode">
        {next.image ? <Image source={{ uri: `https://image.tmdb.org/t/p/w780${next.image}` }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
      </Pressable>
      <View style={[styles.upNextBody, short && { flex: 1, padding: 0 }]}>
        <Text style={styles.upNextLabel}>UP NEXT</Text>
        <Text style={[styles.upNextTitle, short && { fontSize: 16 }]} numberOfLines={short ? 1 : 2}>
          {next.name || `Episode ${next.episode}`}
        </Text>
        <Text style={styles.upNextMeta}>
          S{next.season} E{next.episode}
          {next.runtime ? ` · ${next.runtime} min` : ''}
        </Text>
        <View style={styles.upNextRow}>
          <Pressable style={styles.upNextPlay} onPress={onPlay}>
            <Ionicons name="play" size={16} color="#fff" />
            <Text style={styles.upNextPlayText}>{playText}</Text>
          </Pressable>
          <Pressable style={styles.upNextHide} onPress={onHide}>
            <Text style={styles.upNextHideText}>Hide</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
