// Along the bottom: the time, the buttons, and the timeline.
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { styles } from './styles';
import type { MenuName, Probe, Quality } from './types';
import { clock, endsAt, QUALITY_LABEL } from './words';

interface Props {
  position: number;
  duration: number;
  chapters: NonNullable<Probe['chapters']>;
  /** Where it's being dragged to, or null. */
  scrub: number | null;
  setScrub: (at: number | null) => void;
  seekTo: (at: number) => void;
  /** A picture of where it's being dragged to. */
  thumb: string | null;
  menu: MenuName | null;
  setMenu: (menu: MenuName | null) => void;
  hasSubs: boolean;
  subsOn: boolean;
  muted: boolean;
  onMute: () => void;
  quality: Quality;
  width: number;
  onFullscreen?: () => void;
  bottomGap: number;
  insets: EdgeInsets;
}

export function BottomBar({ position, duration, chapters, scrub, setScrub, seekTo, thumb, menu, setMenu, hasSubs, subsOn, muted, onMute, quality, width, onFullscreen, bottomGap, insets }: Props) {
  // Tap to jump, drag to scrub (shows the time while dragging, jumps on release).
  const [barWidth, setBarWidth] = useState(Math.max(1, width - 48 - insets.left - insets.right));
  const fraction = (x: number) => Math.max(0, Math.min(1, x / barWidth));
  const shown = scrub ?? position;
  const progress = duration ? Math.min(1, shown / duration) : 0;
  const chapter = chapters.find((c) => shown >= c.start && shown < c.end);
  const ticks = duration
    ? chapters.slice(1).map((c) => <View key={c.start} style={[styles.tick, { left: `${Math.min(100, (c.start / duration) * 100)}%` }]} pointerEvents="none" />)
    : null;
  const scrubTip =
    scrub !== null ? (
      <View style={[styles.scrubTip, thumb ? styles.scrubTipThumb : null, { left: `${progress * 100}%` }]} pointerEvents="none">
        {thumb ? <Image source={{ uri: thumb }} style={styles.thumb} resizeMode="cover" /> : null}
        <Text style={styles.scrubText} numberOfLines={1}>
          {clock(scrub)}
          {thumb && chapter ? `  ${chapter.title}` : ''}
        </Text>
      </View>
    ) : null;
  return (
    <LinearGradient
      colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0.9)']}
      locations={[0, 0.4, 1]}
      style={[styles.bottomShade, { paddingBottom: 18 + bottomGap, paddingLeft: 24 + insets.left, paddingRight: 24 + insets.right }]}
      pointerEvents="box-none"
    >
      <View style={styles.bottomRow}>
        <Text style={styles.clock}>
          {clock(shown)} / {duration ? clock(duration) : '--:--'}
        </Text>
        {duration && width >= 640 ? <Text style={styles.endsAt}>Ends {endsAt(duration - shown)}</Text> : null}
        <View style={{ flex: 1 }} />
        {chapters.length ? (
          <Pressable style={[styles.barButton, menu === 'chapters' && styles.iconOn]} onPress={() => setMenu(menu === 'chapters' ? null : 'chapters')} accessibilityLabel="Chapters">
            <Ionicons name="list" size={28} color="#fff" />
          </Pressable>
        ) : null}
        <Pressable style={[styles.barButton, menu === 'audio' && styles.iconOn]} accessibilityLabel="Audio" onPress={() => setMenu(menu === 'audio' ? null : 'audio')}>
          <MaterialIcons name="audiotrack" size={26} color="#fff" />
        </Pressable>
        {hasSubs ? (
          <Pressable style={[styles.barButton, menu === 'subtitles' && styles.iconOn]} accessibilityLabel="Subtitles" onPress={() => setMenu(menu === 'subtitles' ? null : 'subtitles')}>
            <MaterialIcons name={subsOn ? 'subtitles' : 'subtitles-off'} size={27} color="#fff" />
          </Pressable>
        ) : null}
        <Pressable style={styles.barButton} onPress={onMute} accessibilityLabel={muted ? 'Unmute' : 'Mute'}>
          <Ionicons name={muted ? 'volume-mute' : 'volume-medium'} size={27} color="#fff" />
        </Pressable>
        <Pressable style={[styles.barButton, (menu === 'settings' || menu === 'quality') && styles.iconOn]} onPress={() => setMenu(menu === 'settings' ? null : 'settings')} accessibilityLabel="Settings">
          <Ionicons name="settings-sharp" size={26} color="#fff" />
          {quality !== 'auto' ? <Text style={styles.iconBadge}>{QUALITY_LABEL[quality]}</Text> : null}
        </Pressable>
        {onFullscreen ? (
          <Pressable style={styles.barButton} onPress={onFullscreen} accessibilityLabel="Full screen">
            <Ionicons name="expand" size={25} color="#fff" />
          </Pressable>
        ) : null}
      </View>
      <View
        style={styles.barHit}
        onLayout={(e) => setBarWidth(e.nativeEvent.layout.width || 1)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => setScrub(fraction(e.nativeEvent.locationX) * duration)}
        onResponderMove={(e) => setScrub(fraction(e.nativeEvent.locationX) * duration)}
        onResponderRelease={(e) => {
          const t = fraction(e.nativeEvent.locationX) * duration;
          setScrub(null);
          if (duration) seekTo(t);
        }}
        onResponderTerminate={() => setScrub(null)}
      >
        <View style={[styles.barTrack, scrub !== null && styles.barTrackActive]} pointerEvents="none">
          <View style={[styles.barFill, { width: `${progress * 100}%` }]} />
          {ticks}
        </View>
        <View style={[styles.knob, { left: `${progress * 100}%` }, scrub !== null && styles.knobActive]} pointerEvents="none" />
        {scrub !== null ? scrubTip : null}
      </View>
    </LinearGradient>
  );
}
