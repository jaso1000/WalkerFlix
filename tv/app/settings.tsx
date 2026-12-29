// Settings on the TV (the phone's app/settings, settings/navigation and profiles), in three tabs:
// Services - every service with its address and on/off state; OK offers Edit connection (URL, key,
//   section name - tv/app/settings/service) and Turn on/off, which hides or shows its section.
// Section order - the rail's order; OK moves a section up or down (the phone's up/down buttons).
// Profiles - switch, add, restore from a phone backup (tv/app/setup) and delete; plus the WalkerFlix
//   server connection (src/lib/serverMode.ts): connect (tv/app/setup), or log out / use standalone.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { useProfiles } from '../../src/context/ProfilesContext';
import { useSectionNames } from '../../src/context/SectionNamesContext';
import { useServers } from '../../src/context/ServersContext';
import { useServiceEnabled } from '../../src/context/ServiceEnabledContext';
import { alert } from '../../src/lib/alert';
import { getServerSession, logoutServer } from '../../src/lib/serverMode';
import { SECTION_META } from '../../src/lib/sectionMeta';
import { sectionEnabled, SERVICE_META } from '../../src/lib/serviceMeta';
import { StartupSectionId } from '../../src/lib/startupScreen';
import { DEFAULT_TAB_ORDER, getTabOrder, setTabOrder } from '../../src/lib/tabOrder';
import { colors } from '../../src/theme/colors';
import { listStyles } from '../components/ui';
import { confirmUseStandalone } from '../components/ServerConnect';
import { Shell } from '../components/Shell';
import { describeCaps, getDeviceCaps } from '../../src/lib/deviceCaps';
import { HEIGHT_OPTIONS, MBPS_OPTIONS, usePlaybackPrefs } from '../../src/lib/playbackPrefs';
import { getTrackPrefs, language, PREF_LABEL, saveTrackPrefs, SUB_OPTIONS, TrackPrefs, usePlayerPrefs } from '../../src/lib/subtitlePrefs';
import { errText, ListFrame, ListRow, ScreenHeader, TV_LIST } from '../components/ui';
import { tabOrderChanged } from '../lib/sections';

const TABS = ['Services', 'Playback', 'Section order', 'Profiles'] as const;
const tint = colors.brand;

// What this TV can play (src/lib/deviceCaps) and this device's own limits; Play picks the best
// release within them.
function Playback() {
  const { prefs, setPrefs } = usePlaybackPrefs();
  const caps = getDeviceCaps();
  const heightLabel = HEIGHT_OPTIONS.find((o) => o.value === prefs.maxHeight)?.label ?? '';
  const mbpsLabel = MBPS_OPTIONS.find((o) => o.value === prefs.maxMbps)?.label ?? '';
  const [subs, updateSubs] = usePlayerPrefs();
  const [track, setTrack] = useState<TrackPrefs>({});
  useEffect(() => {
    void getTrackPrefs().then(setTrack);
  }, []);
  const pickSubLang = (subLang: string | null | undefined) => {
    setTrack({ ...track, subLang });
    void saveTrackPrefs({ subLang });
  };
  const subLangLabel =
    track.subLang === null ? 'Off' : track.subLang === undefined ? 'Foreign parts only' : `On (${language(track.subLang ?? '') || track.subLang})`;
  const subRow = (k: keyof typeof SUB_OPTIONS, title: string, icon: React.ComponentProps<typeof ListRow>['icon']) => (
    <ListRow
      key={k}
      title={title}
      meta={PREF_LABEL[subs[k]]}
      icon={icon}
      tint={tint}
      onPress={() =>
        alert(title, undefined, [
          ...SUB_OPTIONS[k].map((v) => ({ text: PREF_LABEL[v], onPress: () => updateSubs({ [k]: v }) })),
          { text: 'Cancel', style: 'cancel' as const },
        ])
      }
    />
  );
  return (
    <ScrollView {...TV_LIST} contentContainerStyle={listStyles.list}>
      <ListRow
        title="This TV"
        subtitle={describeCaps(caps)}
        meta={caps.source === 'device' ? 'Read from the hardware' : 'Estimated'}
        icon="tv-outline"
        tint={tint}
        preferredFocus
      />
      <ListRow
        title="Highest resolution"
        meta={heightLabel}
        icon="resize-outline"
        tint={tint}
        onPress={() =>
          alert('Highest resolution', undefined, [
            ...HEIGHT_OPTIONS.map((o) => ({ text: o.label, onPress: () => setPrefs({ ...prefs, maxHeight: o.value }) })),
            { text: 'Cancel', style: 'cancel' as const },
          ])
        }
      />
      <ListRow
        title="Bitrate limit"
        subtitle="Play skips releases above it. Choose release still lists everything."
        meta={mbpsLabel}
        icon="speedometer-outline"
        tint={tint}
        onPress={() =>
          alert('Bitrate limit', undefined, [
            ...MBPS_OPTIONS.map((o) => ({ text: o.label, onPress: () => setPrefs({ ...prefs, maxMbps: o.value }) })),
            { text: 'Cancel', style: 'cancel' as const },
          ])
        }
      />
      <ListRow
        title="Subtitles"
        subtitle="Used for every video. The player's settings button changes the same ones."
        meta={subLangLabel}
        icon="text-outline"
        tint={tint}
        onPress={() =>
          alert('Subtitles', undefined, [
            { text: 'Off', onPress: () => pickSubLang(null) },
            { text: 'Foreign parts only (forced)', onPress: () => pickSubLang(undefined) },
            { text: 'On - English', onPress: () => pickSubLang('eng') },
            { text: 'Cancel', style: 'cancel' as const },
          ])
        }
      />
      {subRow('subSize', 'Subtitle size', 'resize-outline')}
      {subRow('subColor', 'Subtitle colour', 'color-palette-outline')}
      {subRow('subLook', 'Subtitle style', 'contrast-outline')}
      {subRow('subPos', 'Subtitle position', 'arrow-up-outline')}
      <ListRow
        title="Match frame rate"
        subtitle="Switches the TV to the film's refresh rate (e.g. 23.976 Hz) for smoother motion."
        meta={subs.fitFps ? 'On' : 'Off'}
        icon="pulse-outline"
        tint={tint}
        onPress={() => updateSubs({ fitFps: !subs.fitFps })}
      />
    </ScrollView>
  );
}

function Services() {
  const { servers } = useServers();
  const { isEnabled, setEnabled } = useServiceEnabled();
  return (
    <ListFrame>
      <FlatList
        {...TV_LIST}
        data={SERVICE_META}
        keyExtractor={(s) => s.name}
        contentContainerStyle={listStyles.list}
        renderItem={({ item: s, index }) => {
          const on = isEnabled(s.name);
          const config = servers[s.name];
          const configured = !!config && (!!config.baseUrl || !!config.apiKey || !!config.hasApiKey);
          return (
            <ListRow
              title={s.label}
              subtitle={configured ? config!.baseUrl || 'API key set' : 'Not set up'}
              meta={on ? 'On' : 'Off'}
              metaColor={on ? colors.success : colors.textMuted}
              icon={s.icon}
              tint={on ? s.tint : colors.textMuted}
              preferredFocus={index === 0}
              onPress={() =>
                alert(s.label, s.description, [
                  { text: 'Edit connection', onPress: () => router.push(`/settings/service?name=${s.name}` as never) },
                  { text: on ? 'Turn off' : 'Turn on', onPress: () => setEnabled(s.name, !on) },
                  { text: 'Cancel', style: 'cancel' },
                ])
              }
            />
          );
        }}
      />
    </ListFrame>
  );
}

function SectionOrder() {
  const { activeProfileId } = useProfiles();
  const { names } = useSectionNames();
  const { isEnabled } = useServiceEnabled();
  const [order, setOrder] = useState<StartupSectionId[]>(DEFAULT_TAB_ORDER);

  useEffect(() => {
    getTabOrder(activeProfileId).then(setOrder).catch(() => {});
  }, [activeProfileId]);

  const move = (index: number, by: -1 | 1) => {
    const target = index + by;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    setOrder(next);
    setTabOrder(activeProfileId, next).then(tabOrderChanged).catch(() => {});
  };

  return (
    <ScrollView {...TV_LIST} contentContainerStyle={listStyles.list}>
      {order.map((id, i) => {
        const on = sectionEnabled(id, isEnabled);
        return (
          <ListRow
            key={id}
            title={`${i + 1}.  ${names[id]}`}
            subtitle={on ? undefined : 'Hidden - its service is off'}
            icon={SECTION_META[id].icon}
            tint={on ? (SECTION_META[id].tint ?? colors.textSecondary) : colors.textMuted}
            preferredFocus={i === 0}
            onPress={() =>
              alert(names[id], undefined, [
                ...(i > 0 ? [{ text: 'Move up', onPress: () => move(i, -1) }] : []),
                ...(i < order.length - 1 ? [{ text: 'Move down', onPress: () => move(i, 1) }] : []),
                { text: 'Cancel', style: 'cancel' as const },
              ])
            }
          />
        );
      })}
    </ScrollView>
  );
}

function Profiles() {
  const { profiles } = useProfiles();
  const server = getServerSession();
  return (
    <ScrollView {...TV_LIST} contentContainerStyle={listStyles.list}>
      {server ? (
        <ListRow
          title="WalkerFlix server"
          subtitle={`${server.url} · ${server.username}`}
          icon="cloud-done-outline"
          tint={tint}
          onPress={() =>
            alert('WalkerFlix server', `Connected to ${server.url} as ${server.username}.`, [
              { text: 'Log out', onPress: () => logoutServer() },
              { text: 'Use this TV standalone', style: 'destructive', onPress: confirmUseStandalone },
              { text: 'Cancel', style: 'cancel' },
            ])
          }
        />
      ) : (
        <ListRow
          title="Connect to a WalkerFlix server"
          subtitle="Use the profiles and services on your WalkerFlix Docker server; API keys stay there"
          icon="cloud-outline"
          tint={tint}
          onPress={() => router.push('/setup' as never)}
        />
      )}
      <ListRow
        title="Profiles"
        subtitle={`${profiles.length} profile${profiles.length === 1 ? '' : 's'} · switch, add a kids profile, PINs, rename, delete`}
        icon="people-circle-outline"
        tint={tint}
        preferredFocus
        onPress={() => router.push('/who?manage=1' as never)}
      />
      <ListRow title="Restore a profile from a phone backup" icon="cloud-download-outline" tint={tint} onPress={() => router.push('/setup' as never)} />
    </ScrollView>
  );
}

export default function TvSettings() {
  const [tab, setTab] = useState(0);
  return (
    <Shell active="settings">
      <ScreenHeader title="Settings" tint={tint} tabs={TABS} active={tab} onTab={setTab} />
      <View style={{ flex: 1 }}>{tab === 0 ? <Services /> : tab === 1 ? <Playback /> : tab === 2 ? <SectionOrder /> : <Profiles />}</View>
    </Shell>
  );
}
