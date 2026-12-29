// Import your library: Radarr movies and Sonarr shows into My List, and Plex's watch history
// (watched, part-watched with the position, and On Deck) into progress and Continue Watching.
// The server does the work (server/src/services/libraryImport.ts); the URLs and keys typed here
// are sent once for the import and not saved anywhere. Safe to run again - it only adds what's
// missing and only updates progress that's newer.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { ActionButton, CardBlock, Field, GroupLabel, Hint, SettingsPage } from '../../src/components/SettingsKit';
import { useProfiles } from '../../src/context/ProfilesContext';
import { apiFetch } from '../../src/lib/backendApi';
import { usesServer } from '../../src/lib/serverMode';
import { refreshWatchState } from '../../src/lib/watchState';
import { colors } from '../../src/theme/colors';

interface Result {
  movies: number;
  shows: number;
  plexTitles: number;
  watched: number;
  inProgress: number;
  onDeck: number;
  fromHistory?: number;
  addedToList: number;
  progressUpdated: number;
  warnings: string[];
}

export default function ImportScreen() {
  const { activeProfileId } = useProfiles();
  const [radarrUrl, setRadarrUrl] = useState('');
  const [radarrKey, setRadarrKey] = useState('');
  const [sonarrUrl, setSonarrUrl] = useState('');
  const [sonarrKey, setSonarrKey] = useState('');
  const [plexUrl, setPlexUrl] = useState('');
  const [plexToken, setPlexToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ready = (radarrUrl && radarrKey) || (sonarrUrl && sonarrKey) || (plexUrl && plexToken);

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await apiFetch<Result>(`/api/watch/${activeProfileId}/import`, {
        method: 'POST',
        body: {
          radarr: radarrUrl && radarrKey ? { url: radarrUrl, apiKey: radarrKey } : undefined,
          sonarr: sonarrUrl && sonarrKey ? { url: sonarrUrl, apiKey: sonarrKey } : undefined,
          plex: plexUrl && plexToken ? { url: plexUrl, token: plexToken } : undefined,
        },
      });
      setResult(r);
      await refreshWatchState();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsPage title="Import My List & History">
      {!usesServer() ? (
        <Hint>Importing runs on your WalkerFlix server. Connect to it in Settings first.</Hint>
      ) : (
        <>
          <Hint>Fill in any of these. Radarr and Sonarr titles go in My List; Plex adds what you’ve watched and where you’re up to. The addresses and keys are used once and not saved.</Hint>
          <GroupLabel>RADARR</GroupLabel>
          <Field label="URL" value={radarrUrl} onChangeText={setRadarrUrl} placeholder="http://192.168.1.10:7878" keyboardType="url" />
          <Field label="API key" value={radarrKey} onChangeText={setRadarrKey} placeholder="Settings › General › API Key" secureTextEntry />
          <GroupLabel>SONARR</GroupLabel>
          <Field label="URL" value={sonarrUrl} onChangeText={setSonarrUrl} placeholder="http://192.168.1.10:8989" keyboardType="url" />
          <Field label="API key" value={sonarrKey} onChangeText={setSonarrKey} placeholder="Settings › General › API Key" secureTextEntry />
          <GroupLabel>PLEX</GroupLabel>
          <Field label="URL" value={plexUrl} onChangeText={setPlexUrl} placeholder="http://192.168.1.10:32400" keyboardType="url" />
          <Field label="Plex token" value={plexToken} onChangeText={setPlexToken} placeholder="X-Plex-Token" secureTextEntry />
          <Hint>To find the token: in Plex Web open any movie, choose ⋯ › Get Info › View XML. It’s the X-Plex-Token at the end of the address that opens.</Hint>
          {error ? <Hint color={colors.danger}>{error}</Hint> : null}
          {result ? (
            <CardBlock>
              <View style={{ padding: 16, gap: 6 }}>
                <Text style={{ color: colors.success, fontSize: 16, fontWeight: '700' }}>Import finished</Text>
                <Hint>{`${result.addedToList} added to My List, ${result.progressUpdated} watched or part-watched items updated.`}</Hint>
                <Hint>{`Found ${result.movies} movies, ${result.shows} shows and ${result.plexTitles} Plex titles: ${result.watched} watched, ${result.inProgress} in progress, ${result.onDeck} up next, ${result.fromHistory ?? 0} more from Plex’s history.`}</Hint>
                {result.warnings.map((w) => (
                  <Hint key={w} color={colors.accent}>{`! ${w}`}</Hint>
                ))}
              </View>
            </CardBlock>
          ) : null}
          <ActionButton label="Import" icon="cloud-download-outline" primary busy={busy} disabled={!ready} onPress={() => void run()} />
          {busy ? <Hint>This can take a minute for a big library.</Hint> : null}
        </>
      )}
    </SettingsPage>
  );
}
