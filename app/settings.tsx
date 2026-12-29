// Settings, laid out like the native apps' (native/.../ui/SettingsScreen.kt).
import Constants from 'expo-constants';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Platform } from 'react-native';
import { ChangePasswordModal } from '../src/components/ChangePasswordModal';
import { askToLock } from '../src/components/DeviceLock';
import { CardBlock, GroupLabel, Hint, ListRow, SettingsPage } from '../src/components/SettingsKit';
import { useAuth } from '../src/context/AuthContext';
import { useProfiles } from '../src/context/ProfilesContext';
import { useSectionNames } from '../src/context/SectionNamesContext';
import { useServers } from '../src/context/ServersContext';
import { useServiceEnabled } from '../src/context/ServiceEnabledContext';
import { alert } from '../src/lib/alert';
import { getServerSession, usesServer } from '../src/lib/serverMode';
import { SERVICE_META } from '../src/lib/serviceMeta';
import { limitsText } from '../src/lib/users';
import { colors } from '../src/theme/colors';

export default function SettingsScreen() {
  const { names } = useSectionNames();
  const { activeProfile, profiles } = useProfiles();
  const { servers, loading } = useServers();
  const { isEnabled } = useServiceEnabled();
  const { username, role, shared, limits, logout } = useAuth();
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const sharedWith = profiles.find((p) => p.id === activeProfile.servicesFrom);

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <SettingsPage title={names.settings} icon="settings">
        <GroupLabel>PROFILES</GroupLabel>
        <CardBlock>
          <ListRow label="Switch profile" detail={`Watching as ${activeProfile.name}`} icon="people-outline" tint={colors.brand} onPress={() => router.push('/who')} />
          <ListRow label="Manage profiles" detail="Names, pictures, kids profiles and PINs" icon="person-add-outline" tint={colors.brand} onPress={() => router.push('/who?manage=1')} />
          {usesServer() && profiles.length > 1 && !activeProfile.kids ? (
            <ListRow label="Sort titles into profiles" detail={`Move ${activeProfile.name}’s list and watch history to other profiles`} icon="git-branch-outline" tint={colors.brand} onPress={() => router.push('/settings/sort')} />
          ) : null}
        </CardBlock>

        <GroupLabel>YOUR PROFILE</GroupLabel>
        <CardBlock>
          <ListRow label="Playback & Quality" detail={limits && limitsText(limits) ? `Resolution, next episode and subtitles. This account: ${limitsText(limits)}` : 'Resolution, next episode and subtitles'} icon="play-circle-outline" tint={colors.success} onPress={() => router.push('/settings/playback')} />
          {usesServer() && Platform.OS === 'web' ? <ListRow label="Notifications" detail="New episodes, seasons and releases on your list" icon="notifications-outline" tint={colors.accent} onPress={() => router.push('/settings/notifications')} /> : null}
          <ListRow label="Section Order" detail="What the nav bar shows first" icon="reorder-four-outline" tint={colors.info} onPress={() => router.push('/settings/navigation')} />
          <ListRow label="Import My List & History" detail="From Radarr, Sonarr and Plex" icon="cloud-download-outline" tint={colors.accent} onPress={() => router.push('/settings/import')} />
        </CardBlock>

        <GroupLabel>THIS DEVICE</GroupLabel>
        <CardBlock>
          {Platform.OS === 'web' ? <ListRow label="Lock this device to a profile" detail="For a child’s tablet: no way out without your password" icon="lock-closed-outline" tint={colors.brand} onPress={() => askToLock(profiles)} /> : null}
          {Platform.OS !== 'web' ? <ListRow label="Connection" detail={getServerSession()?.url ?? 'This device on its own'} icon="server-outline" onPress={() => router.push('/settings/server')} /> : null}
        </CardBlock>

        {shared ? null : <GroupLabel>SERVICES</GroupLabel>}
        {sharedWith && !shared ? <Hint>{`Shared with ${sharedWith.name}’s profile: a change here changes it for both.`}</Hint> : null}
        {shared ? null : <CardBlock>
          {SERVICE_META.map((s) => {
            const c = servers[s.name];
            const status = !c ? (loading ? undefined : 'Not set up') : !isEnabled(s.name) ? 'Off' : 'Connected';
            return <ListRow key={s.name} label={s.label} detail={status} icon={s.icon} tint={s.tint} onPress={() => router.push(`/settings/${s.name}`)} />;
          })}
        </CardBlock>}

        {usesServer() && role === 'admin' ? (
          <>
            <GroupLabel>SERVER</GroupLabel>
            <CardBlock>
              <ListRow label="Accounts" detail="Other people’s sign-ins, and what they can use" icon="person-add-outline" tint={colors.brand} onPress={() => router.push('/settings/users')} />
              <ListRow label="Kept on Server" detail="Shows and movies saved to your drive" icon="server-outline" tint={colors.brand} onPress={() => router.push('/settings/kept')} />
              {activeProfile.id === 'default' ? <ListRow label="Who Can See Stats" detail="Show the Stats section on other profiles" icon="stats-chart-outline" tint={colors.brand} onPress={() => router.push('/settings/stats')} /> : null}
              {activeProfile.id === 'default' ? <ListRow label="Add to Others’ Lists" detail="Who can add to other people’s My List" icon="person-add-outline" tint={colors.brand} onPress={() => router.push('/settings/lists')} /> : null}
            </CardBlock>
          </>
        ) : null}

        {usesServer() ? <GroupLabel>ACCOUNT</GroupLabel> : null}
        <CardBlock>
          {usesServer() ? <ListRow label="Change Password" detail={username} icon="key-outline" onPress={() => setChangePasswordOpen(true)} /> : null}
          {usesServer() ? (
            <ListRow
              label="Log out"
              icon="log-out-outline"
              tint={colors.danger}
              labelColor={colors.danger}
              chevron={false}
              onPress={() =>
                alert('Log out?', 'You’ll need your password to sign in on this device again.', [
                  { text: 'Log out', style: 'destructive', onPress: () => void logout() },
                  { text: 'Cancel', style: 'cancel' },
                ])
              }
            />
          ) : null}
        </CardBlock>
        <Hint color={colors.textMuted}>{`WalkerFlix ${Constants.expoConfig?.version ?? ''}`}</Hint>
      </SettingsPage>
      {usesServer() ? <ChangePasswordModal visible={changePasswordOpen} onClose={() => setChangePasswordOpen(false)} /> : null}
    </>
  );
}
