import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { colors } from '../../theme/colors';
import { styles } from './styles';

export function StatsPanel({ rows, insets, onClose }: { rows: [string, string][]; insets: EdgeInsets; onClose: () => void }) {
  return (
    <View style={[styles.stats, { top: 70 + insets.top, right: 16 + insets.right }]}>
      <View style={styles.menuHeader}>
        <Text style={styles.statsTitle}>Stats for nerds</Text>
        <Pressable onPress={onClose} hitSlop={10}>
          <Ionicons name="close" size={18} color={colors.textSecondary} />
        </Pressable>
      </View>
      {rows.map(([k, v]) => (
        <View key={k} style={styles.statRow}>
          <Text style={styles.statKey}>{k}</Text>
          <Text style={styles.statVal} numberOfLines={2}>
            {v}
          </Text>
        </View>
      ))}
    </View>
  );
}
