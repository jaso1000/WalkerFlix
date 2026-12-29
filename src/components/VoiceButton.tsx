// Mic button for a search bar - see src/lib/voiceSearch.ts. Renders nothing where voice search
// isn't available. Turns red while listening; tap again to stop.
import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Platform, Pressable, PressableStateCallbackType, StyleSheet } from 'react-native';
import { useVoiceSearch } from '../lib/voiceSearch';
import { colors } from '../theme/colors';

export function VoiceButton({ onText, size = 18, tvFocus, autoStart }: { onText: (text: string, final: boolean) => void; size?: number; tvFocus?: boolean; autoStart?: boolean }) {
  const { available, listening, start } = useVoiceSearch(onText);
  // Opened from a "Voice search" button: start listening straight away.
  useEffect(() => {
    if (autoStart && available) void start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!available) return null;
  return (
    <Pressable
      onPress={() => void start()}
      accessibilityLabel={listening ? 'Stop voice search' : 'Voice search'}
      hitSlop={8}
      focusable={Platform.isTV ? true : undefined}
      hasTVPreferredFocus={tvFocus}
      style={(st: PressableStateCallbackType) => [styles.btn, listening && styles.on, (st as { focused?: boolean }).focused && styles.focused]}
    >
      <Ionicons name={listening ? 'mic' : 'mic-outline'} size={size} color={listening ? '#fff' : colors.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { padding: 6, borderRadius: 999, borderWidth: 2, borderColor: 'transparent' },
  on: { backgroundColor: colors.danger },
  focused: { borderColor: '#fff' },
});
