// What every settings page is built from, matching the native apps (native/.../ui/SettingsScreen.kt and
// Components.kt): a plain page header, blue group labels, and cards of rows with a round icon, a line
// of detail and a value, switch or chevron on the right.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, TextInputProps, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTabBarClearance } from '../lib/tabBarClearance';
import { colors } from '../theme/colors';
import { isTv, tvFirst } from '../tv/tv';
import { SIDE } from '../tv/TvParts';
import { ThemedSwitch } from './ThemedSwitch';

type IconName = keyof typeof Ionicons.glyphMap;

/** `icon` marks a top-level page; the others get a back arrow. */
export function SettingsPage({ title, icon, tint = colors.textPrimary, scroll = true, wide, children }: { /** Uses a big screen's width, for a page that lays itself out in columns. */ wide?: boolean; title: string; icon?: IconName; tint?: string; /** Off for a page with its own long list. */ scroll?: boolean; children: React.ReactNode }) {
  const clearance = useTabBarClearance();
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={[styles.header, !!icon && { paddingLeft: 16 }, isTv && { paddingLeft: SIDE }]}>
        {icon ? (
          <Ionicons name={icon} size={20} color={tint} />
        ) : isTv ? null : (
          <Pressable style={styles.back} onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
          </Pressable>
        )}
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        {scroll ? (
          <ScrollView contentContainerStyle={[styles.body, wide && { maxWidth: 1720, overflow: 'hidden' }, isTv && styles.tv, { paddingBottom: clearance + 16 }]} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.body, isTv && styles.tv, { flex: 1 }]}>{children}</View>
        )}
      </View>
    </SafeAreaView>
  );
}

export const GroupLabel = ({ children }: { children: string }) => <Text style={styles.group}>{children}</Text>;

export const Hint = ({ children, color = colors.textSecondary }: { children: React.ReactNode; color?: string }) => <Text style={[styles.hint, { color }]}>{children}</Text>;

/** A card of rows, with a line between each. */
export function CardBlock({ children }: { children: React.ReactNode }) {
  const rows = React.Children.toArray(children);
  return (
    <View style={styles.card}>
      {rows.map((row, i) => (
        <View key={i} style={i > 0 && styles.divider}>
          {row}
        </View>
      ))}
    </View>
  );
}

export function ListRow({
  label,
  detail,
  value,
  icon,
  tint = colors.textSecondary,
  labelColor = colors.textPrimary,
  toggle,
  chevron = toggle === undefined,
  first,
  onPress,
}: {
  label: string;
  detail?: string;
  value?: string;
  icon?: IconName;
  tint?: string;
  labelColor?: string;
  /** Makes the row a switch. */
  toggle?: boolean;
  chevron?: boolean;
  /** Where a TV's remote starts. */
  first?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      {...(first ? tvFirst : undefined)}
      style={(st) => [styles.row, ((st as { hovered?: boolean }).hovered || st.pressed) && { backgroundColor: colors.surfaceAlt }]}
      onPress={onPress}
      accessibilityRole={toggle === undefined ? 'button' : 'switch'}
      accessibilityState={toggle === undefined ? undefined : { checked: toggle }}
    >
      {icon ? (
        <View style={[styles.circle, { backgroundColor: `${tint}26` }]}>
          <Ionicons name={icon} size={18} color={tint} />
        </View>
      ) : null}
      <View style={styles.words}>
        <Text style={[styles.label, { color: labelColor }]}>{label}</Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      {value ? (
        <Text style={styles.value} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {toggle !== undefined ? (
        // The row does the switching, so a tap on the switch isn't counted twice.
        <View pointerEvents="none">
          <ThemedSwitch value={toggle} onValueChange={() => undefined} trackColor={{ false: colors.surfaceAlt, true: `${colors.brand}55` }} activeColor={colors.brand} inactiveColor={colors.textMuted} />
        </View>
      ) : null}
      {chevron ? <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} /> : null}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={styles.input}
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        accessibilityLabel={label}
        {...props}
      />
    </View>
  );
}

/** As wide as the cards it's between. Side by side in a ButtonRow, they share the width. */
export function ActionButton({ label, icon, primary, danger, busy, disabled, onPress }: { label: string; icon?: IconName; primary?: boolean; danger?: boolean; busy?: boolean; disabled?: boolean; onPress: () => void }) {
  const color = danger ? colors.danger : colors.textPrimary;
  return (
    <Pressable
      style={(st) => [styles.button, primary && { backgroundColor: colors.brand }, (disabled || st.pressed) && { opacity: disabled ? 0.45 : 0.8 }]}
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
    >
      {busy ? <ActivityIndicator size="small" color={color} /> : icon ? <Ionicons name={icon} size={18} color={color} /> : null}
      <Text style={[styles.buttonText, { color }, primary && { fontWeight: '800' }]}>{label}</Text>
    </Pressable>
  );
}

export const ButtonRow = ({ children }: { children: React.ReactNode }) => <View style={styles.buttons}>{React.Children.map(children, (c) => (c ? <View style={styles.share}>{c}</View> : null))}</View>;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingLeft: 6, paddingRight: 10 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: colors.textPrimary, fontSize: 20, fontWeight: '700' },
  /** Across the whole screen, as the Android TV app's are. */
  tv: { maxWidth: '100%', paddingHorizontal: SIDE },
  body: { width: '100%', maxWidth: 752, paddingHorizontal: 16, paddingTop: 10, gap: 10 },
  group: { color: colors.brand, fontSize: 14, fontWeight: '700', letterSpacing: 0.5, marginTop: 8 },
  hint: { fontSize: 13, lineHeight: 18 },
  card: { backgroundColor: colors.surface, borderRadius: 14, overflow: 'hidden' },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13 },
  circle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, minWidth: 0 },
  label: { fontSize: 15, fontWeight: '600' },
  detail: { color: colors.textSecondary, fontSize: 12, lineHeight: 16, marginTop: 2 },
  value: { color: colors.textSecondary, fontSize: 14, maxWidth: '55%', flexShrink: 1 },
  fieldLabel: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  // 16px keeps iOS Safari from zooming in on the field
  input: { borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, backgroundColor: colors.surface, color: colors.textPrimary, fontSize: 16 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  share: { flexGrow: 1, flexBasis: 100 },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, paddingHorizontal: 16, borderRadius: 10, backgroundColor: colors.surface },
  buttonText: { fontSize: 14, fontWeight: '600' },
});
