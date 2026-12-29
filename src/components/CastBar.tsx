// While something's on a Chromecast: a bar at the bottom of every page with what's playing, and a sheet with
// the whole remote. See src/lib/cast.ts. The Android app's is native/.../ui/CastBar.kt.
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, LayoutChangeEvent, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useServers } from '../context/ServersContext';
import { castAudio, castNext, castSeek, castState, castSubtitles, CastTrack, castToggle, dismissCastError, resumeCast, stopCasting, useCast } from '../lib/cast';
import { colors } from '../theme/colors';
import { Sheet, SheetMessage, SheetRow } from './Sheet';

export const CAST_BAR_HEIGHT = 64;

const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  const h = Math.floor(t / 3600);
  const m = Math.floor(t / 60) % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}`;
};

export function CastBar({ bottom, hidden }: { bottom: number; hidden: boolean }) {
  const { servers } = useServers();
  const c = useCast();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<'audio' | 'subs' | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [width, setWidth] = useState(1);
  useEffect(() => {
    if (Platform.OS === 'web' && servers.tmdb) resumeCast(servers);
  }, [servers]);
  const r = c.request;
  useEffect(() => {
    if (!r) setOpen(false);
  }, [r]);
  const close = () => {
    setOpen(false);
    setPick(null);
  };

  if (c.error)
    return (
      <Sheet visible onClose={dismissCastError} cancel="OK">
        <SheetMessage title="Casting stopped" message={c.error} />
      </Sheet>
    );
  if (!r) return null;

  const episode = r.type === 'tv' && r.season !== undefined ? `S${r.season} E${r.episode}` : '';
  const on = c.device || 'Chromecast';
  const busy = c.state === 'finding' || c.state === 'loading';
  const doing = c.state === 'finding' ? 'Finding the next episode' : c.state === 'loading' ? `Starting on ${on}` : `On ${on}`;
  const at = scrub ?? c.position;
  const part = c.duration ? Math.min(1, at / c.duration) : 0;
  const timeAt = (x: number) => Math.max(0, Math.min(1, x / width)) * c.duration;
  const playButton = (size: number) =>
    busy ? <ActivityIndicator color="#fff" /> : <Ionicons name={c.state === 'playing' ? 'pause' : 'play'} size={size} color="#fff" style={c.state === 'playing' ? undefined : { marginLeft: 2 }} />;
  const rows = (tracks: CastTrack[], choose: (t: CastTrack) => void) =>
    tracks.map((t) => (
      <SheetRow
        key={t.id}
        label={t.label}
        selected={t.on}
        onPress={() => {
          choose(t);
          setPick(null);
        }}
      />
    ));

  return (
    <>
      {hidden ? null : (
        <View style={[styles.wrap, { bottom }]} pointerEvents="box-none">
          <View style={styles.bar}>
            <Pressable style={styles.info} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Casting controls">
              {r.poster ? <Image source={{ uri: r.poster }} style={styles.poster} contentFit="cover" /> : <MaterialIcons name="cast-connected" size={24} color={colors.brand} />}
              <View style={styles.words}>
                <Text style={styles.title} numberOfLines={1}>
                  {r.title}
                  {episode ? ` · ${episode}` : ''}
                </Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {doing}
                </Text>
              </View>
            </Pressable>
            <Pressable style={styles.round} onPress={castToggle} disabled={busy} accessibilityRole="button" accessibilityLabel={c.state === 'playing' ? 'Pause' : 'Play'}>
              {playButton(22)}
            </Pressable>
            <View style={[styles.line, { width: `${part * 100}%` }]} pointerEvents="none" />
          </View>
        </View>
      )}
      <Sheet visible={open} onClose={pick ? () => setPick(null) : close} title={pick ? (pick === 'audio' ? 'Audio' : 'Subtitles') : undefined} cancel={pick ? 'Back' : 'Close'}>
        {pick === 'audio' ? (
          rows(c.audio, castAudio)
        ) : pick === 'subs' ? (
          <>
            <SheetRow
              label="Off"
              selected={!c.subs.some((t) => t.on)}
              onPress={() => {
                castSubtitles(null);
                setPick(null);
              }}
            />
            {rows(c.subs, castSubtitles)}
          </>
        ) : (
          <>
            <View style={styles.head}>
              {r.poster ? <Image source={{ uri: r.poster }} style={styles.big} contentFit="cover" /> : null}
              <View style={styles.words}>
                <Text style={styles.headTitle} numberOfLines={2}>
                  {r.title}
                </Text>
                {episode ? <Text style={styles.sub}>{[episode, r.episodeTitle].filter(Boolean).join(' · ')}</Text> : null}
                <View style={styles.device}>
                  <MaterialIcons name="cast-connected" size={16} color={colors.brand} />
                  <Text style={styles.deviceText}>{doing}</Text>
                </View>
              </View>
            </View>
            <View
              style={styles.track}
              onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width || 1)}
              accessibilityLabel="Timeline"
              onStartShouldSetResponder={() => !!c.duration}
              onMoveShouldSetResponder={() => !!c.duration}
              onResponderTerminationRequest={() => false}
              onResponderGrant={(e) => setScrub(timeAt(e.nativeEvent.locationX))}
              onResponderMove={(e) => setScrub(timeAt(e.nativeEvent.locationX))}
              onResponderRelease={(e) => {
                castSeek(timeAt(e.nativeEvent.locationX));
                setScrub(null);
              }}
              onResponderTerminate={() => setScrub(null)}
            >
              <View style={styles.rail} pointerEvents="none">
                <View style={[styles.fill, { width: `${part * 100}%` }]} />
              </View>
              <View style={[styles.knob, { left: `${part * 100}%` }]} pointerEvents="none" />
            </View>
            <View style={styles.times}>
              <Text style={styles.sub}>{clock(at)}</Text>
              <Text style={styles.sub}>{c.duration ? `-${clock(c.duration - at)}` : ''}</Text>
            </View>
            <View style={styles.controls}>
              <Pressable style={styles.side} onPress={() => castSeek(castState().position - 10)} disabled={busy} accessibilityRole="button" accessibilityLabel="Back 10 seconds">
                <MaterialIcons name="replay-10" size={30} color="#fff" />
              </Pressable>
              <Pressable style={styles.main} onPress={castToggle} disabled={busy} accessibilityRole="button" accessibilityLabel={c.state === 'playing' ? 'Pause' : 'Play'}>
                {playButton(32)}
              </Pressable>
              <Pressable style={styles.side} onPress={() => castSeek(castState().position + 30)} disabled={busy} accessibilityRole="button" accessibilityLabel="Forward 30 seconds">
                <MaterialIcons name="forward-30" size={30} color="#fff" />
              </Pressable>
            </View>
            {c.next && c.state !== 'finding' ? <SheetRow icon="play-skip-forward" label="Next episode" detail={`S${c.next.season} E${c.next.episode} · ${c.next.name}`} onPress={() => void castNext()} /> : null}
            {c.audio.length > 1 ? <SheetRow icon="musical-notes-outline" label="Audio" detail={c.audio.find((t) => t.on)?.label} onPress={() => setPick('audio')} /> : null}
            {c.subs.length ? <SheetRow icon="text-outline" label="Subtitles" detail={c.subs.find((t) => t.on)?.label ?? 'Off'} onPress={() => setPick('subs')} /> : null}
            <SheetRow
              icon="stop-circle-outline"
              label="Stop casting"
              danger
              onPress={() => {
                close();
                stopCasting();
              }}
            />
          </>
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: 560, height: CAST_BAR_HEIGHT, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', paddingRight: 10 },
  info: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 10, height: '100%' },
  poster: { width: 32, height: 46, borderRadius: 5, backgroundColor: colors.surfaceAlt },
  words: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  sub: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  round: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', left: 0, bottom: 0, height: 3, backgroundColor: colors.brand },
  head: { flexDirection: 'row', gap: 14, padding: 14, alignItems: 'center' },
  big: { width: 60, height: 90, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  headTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  device: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  deviceText: { color: colors.brand, fontSize: 13, fontWeight: '700' },
  track: { height: 36, justifyContent: 'center', marginHorizontal: 22, cursor: 'pointer' as never, touchAction: 'none' as never } as object,
  rail: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden' },
  fill: { height: 6, backgroundColor: colors.brand },
  knob: { position: 'absolute', width: 20, height: 20, borderRadius: 10, marginLeft: -10, backgroundColor: '#fff' },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: 22 },
  controls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 28, paddingTop: 6, paddingBottom: 16 },
  side: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceAlt },
  main: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand },
});
