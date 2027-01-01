import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { colors } from '../../theme/colors';
import { onTop } from '../../tv/tv';
import { styles } from './styles';

export function ErrorPanel({ error, fileName, onAnother }: { error: string; fileName: string; onAnother?: () => void }) {
  return (
    <View style={styles.errorPanel} {...onTop}>
      <Ionicons name="alert-circle-outline" size={40} color={colors.danger} />
      <Text style={styles.errorTitle}>Playback stopped</Text>
      <Text style={styles.errorText}>{error}</Text>
      <Text style={styles.errorHint}>{fileName}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }}>
        {onAnother ? (
          <Pressable style={styles.errorButton} onPress={onAnother}>
            <Text style={styles.errorButtonText}>Try another release</Text>
          </Pressable>
        ) : null}
        <Pressable style={[styles.errorButton, onAnother && { backgroundColor: colors.surface }]} onPress={() => router.back()}>
          <Text style={styles.errorButtonText}>Go back</Text>
        </Pressable>
      </View>
    </View>
  );
}
