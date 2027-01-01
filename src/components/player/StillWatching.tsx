// Asked after a few episodes played by themselves, so it doesn't play all night.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import type { NextEpisode } from '../../lib/nextEpisode';
import { onTop } from '../../tv/tv';
import { styles } from './styles';

export function StillWatching({ title, next, onYes }: { title: string; next: NextEpisode; onYes: () => void }) {
  return (
    <View style={[styles.errorPanel, { zIndex: 20 }]} {...onTop}>
      <Text style={styles.askLead}>Are you still watching</Text>
      <Text style={styles.askTitle}>{title}?</Text>
      <Text style={styles.errorHint}>
        Next: S{next.season} E{next.episode}
        {next.name ? ` · ${next.name}` : ''}
      </Text>
      <Pressable style={styles.askYes} onPress={onYes}>
        <Ionicons name="play" size={18} color="#fff" />
        <Text style={styles.askYesText}>Continue watching</Text>
      </Pressable>
      <Pressable style={styles.askNo} onPress={() => router.back()}>
        <Text style={styles.upNextHideText}>I’m done</Text>
      </Pressable>
    </View>
  );
}
