import { Ionicons } from '@expo/vector-icons';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { StatRow, statColumns } from '../../lib/statGroups';
import { colors } from '../../theme/colors';
import { isTv } from '../../tv/tv';
import { styles } from './styles';

export function StatsPanel({ rows, insets, onClose }: { rows: StatRow[]; insets: EdgeInsets; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const two = width >= 760;
  const top = (height < 500 ? 16 : 70) + insets.top;
  return (
    <View style={[styles.stats, { top, right: 16 + insets.right, width: two ? 720 : 360, maxHeight: height - top - insets.bottom - 16 }]}>
      <View style={styles.menuHeader}>
        <Text style={styles.statsTitle}>Stats for nerds</Text>
        {isTv ? null : (
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
            <Ionicons name="close" size={18} color={colors.textSecondary} />
          </Pressable>
        )}
      </View>
      <ScrollView contentContainerStyle={{ flexDirection: 'row', gap: 24 }} focusable={false}>
        {statColumns(rows, two).map((groups, i) => (
          <View key={i} style={{ flex: 1, minWidth: 0, gap: 12 }}>
            {groups.map((g) => (
              <View key={g.name} style={{ gap: 3 }}>
                <Text style={styles.statsHeading}>{g.name.toUpperCase()}</Text>
                {g.rows.map(([k, v]) => (
                  <View key={k} style={styles.statRow}>
                    <Text style={styles.statKey}>{k}</Text>
                    <Text style={styles.statVal} numberOfLines={2}>
                      {v}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
