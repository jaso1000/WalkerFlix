// Settings > Kept on Server: everything saved to the server's drive, and how much room is left.
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { CardBlock, GroupLabel, Hint, ListRow, SettingsPage } from '../../src/components/SettingsKit';
import { apiFetch } from '../../src/lib/backendApi';
import { formatBytes } from '../../src/lib/format';
import { KeepAll, keepText } from '../../src/lib/keep';
import { colors } from '../../src/theme/colors';

export default function KeptScreen() {
  const [all, setAll] = useState<KeepAll | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    apiFetch<KeepAll>('/api/keep').then((a) => (setAll(a), setError(null)), (e) => setError(e instanceof Error ? e.message : 'Something went wrong.'));
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);
  const total = all?.titles.reduce((n, t) => n + t.size, 0) ?? 0;
  return (
    <SettingsPage title="Kept on Server">
      <Hint>Shows and movies saved to your drive, next to the ones from Sonarr and Radarr. Playing them doesn’t use Usenet. To add one, open its page and choose Keep on server.</Hint>
      {error ? <Hint color={colors.danger}>{error}</Hint> : null}
      {!all ? (error ? null : <ActivityIndicator color={colors.brand} />) : null}
      {all && !(all.ready.movie && all.ready.tv) ? (
        <Hint color={colors.accent}>{`The server can’t write to your ${!all.ready.movie && !all.ready.tv ? 'media folders' : all.ready.tv ? 'movies folder' : 'TV folder'} yet. The README says how to add it, under Keeping things on the server.`}</Hint>
      ) : null}
      {all?.size ? <Hint>{`${formatBytes(all.free)} free of ${formatBytes(all.size)}. Saving stops at ${formatBytes(all.reserve)}.${total ? ` These take ${formatBytes(total)}.` : ''}`}</Hint> : null}
      {all?.titles.length ? (
        <>
          <GroupLabel>TITLES</GroupLabel>
          <CardBlock>
            {all.titles.map((t) => (
              <ListRow key={t.key} label={t.title} detail={keepText(t)} icon={t.type === 'tv' ? 'tv-outline' : 'film-outline'} tint={t.waiting ? colors.accent : colors.success} onPress={() => router.push(`/discover/${t.type}/${t.tmdbId}`)} />
            ))}
          </CardBlock>
        </>
      ) : all ? (
        <Hint>Nothing kept yet.</Hint>
      ) : null}
    </SettingsPage>
  );
}
