// The slim bar shown while skipping with the controls hidden: just where you are, as on a TV.
import { LinearGradient } from 'expo-linear-gradient';
import { Text, View } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { styles } from './styles';
import { clock } from './words';

export function PeekBar({ at, duration, bottomGap, insets }: { at: number; duration: number; bottomGap: number; insets: EdgeInsets }) {
  const share = duration ? (at / duration) * 100 : 0;
  return (
    <LinearGradient
      colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.8)']}
      style={[styles.peek, { paddingBottom: 24 + bottomGap, paddingLeft: 24 + insets.left, paddingRight: 24 + insets.right }]}
      pointerEvents="none"
    >
      <Text style={styles.peekTime}>{clock(at)}</Text>
      <View style={styles.peekBar} accessibilityLabel="Position">
        <View style={styles.barTrack}>
          <View style={[styles.barFill, { width: `${share}%` }]} />
        </View>
        <View style={[styles.knob, { left: `${share}%` }]} />
      </View>
      <Text style={styles.peekTime}>{duration ? clock(duration) : '--:--'}</Text>
    </LinearGradient>
  );
}
