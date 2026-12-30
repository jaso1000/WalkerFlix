// Reloads what's on the page: browsers have no pull-to-refresh for `RefreshControl` to use.
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, TouchableOpacity } from 'react-native';

export function WebRefreshButton({ onPress, tint }: { onPress: () => void; tint: string }) {
  return (
    <TouchableOpacity style={styles.button} onPress={onPress} accessibilityLabel="Refresh">
      <Ionicons name="refresh" size={20} color={tint} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { padding: 8 },
});
