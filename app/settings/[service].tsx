// One service's settings: on/off, address and key, Test, Save and Remove. One route for every
// service, from SERVICE_META; laid out like the native apps' ServicePage.
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { infinidyskApi } from '../../src/api/infinidysk';
import { testIndexer } from '../../src/api/newznab';
import { omdbApi } from '../../src/api/omdb';
import { tmdbApi, TmdbWatchRegion } from '../../src/api/tmdb';
import { ServiceConfig, ServiceName } from '../../src/api/types';
import { webProxyFetch } from '../../src/api/webProxy';
import { ActionSheet } from '../../src/components/ActionSheet';
import { PromptModal } from '../../src/components/PromptModal';
import { ActionButton, ButtonRow, CardBlock, Field, GroupLabel, Hint, ListRow, SettingsPage } from '../../src/components/SettingsKit';
import { useProfiles } from '../../src/context/ProfilesContext';
import { useSectionNames } from '../../src/context/SectionNamesContext';
import { useServers } from '../../src/context/ServersContext';
import { useServiceEnabled } from '../../src/context/ServiceEnabledContext';
import { alert } from '../../src/lib/alert';
import { FALLBACK_WATCH_REGION, getDefaultRegion, setDefaultRegion } from '../../src/lib/preferences';
import { DEFAULT_SECTION_NAMES } from '../../src/lib/sectionNames';
import { SERVICE_META } from '../../src/lib/serviceMeta';
import { clearServiceConfig } from '../../src/lib/storage';
import { colors } from '../../src/theme/colors';

const TEST_CONNECTION: Record<ServiceName, (config: ServiceConfig) => Promise<unknown>> = {
  tmdb: tmdbApi.testConnection,
  omdb: omdbApi.testConnection,
  mdblist: (c) => webProxyFetch('mdblist', c, { path: '/user' }),
  infinidysk: infinidyskApi.testConnection,
  indexer1: (c) => testIndexer('indexer1', c),
  indexer2: (c) => testIndexer('indexer2', c),
  indexer3: (c) => testIndexer('indexer3', c),
};

export default function ServiceSettingsScreen() {
  const { service } = useLocalSearchParams<{ service: string }>();
  const meta = SERVICE_META.find((s) => s.name === service);
  const { servicesProfileId: profileId } = useProfiles(); // a shared-services profile edits its owner's
  const { servers, updateServer, refresh, loadedProfileId } = useServers();
  const { isEnabled, setEnabled } = useServiceEnabled();
  const { names, setName, resetName } = useSectionNames();
  const existing = meta ? servers[meta.name] : undefined;

  const [baseUrl, setBaseUrl] = useState(existing?.baseUrl ?? '');
  const [apiKey, setApiKey] = useState(existing?.apiKey ?? '');
  const [busy, setBusy] = useState<'test' | 'save' | 'remove' | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [another, setAnother] = useState(false); // use a different InfiniDysk from the built-in one

  // Fill the fields in once per profile, when what's loaded really is that profile's (the profile can
  // change a moment before its services have loaded) - never again, so nothing typed is overwritten.
  const filledFor = useRef<string | null>(null);
  useEffect(() => {
    if (loadedProfileId !== profileId || filledFor.current === profileId) return;
    filledFor.current = profileId;
    setBaseUrl(existing?.baseUrl ?? '');
    setApiKey(existing?.apiKey ?? '');
  }, [loadedProfileId, profileId, existing]);

  const [region, setRegion] = useState(FALLBACK_WATCH_REGION);
  const [regions, setRegions] = useState<TmdbWatchRegion[]>([]);
  const [regionOpen, setRegionOpen] = useState(false);
  useEffect(() => {
    getDefaultRegion().then(setRegion).catch((e) => console.error('Failed to load default region', e));
  }, []);

  if (!meta) return null;

  // On the server a saved key is never sent back: the field is blank, and blank means "keep it".
  const hasKey = !(another && existing?.builtIn) && (!!existing?.hasApiKey || !!existing?.apiKey);
  const ready = (!meta.requiresUrl || !!baseUrl.trim()) && (!!apiKey.trim() || hasKey);
  const typed = (): ServiceConfig => ({ baseUrl: baseUrl.trim().replace(/\/+$/, ''), apiKey: apiKey.trim(), profileId });

  const run = async (what: 'test' | 'save' | 'remove', ok: string, work: () => Promise<unknown>) => {
    setBusy(what);
    setMessage(null);
    try {
      await work();
      setMessage({ ok: true, text: ok });
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : 'Something went wrong' });
    } finally {
      setBusy(null);
    }
  };
  const save = () =>
    run('save', 'Saved', async () => {
      await updateServer(meta.name, typed());
      await refresh();
    });
  const remove = () =>
    alert(`Remove ${meta.label}?`, 'Its address and key are deleted.', [
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () =>
          void run('remove', 'Removed', async () => {
            await clearServiceConfig(profileId, meta.name);
            setBaseUrl('');
            setApiKey('');
            await refresh();
          }),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  const openRegions = () => {
    if (!hasKey) return alert('Save your TMDB key first', 'The list of regions comes from TMDB.');
    if (!regions.length) tmdbApi.watchProviderRegions(existing!).then(setRegions).catch(() => {});
    setRegionOpen(true);
  };
  const regionName = () => {
    try {
      return new Intl.DisplayNames(['en'], { type: 'region' }).of(region) ?? region;
    } catch {
      return region;
    }
  };
  const on = isEnabled(meta.name);
  const builtIn = !!existing?.builtIn && !another;
  const section = meta.name === 'infinidysk' ? ('infinidysk' as const) : null;

  return (
    <SettingsPage title={meta.label}>
      {builtIn ? null : <Hint>{meta.description}</Hint>}
      <CardBlock>
        <ListRow label={`Use ${meta.label}`} detail="In this profile" toggle={on} onPress={() => setEnabled(meta.name, !on)} />
      </CardBlock>
      {builtIn ? (
        <>
          <GroupLabel>BUILT IN</GroupLabel>
          <Hint>{`It’s on the server’s own PC. Add your Usenet provider there, at ${existing!.baseUrl.replace('127.0.0.1', 'localhost')}`}</Hint>
        </>
      ) : null}
      {meta.requiresUrl && !builtIn ? <Field label="URL" value={baseUrl} onChangeText={setBaseUrl} placeholder={meta.placeholder} keyboardType="url" /> : null}
      {builtIn ? null : <Field label="API key" value={apiKey} onChangeText={setApiKey} placeholder={hasKey ? 'Currently set — leave blank to keep' : 'Paste your API key'} secureTextEntry />}
      {meta.signupUrl ? <ActionButton label="Get a free key" icon="open-outline" onPress={() => void Linking.openURL(meta.signupUrl!)} /> : null}
      {message ? <Hint color={message.ok ? colors.success : colors.danger}>{message.text}</Hint> : null}
      <ButtonRow>
        <ActionButton label="Test" icon="pulse-outline" busy={busy === 'test'} disabled={!ready} onPress={() => void run('test', 'Connected', () => TEST_CONNECTION[meta.name](typed()))} />
        {builtIn ? (
          <ActionButton label="Use another" icon="swap-horizontal-outline" onPress={() => { setAnother(true); setBaseUrl(''); }} />
        ) : (
          <ActionButton label="Save" icon="checkmark" primary busy={busy === 'save'} disabled={!ready} onPress={() => void save()} />
        )}
        {existing && !existing.builtIn ? <ActionButton label="Remove" icon="trash-outline" danger busy={busy === 'remove'} onPress={remove} /> : null}
      </ButtonRow>

      {meta.name === 'tmdb' ? (
        <>
          <GroupLabel>REGION</GroupLabel>
          <CardBlock>
            <ListRow label="Your region" detail="For streaming services" value={regionName()} onPress={openRegions} />
          </CardBlock>
        </>
      ) : null}
      {section ? (
        <>
          <GroupLabel>SECTION</GroupLabel>
          <CardBlock>
            <ListRow label="Name in the nav bar" value={names[section]} onPress={() => setRenaming(true)} />
          </CardBlock>
          <PromptModal
            visible={renaming}
            title={`Rename ${DEFAULT_SECTION_NAMES[section]}`}
            initialValue={names[section]}
            placeholder={DEFAULT_SECTION_NAMES[section]}
            onCancel={() => setRenaming(false)}
            onConfirm={(name) => {
              if (name.trim()) setName(section, name.trim());
              else resetName(section);
              setRenaming(false);
            }}
          />
        </>
      ) : null}

      <ActionSheet
        visible={regionOpen}
        title="Your region"
        onClose={() => setRegionOpen(false)}
        options={[...regions]
          .sort((a, b) => Number(b.iso_3166_1 === region) - Number(a.iso_3166_1 === region) || a.english_name.localeCompare(b.english_name))
          .map((r) => ({
            label: r.english_name,
            selected: r.iso_3166_1 === region,
            onPress: () => {
              setRegion(r.iso_3166_1);
              void setDefaultRegion(r.iso_3166_1);
            },
          }))}
      />
    </SettingsPage>
  );
}
