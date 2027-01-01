// The menu over the picture, and what's in the settings one.
import { Ionicons } from '@expo/vector-icons';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { PlayerPrefs, PREF_LABEL } from '../../lib/subtitlePrefs';
import { colors } from '../../theme/colors';
import { isTv, onTop, tvFirst } from '../../tv/tv';
import { styles } from './styles';
import type { MenuName, Quality } from './types';
import { QUALITY_LABEL, signed } from './words';

export interface MenuItem {
  key: string;
  label: string;
  on: boolean;
  pick: () => void;
}

const TITLES: Record<MenuName, string> = { audio: 'Audio', quality: 'Quality', settings: 'Player settings', chapters: 'Chapters', subtitles: 'Subtitles' };

export function PlayerMenu({ menu, items, bottom, insets, onClose }: { menu: MenuName; items: MenuItem[]; bottom: number; insets: EdgeInsets; onClose: () => void }) {
  return (
    <View style={[styles.menu, { bottom, right: 16 + insets.right }]} {...onTop}>
      <View style={styles.menuHeader}>
        <Text style={styles.menuTitle}>{TITLES[menu]}</Text>
        {isTv ? null : (
          <Pressable onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={20} color={colors.textSecondary} />
          </Pressable>
        )}
      </View>
      {menu === 'audio' && !isTv ? <Text style={styles.menuHint}>Converted to stereo for the browser. The phone and TV apps play the original.</Text> : null}
      <ScrollView style={{ maxHeight: 300 }}>
        {menu === 'settings' ? <Text style={styles.menuHint}>Press a setting to change it. Saved to your profile.</Text> : null}
        {menu === 'quality' ? <Text style={styles.menuHint}>Lower it if the picture freezes or keeps loading.</Text> : null}
        {items.map((item) => (
          <Pressable key={item.key} {...(item.on ? tvFirst : undefined)} style={[styles.menuItem, item.on && styles.menuItemOn]} onPress={item.pick}>
            <Text style={[styles.menuText, item.on && { color: '#fff', fontWeight: '700' }]} numberOfLines={2}>
              {item.label}
            </Text>
            {item.on ? <Ionicons name="checkmark" size={18} color={colors.brand} /> : null}
          </Pressable>
        ))}
        {menu === 'audio' && !items.length ? <Text style={styles.menuHint}>Only one audio track.</Text> : null}
      </ScrollView>
    </View>
  );
}

const cycle = <T,>(list: readonly T[], v: T): T => list[(list.indexOf(v) + 1) % list.length];

export function settingsItems({
  prefs, updatePrefs, quality, stats, setStats, isEpisode, subDelay, setSubDelay, audioDelay, changeAudioDelay, setMenu,
}: {
  prefs: PlayerPrefs;
  updatePrefs: (patch: Partial<PlayerPrefs>) => void;
  quality: Quality;
  stats: boolean;
  setStats: (on: boolean) => void;
  isEpisode: boolean;
  subDelay: number;
  setSubDelay: (change: (d: number) => number) => void;
  audioDelay: number;
  changeAudioDelay: (by: number) => void;
  setMenu: (menu: MenuName | null) => void;
}): MenuItem[] {
  return [
    { key: 'quality', label: `Quality: ${QUALITY_LABEL[quality]}`, on: false, pick: () => setMenu('quality') },
    { key: 'stats', label: `Stats for nerds: ${stats ? 'On' : 'Off'}`, on: false, pick: () => (setStats(!stats), setMenu(null)) },
    ...(isEpisode ? [{ key: 'autoplay', label: `Auto-play next episode: ${prefs.autoPlay ? 'On' : 'Off'}`, on: false, pick: () => updatePrefs({ autoPlay: !prefs.autoPlay }) }] : []),
    { key: 'size', label: `Subtitle size: ${PREF_LABEL[prefs.subSize]}`, on: false, pick: () => updatePrefs({ subSize: cycle(['xsmall', 'small', 'normal', 'large', 'huge'] as const, prefs.subSize) }) },
    { key: 'color', label: `Subtitle colour: ${PREF_LABEL[prefs.subColor]}`, on: false, pick: () => updatePrefs({ subColor: cycle(['white', 'yellow'] as const, prefs.subColor) }) },
    { key: 'look', label: `Subtitle style: ${PREF_LABEL[prefs.subLook]}`, on: false, pick: () => updatePrefs({ subLook: cycle(['outline', 'shadow', 'box'] as const, prefs.subLook) }) },
    { key: 'pos', label: `Subtitle position: ${PREF_LABEL[prefs.subPos]}`, on: false, pick: () => updatePrefs({ subPos: cycle(['bottom', 'raised'] as const, prefs.subPos) }) },
    { key: 'sd-', label: `Subtitles earlier (timing ${signed(subDelay)})`, on: false, pick: () => setSubDelay((d) => Math.round((d - 0.25) * 100) / 100) },
    { key: 'sd+', label: 'Subtitles later', on: false, pick: () => setSubDelay((d) => Math.round((d + 0.25) * 100) / 100) },
    { key: 'ad-', label: `Audio earlier (timing ${signed(audioDelay)})`, on: false, pick: () => changeAudioDelay(-0.1) },
    { key: 'ad+', label: 'Audio later', on: false, pick: () => changeAudioDelay(0.1) },
  ];
}
