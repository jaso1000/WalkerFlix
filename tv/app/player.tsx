// The built-in player on the TV: the same session as the phone's (src/lib/playSession - search, the
// best release for this TV, InfiniDysk, playback link) and the same video view, with ExoPlayer's own
// controls driven by the remote. Back leaves; progress is saved as it plays.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { VideoPlayer } from '../../src/components/VideoPlayer';
import { useProfiles } from '../../src/context/ProfilesContext';
import { useServers } from '../../src/context/ServersContext';
import { PlayRequest, setPlayRequest, stepText, takePlayRequest, usePlaySession } from '../../src/lib/playSession';
import { loadWatchState } from '../../src/lib/watchState';
import { colors } from '../../src/theme/colors';
import { ActionButton } from '../components/Detail';

export default function TvPlayer() {
  const { servers } = useServers();
  const { activeProfileId } = useProfiles();
  const [request] = useState<PlayRequest | null>(() => takePlayRequest());
  const [attempt, setAttempt] = useState(0);
  const phase = usePlaySession(servers, request, attempt);

  useEffect(() => {
    void loadWatchState(activeProfileId);
  }, [activeProfileId]);

  if (phase.kind === 'ready' && request) return <VideoPlayer stream={phase.stream} request={request} showClose={false} />;

  return (
    <View style={styles.screen}>
      {request?.poster ? <Image source={{ uri: request.poster }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={30} /> : null}
      <View style={styles.dim} />
      <View style={styles.center}>
        <Text style={styles.title} numberOfLines={2}>
          {request?.title}
          {request?.type === 'tv' && request.season !== undefined ? `  ·  S${request.season} E${request.episode}` : ''}
        </Text>
        {!request ? (
          <Text style={styles.errorText}>Nothing to play.</Text>
        ) : phase.kind === 'error' ? (
          <>
            <Ionicons name="alert-circle-outline" size={48} color={colors.danger} />
            <Text style={styles.errorText}>{phase.message}</Text>
            <View style={styles.actions}>
              <ActionButton icon="refresh" label="Try again" tint={colors.brand} primary preferredFocus onPress={() => setAttempt((a) => a + 1)} />
              <ActionButton
                icon="list"
                label="Choose release"
                tint={colors.brand}
                onPress={() => {
                  // This screen took the request; hand it on to the release list.
                  setPlayRequest({ ...request, release: undefined });
                  router.replace('/releases' as never);
                }}
              />
            </View>
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={colors.brand} />
            <Text style={styles.step}>{phase.kind === 'starting' ? stepText(phase.step) : 'Finding the best release for this TV'}</Text>
            {phase.kind === 'starting' ? (
              <Text style={styles.release} numberOfLines={2}>
                {phase.attempt > 1 ? `Trying the next one (${phase.attempt}) - ` : ''}
                {phase.title}
              </Text>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.72)' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, paddingHorizontal: 80 },
  title: { color: '#fff', fontSize: 34, fontWeight: '800', textAlign: 'center' },
  step: { color: colors.textPrimary, fontSize: 20, fontWeight: '600' },
  release: { color: colors.textMuted, fontSize: 15, textAlign: 'center', maxWidth: 900 },
  errorText: { color: colors.textPrimary, fontSize: 18, textAlign: 'center', maxWidth: 900, lineHeight: 26 },
  actions: { flexDirection: 'row', gap: 16, marginTop: 8 },
});
