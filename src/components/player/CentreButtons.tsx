// Previous / play-pause / next in the middle, like Plex.
import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import { styles } from './styles';

interface Props {
  playing: boolean;
  small: boolean;
  onToggle: () => void;
  /** Left out for a film, as is onNext. */
  onPrevious?: () => void;
  /** null: there's nothing after this, so it's greyed out. */
  onNext?: (() => void) | null;
  previousLabel: string;
  nextLabel: string;
}

export function CentreButtons({ playing, small, onToggle, onPrevious, onNext, previousLabel, nextLabel }: Props) {
  return (
    <View style={styles.centre} pointerEvents="box-none">
      <View style={[styles.transport, small && { gap: 28 }]}>
        {onPrevious ? (
          <Pressable style={styles.sideCircle} onPress={onPrevious} hitSlop={8} accessibilityLabel={previousLabel}>
            <Ionicons name="play-skip-back" size={26} color="#fff" />
          </Pressable>
        ) : null}
        <Pressable style={styles.bigPlay} onPress={onToggle} accessibilityLabel={playing ? 'Pause' : 'Play'}>
          <Ionicons name={playing ? 'pause' : 'play'} size={40} color="#fff" style={playing ? undefined : { marginLeft: 5 }} />
        </Pressable>
        {onNext !== undefined ? (
          <Pressable
            style={[styles.sideCircle, !onNext && { opacity: 0.35 }]}
            disabled={!onNext}
            onPress={() => onNext?.()}
            hitSlop={8}
            accessibilityLabel={nextLabel}
          >
            <Ionicons name="play-skip-forward" size={26} color="#fff" />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
