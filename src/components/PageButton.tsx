// The small buttons under Play on a title's page, one row of them. On a phone the icon goes above a
// short label, so all five fit; `full` is what it's called where there's room, and what's read aloud.
// The Android app's is PageButton in native/.../ui/DetailScreen.kt: change them together.
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, useWindowDimensions } from 'react-native';
import { colors } from '../theme/colors';
import { HoldCard } from './HoldCard';

export function PageButton({ label, full = label, icon, tint, busy, onPress, onHold }: { label: string; full?: string; icon: keyof typeof Ionicons.glyphMap; tint?: string; busy?: boolean; onPress: () => void; onHold?: () => void }) {
  const { width } = useWindowDimensions();
  const roomy = width >= 680;
  const props = { style: [styles.button, width < 1000 && styles.stacked], accessibilityRole: 'button' as const, accessibilityLabel: full, disabled: busy, onPress };
  const inside = (
    <>
      {busy ? <ActivityIndicator size={18} color={colors.textPrimary} /> : <Ionicons name={icon} size={18} color={tint ?? colors.textPrimary} />}
      <Text style={[styles.text, !roomy && styles.small]} numberOfLines={1}>
        {roomy ? full.replace(/ options$/, '') : label}
      </Text>
    </>
  );
  return onHold ? (
    <HoldCard {...props} onHold={onHold}>
      {inside}
    </HoldCard>
  ) : (
    <TouchableOpacity {...props}>{inside}</TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { flex: 1, minWidth: 0, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderRadius: 10, paddingVertical: 11, paddingHorizontal: 6 },
  stacked: { flexDirection: 'column', gap: 5, paddingVertical: 9, paddingHorizontal: 2 },
  text: { color: colors.textPrimary, fontWeight: '600', fontSize: 13 },
  small: { fontSize: 11 },
});
