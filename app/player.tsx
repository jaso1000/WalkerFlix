// The built-in player (phone/tablet/web). Starts the stream (usePlaySession:
// search -> best release for this device -> InfiniDysk -> playback link),
// then plays it full screen with the platform's own controls - ExoPlayer on
// Android, which also offers the audio/subtitle track picker - resumes where
// you left off, and saves progress as it goes.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useProfiles } from '../src/context/ProfilesContext';
import { useServers } from '../src/context/ServersContext';
import { castFilm, castState } from '../src/lib/cast';
import { exitFullscreen } from '../src/lib/fullscreen';
import { PlayRequest, setPlayRequest, stepText, takePlayRequest, usePlaySession } from '../src/lib/playSession';
import { VideoPlayer } from '../src/components/VideoPlayer';
import { loadWatchState } from '../src/lib/watchState';
import { colors } from '../src/theme/colors';

export default function PlayerScreen() {
  const { servers } = useServers();
  const { activeProfileId } = useProfiles();
  const [request] = useState<PlayRequest | null>(() => takePlayRequest());
  const [attempt, setAttempt] = useState(0);
  const phase = usePlaySession(servers, request, attempt);

  useEffect(() => {
    void loadWatchState(activeProfileId);
  }, [activeProfileId]);

  // Web: Play went full screen; come back out on leaving, but not between episodes.
  useEffect(
    () => () => {
      if (Platform.OS === 'web') setTimeout(() => window.location.pathname !== '/player' && exitFullscreen(), 100);
    },
    []
  );

  // Already casting: it goes there too, with this page only finding it.
  const [casting] = useState(() => castState().connected);
  const ready = phase.kind === 'ready' ? phase.stream : null;
  useEffect(() => {
    if (!casting || !ready || !request) return;
    const at = request.startAt ?? 0;
    void castFilm(servers, ready, request, at > 30 ? at - 5 : at);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  if (phase.kind === 'ready' && request && !casting) return <VideoPlayer stream={phase.stream} request={request} />;

  const backdrop = request?.poster;
  return (
    <View style={styles.screen}>
      {backdrop ? <Image source={{ uri: backdrop }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={30} /> : null}
      <View style={styles.dim} />
      <SafeAreaView style={styles.center}>
        <Text style={styles.title} numberOfLines={2}>
          {request?.title}
          {request?.type === 'tv' && request.season !== undefined ? `  ·  S${request.season} E${request.episode}` : ''}
        </Text>
        {phase.kind === 'error' ? (
          <>
            <Ionicons name="alert-circle-outline" size={40} color={colors.danger} />
            <Text style={styles.errorText}>{phase.message}</Text>
            <View style={styles.actions}>
              <TouchableOpacity style={styles.button} onPress={() => setAttempt((a) => a + 1)}>
                <Text style={styles.buttonText}>Try again</Text>
              </TouchableOpacity>
              {request ? (
                <TouchableOpacity
                  style={[styles.button, styles.buttonSecondary]}
                  onPress={() => {
                    setPlayRequest({ ...request, release: undefined, chosen: undefined });
                    router.replace('/releases');
                  }}
                >
                  <Text style={styles.buttonText}>Choose release</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={colors.brand} />
            <Text style={styles.step}>{phase.kind === 'starting' ? stepText(phase.step) : casting ? `Finding a release for ${castState().device}` : 'Finding the best release for this screen'}</Text>
            {phase.kind === 'starting' ? (
              <Text style={styles.release} numberOfLines={2}>
                {phase.attempt > 1 ? `Trying the next one (${phase.attempt}${phase.total ? ` of ${phase.total}` : ''}) - ` : ''}
                {phase.title}
              </Text>
            ) : null}
          </>
        )}
      </SafeAreaView>
      <TouchableOpacity style={styles.close} onPress={() => router.back()} hitSlop={12}>
        <Ionicons name="close" size={26} color="#fff" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.7)' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 32 },
  title: { color: '#fff', fontSize: 22, fontWeight: '800', textAlign: 'center' },
  step: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  release: { color: colors.textMuted, fontSize: 12, textAlign: 'center', maxWidth: 520 },
  errorText: { color: colors.textPrimary, fontSize: 14, textAlign: 'center', maxWidth: 560, lineHeight: 20 },
  actions: { flexDirection: 'row', gap: 12, marginTop: 8 },
  button: { backgroundColor: colors.brand, borderRadius: 10, paddingHorizontal: 18, paddingVertical: 11 },
  buttonSecondary: { backgroundColor: colors.surface },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  close: { position: 'absolute', top: 18, left: 18, padding: 6, backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: 20 },
});
