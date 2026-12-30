import { Text, View } from 'react-native';
import { PlayerPrefs, SUB_COLOR, SUB_SCALE } from '../../lib/subtitlePrefs';
import { styles } from './styles';

export function SubtitleText({ text, prefs, small, bottom }: { text: string; prefs: PlayerPrefs; small: boolean; bottom: number }) {
  return (
    <View style={[styles.cueWrap, { bottom }]} pointerEvents="none">
      <Text
        style={[
          styles.cue,
          { fontSize: (small ? 17 : 24) * SUB_SCALE[prefs.subSize], lineHeight: (small ? 23 : 32) * SUB_SCALE[prefs.subSize], color: SUB_COLOR[prefs.subColor] },
          prefs.subLook === 'box' ? null : styles.cueNoBox,
          prefs.subLook === 'outline' ? styles.cueOutline : prefs.subLook === 'shadow' ? styles.cueShadow : null,
        ]}
      >
        {text}
      </Text>
    </View>
  );
}
