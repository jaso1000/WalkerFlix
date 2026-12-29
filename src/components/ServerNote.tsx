// "Saved on the server" on a title's or episode's page, above Play. Pressing it opens the keep menu.
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { serverNote } from '../lib/keep';
import { colors } from '../theme/colors';

export function ServerNote({ note, onPress }: { note: ReturnType<typeof serverNote>; onPress?: () => void }) {
  if (!note) return null;
  const tint = note.done ? colors.success : colors.accent;
  return (
    <Pressable style={[styles.card, { borderColor: `${tint}99`, backgroundColor: `${tint}24` }]} onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}>
      <Ionicons name={note.done ? 'server' : 'server-outline'} size={20} color={tint} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.title, { color: tint }]}>{note.title}</Text>
        {note.detail ? <Text style={styles.detail}>{note.detail}</Text> : null}
        {note.percent !== undefined ? <SavedBar percent={note.percent} tint={tint} style={{ marginTop: 6 }} /> : null}
      </View>
      {note.done ? <Ionicons name="checkmark-circle" size={20} color={tint} /> : null}
    </Pressable>
  );
}

export const SavedBar = ({ percent, tint, style }: { percent: number; tint: string; style?: object }) => (
  <View style={[styles.track, style]}>
    <View style={{ height: '100%', width: `${Math.max(0, Math.min(100, percent))}%`, backgroundColor: tint }} />
  </View>
);

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
  title: { fontSize: 14, fontWeight: '800' },
  detail: { color: colors.textPrimary, fontSize: 13, lineHeight: 18, marginTop: 1 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
});
