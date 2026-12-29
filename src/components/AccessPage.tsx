// A settings page where the admin turns something on for other people's profiles.
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/backendApi';
import { colors } from '../theme/colors';
import { CardBlock, Hint, ListRow, SettingsPage } from './SettingsKit';

interface Choice {
  key: string;
  name: string;
  on: boolean;
}

export function AccessPage({ title, path, intro, note }: { title: string; path: string; intro: string; note: string }) {
  const [list, setList] = useState<Choice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback((go: Promise<Choice[]>) => {
    go.then((l) => (setList(l), setError(null))).catch((e) => setError(e instanceof Error ? e.message : 'Something went wrong.'));
  }, []);
  useEffect(() => run(apiFetch<Choice[]>(path)), [run, path]);
  return (
    <SettingsPage title={title}>
      <Hint>{intro}</Hint>
      {error ? <Hint color={colors.danger}>{error}</Hint> : null}
      {list?.length ? (
        <CardBlock>
          {list.map((v) => (
            <ListRow key={v.key} label={v.name} icon="person-outline" tint={colors.brand} toggle={v.on} onPress={() => run(apiFetch<Choice[]>(path, { method: 'PUT', body: { key: v.key, on: !v.on } }))} />
          ))}
        </CardBlock>
      ) : null}
      <Hint>{list && !list.length ? 'There’s nobody else to choose yet. ' : ''}{note} Someone already in the app sees the change after switching profile or reopening it.</Hint>
    </SettingsPage>
  );
}
