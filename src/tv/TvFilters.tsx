// The filter sheet's parts that want a mouse or a finger, done for a remote.
import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ActionSheet } from '../components/ActionSheet';
import { colors } from '../theme/colors';

const Button = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <TouchableOpacity style={styles.button} onPress={onPress}>
    <Text style={styles.text}>{label}</Text>
  </TouchableOpacity>
);

/** A from–to range, a step at a time, as on Android TV. */
export function TvRange({ min, max, step, value: [lo, hi], onValueChange, formatLabel }: { min: number; max: number; step: number; value: [number, number]; onValueChange: (v: [number, number]) => void; formatLabel: (v: number) => string }) {
  // Bigger steps than the slider's, so a remote gets there.
  const jump = step * ((max - min) / step > 40 ? 4 : 1);
  const put = (a: number, b: number) => onValueChange([Math.max(min, a), Math.min(max, b)]);
  return (
    <View style={styles.range}>
      <Button label="From −" onPress={() => put(lo - jump, hi)} />
      <Button label="From +" onPress={() => put(Math.min(lo + jump, hi), hi)} />
      <Button label="To −" onPress={() => put(lo, Math.max(hi - jump, lo))} />
      <Button label="To +" onPress={() => put(lo, hi + jump)} />
      <Text style={styles.now}>{lo <= min && hi >= max ? 'Any' : `${formatLabel(lo)} – ${formatLabel(hi)}`}</Text>
    </View>
  );
}

/** A date, by its year: from the first of January, or up to the end of December. */
export function TvYear({ label, end, value, onChange }: { label: string; end: boolean; value?: string; onChange: (v: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const year = value?.slice(0, 4);
  const years = Array.from({ length: new Date().getFullYear() - 1919 + 2 }, (_, i) => String(1920 + i)).reverse();
  return (
    <View style={{ flex: 1 }}>
      <TouchableOpacity style={styles.year} onPress={() => setOpen(true)}>
        <Text style={styles.text}>{`${label}: ${year ?? 'Any'}`}</Text>
      </TouchableOpacity>
      {open ? (
        <ActionSheet
          visible
          title={end ? 'Released up to' : 'Released from'}
          options={[{ label: 'Any', selected: !year, onPress: () => onChange(undefined) }, ...years.map((y) => ({ label: y, selected: y === year, onPress: () => onChange(y + (end ? '-12-31' : '-01-01')) }))]}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  range: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  button: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20, backgroundColor: colors.surfaceAlt },
  text: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  now: { color: colors.brand, fontSize: 14, fontWeight: '700', marginLeft: 8 },
  year: { paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10, backgroundColor: colors.surfaceAlt },
});
