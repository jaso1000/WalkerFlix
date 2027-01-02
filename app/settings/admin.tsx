// Settings > Admin: who's watching, the devices that are signed in and what each may do, and the rest of
// what only the admin looks after. The native apps' is ui/AdminScreen.kt.
import type { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { ActionSheet } from '../../src/components/ActionSheet';
import { PromptModal } from '../../src/components/PromptModal';
import { ActionButton, CardBlock, GroupLabel, Hint, ListRow, SettingsPage } from '../../src/components/SettingsKit';
import { useAuth } from '../../src/context/AuthContext';
import { useProfiles } from '../../src/context/ProfilesContext';
import { AdminDevice, AdminState, changeDevice, DeviceChange, isKnown, isOld, loadAdmin, lookForUpdate, rulesText, seenText, ServerUpdate, setAutoUpdate, signOutDevice, signOutOld, updateServer } from '../../src/lib/admin';
import { alert } from '../../src/lib/alert';
import { formatBytes } from '../../src/lib/format';
import { LIMIT_HEIGHTS, LIMIT_MBPS } from '../../src/lib/users';
import { colors } from '../../src/theme/colors';
import { useBackLeaves } from '../../src/tv/tv';

const why = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const ICONS: Record<AdminDevice['kind'], keyof typeof Ionicons.glyphMap> = { tv: 'tv-outline', phone: 'phone-portrait-outline', tablet: 'tablet-portrait-outline', computer: 'laptop-outline', unknown: 'help-circle-outline' };
const lines = (...l: (string | false | undefined)[]) => l.filter(Boolean).join('\n');
const SAME = 'Same as at home';
const OWN = 'Up to the device';
/** What it goes by itself, when we know. */
const own = (v?: string | false) => (v ? `${v} (its own)` : OWN);
const heightName = (h: number) => (h >= 2160 ? '4K' : `${h}p`);
const HEIGHTS = [LIMIT_HEIGHTS[0], { value: 2160, label: '4K' }, ...LIMIT_HEIGHTS.slice(1)];
const said = (list: { value?: number; label: string }[], v: number | undefined, none: string) => (v ? (list.find((o) => o.value === v)?.label ?? String(v)) : none);
const PLAY = 'Play it anyway';
const SHRINK = 'Shrink it to fit';
const dots = (...l: (string | false | undefined)[]) => l.filter(Boolean).join(' · ');

function Device({ d, onChanged, onDone }: { d: AdminDevice; onChanged: (l: AdminDevice[]) => void; onDone: () => void }) {
  const [sheet, setSheet] = useState<'height' | 'mbps' | 'awayHeight' | 'awayMbps' | 'prefer' | 'dts' | 'lock' | null>(null);
  const [naming, setNaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (go: Promise<AdminDevice[]>, then?: () => void) => go.then((l) => (onChanged(l), setError(null), then?.())).catch((e) => setError(why(e)));
  const change = (body: DeviceChange) => void run(changeDevice(d.id, body));
  const app = / app/.test(d.model);
  const now = d.own?.now;
  return (
    <>
      <Hint>{lines(d.name !== d.model && d.model, dots(`Signed in as ${d.account}`, d.profile && `last watched as ${d.profile}`), dots(seenText(d), d.away === undefined ? undefined : d.away ? 'Away from home' : 'At home', d.version && `App ${d.version}`), d.watching && `Watching ${d.watching}`)}</Hint>
      {error ? <Hint color={colors.danger}>{error}</Hint> : null}
      <CardBlock>
        <ListRow label="Name" value={d.name} icon="pencil-outline" tint={colors.brand} onPress={() => setNaming(true)} />
      </CardBlock>

      <GroupLabel>QUALITY</GroupLabel>
      <CardBlock>
        <ListRow label="Highest quality" value={said(HEIGHTS, d.limits.maxHeight, own(now && (now.maxHeight ? heightName(now.maxHeight) : 'Best for its screen')))} onPress={() => setSheet('height')} />
        <ListRow label="Bandwidth" value={said(LIMIT_MBPS, d.limits.maxMbps, own(now && (now.maxMbps ? `${now.maxMbps} Mbps` : 'No limit')))} onPress={() => setSheet('mbps')} />
        {d.limitText ? <ListRow label="If only bigger is found" value={d.prefer ? PLAY : SHRINK} onPress={() => setSheet('prefer')} /> : null}
      </CardBlock>

      {d.kind === 'tv' ? null : (
        <>
          <GroupLabel>AWAY FROM HOME</GroupLabel>
          <CardBlock>
            <ListRow label="Highest quality" value={said(HEIGHTS, d.awayLimits.maxHeight, now && now.cellHeight >= 0 ? `${now.cellHeight ? heightName(now.cellHeight) : 'Best'} on mobile data (its own)` : SAME)} onPress={() => setSheet('awayHeight')} />
            <ListRow label="Bandwidth" value={said(LIMIT_MBPS, d.awayLimits.maxMbps, now && now.cellMbps >= 0 ? `${now.cellMbps ? `${now.cellMbps} Mbps` : 'No limit'} on mobile data (its own)` : SAME)} onPress={() => setSheet('awayMbps')} />
          </CardBlock>
        </>
      )}

      {app ? (
        <>
          <GroupLabel>SOUND</GroupLabel>
          <CardBlock>
            <ListRow label="Avoid DTS" detail="If the soundbar or TV can’t play it" value={d.noDts === undefined ? own(d.own?.known && (d.own.noDts ? 'On' : 'Off')) : d.noDts ? 'On' : 'Off'} onPress={() => setSheet('dts')} />
          </CardBlock>
        </>
      ) : null}

      <GroupLabel>SET ON THE DEVICE</GroupLabel>
      {d.own?.profiles.length ? (
        <CardBlock>
          {d.own.profiles.map((p) => (
            <ListRow key={p.id} label={p.name} detail={p.text} value={p.only ? 'This device' : 'All devices'} chevron={false} onPress={() => {}} />
          ))}
        </CardBlock>
      ) : null}
      {d.own?.profiles.length ? null : <Hint>{d.own?.known ? 'Nothing set.' : 'Shows once the updated app is opened on it.'}</Hint>}

      {d.here ? (
        <Hint>You’re using this one, so it can’t be locked or signed out here.</Hint>
      ) : (
        <>
          <GroupLabel>ACCESS</GroupLabel>
          <CardBlock>
            <ListRow label="Turn off playing" detail="It stays signed in, but nothing plays" toggle={d.blocked} onPress={() => change({ blocked: !d.blocked })} />
            <ListRow label="Lock to a profile" detail="Until it’s unlocked here or by password" value={d.lock?.name ?? 'Off'} icon="lock-closed-outline" tint={colors.brand} onPress={() => setSheet('lock')} />
            <ListRow
              label="Sign out"
              detail="For a lost or old device"
              icon="log-out-outline"
              tint={colors.danger}
              labelColor={colors.danger}
              chevron={false}
              onPress={() =>
                alert(`Sign out ${d.name}?`, 'Anything playing on it stops. Its name and limits here are forgotten.', [
                  { text: 'Sign out', style: 'destructive', onPress: () => void run(signOutDevice(d.id), onDone) },
                  { text: 'Cancel', style: 'cancel' },
                ])
              }
            />
          </CardBlock>
        </>
      )}
      <ActionButton label="Back to Admin" onPress={onDone} />

      <ActionSheet visible={sheet === 'height'} title="Highest quality" options={HEIGHTS.map((o) => ({ label: o.value ? o.label : OWN, selected: d.limits.maxHeight === o.value, onPress: () => change({ limits: { ...d.limits, maxHeight: o.value } }) }))} onClose={() => setSheet(null)} />
      <ActionSheet visible={sheet === 'mbps'} title="Bandwidth" options={LIMIT_MBPS.map((o) => ({ label: o.value ? o.label : OWN, selected: d.limits.maxMbps === o.value, onPress: () => change({ limits: { ...d.limits, maxMbps: o.value } }) }))} onClose={() => setSheet(null)} />
      <ActionSheet visible={sheet === 'awayHeight'} title="Quality away from home" options={HEIGHTS.map((o) => ({ label: o.value ? o.label : SAME, selected: d.awayLimits.maxHeight === o.value, onPress: () => change({ awayLimits: { ...d.awayLimits, maxHeight: o.value } }) }))} onClose={() => setSheet(null)} />
      <ActionSheet visible={sheet === 'awayMbps'} title="Bandwidth away from home" options={LIMIT_MBPS.map((o) => ({ label: o.value ? o.label : SAME, selected: d.awayLimits.maxMbps === o.value, onPress: () => change({ awayLimits: { ...d.awayLimits, maxMbps: o.value } }) }))} onClose={() => setSheet(null)} />
      <ActionSheet visible={sheet === 'prefer'} title="If only bigger is found" options={[{ label: PLAY, detail: 'A preference', selected: d.prefer, onPress: () => change({ prefer: true }) }, { label: SHRINK, detail: 'A limit: never more than this', selected: !d.prefer, onPress: () => change({ prefer: false }) }]} onClose={() => setSheet(null)} />
      <ActionSheet visible={sheet === 'dts'} title="Avoid DTS" options={([undefined, true, false] as const).map((v) => ({ label: v === undefined ? OWN : v ? 'On' : 'Off', selected: d.noDts === v, onPress: () => change({ noDts: v ?? null }) }))} onClose={() => setSheet(null)} />
      <ActionSheet visible={sheet === 'lock'} title="Lock to a profile" options={[{ label: 'Off', selected: !d.lock, onPress: () => change({ lock: null }) }, ...d.profiles.map((p) => ({ label: p.name, selected: d.lock?.id === p.id, onPress: () => change({ lock: p.id }) }))]} onClose={() => setSheet(null)} />
      {naming ? <PromptModal visible title="Name this device" initialValue={d.name === d.model ? '' : d.name} placeholder={d.model} onConfirm={(name) => (setNaming(false), change({ name }))} onCancel={() => setNaming(false)} /> : null}
    </>
  );
}

/** A Windows server updates itself from here. */
function Server({ s, watching, onChanged }: { s: ServerUpdate; watching: number; onChanged: (s: ServerUpdate) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [asked, setAsked] = useState(false);
  // The new version brings its own web app.
  const [first] = useState(s.version);
  useEffect(() => {
    if (s.version !== first && typeof window !== 'undefined') window.location?.reload?.();
  }, [s.version, first]);
  const run = (go: Promise<ServerUpdate>) => {
    setWaiting(true);
    return go.then((n) => (onChanged(n), setError(null))).catch((e) => setError(why(e))).finally(() => setWaiting(false));
  };
  const start = () =>
    alert(`Update to ${s.newest}?`, watching ? `${watching === 1 ? 'Someone is' : `${watching} people are`} watching, and it will stop for them.` : 'The server is away for a minute or two.', [
      { text: 'Update', onPress: () => void run(updateServer()) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  const note = error ?? s.failed ?? s.wrong;
  return (
    <>
      <GroupLabel>WINDOWS SERVER (BETA)</GroupLabel>
      <CardBlock>
        <ListRow label="Version" value={s.version} detail={s.newest ? `${s.newest} is out` : asked && !waiting && !note ? 'Up to date' : undefined} icon="logo-windows" tint={colors.brand} chevron={false} onPress={() => {}} />
        <ListRow label="Update by itself" detail="At night, when nobody’s watching" toggle={s.auto} onPress={() => void run(setAutoUpdate(!s.auto))} />
      </CardBlock>
      {s.busy ? <Hint>{s.step === 'installing' ? 'Installing. This page comes back by itself.' : 'Downloading the update…'}</Hint> : note ? <Hint color={colors.danger}>{note}</Hint> : null}
      {s.busy ? null : s.newest ? (
        <ActionButton label={`Update to ${s.newest}`} icon="download-outline" onPress={start} />
      ) : (
        <ActionButton label={waiting ? 'Checking…' : 'Check for updates'} onPress={() => (setAsked(true), void run(lookForUpdate()))} />
      )}
    </>
  );
}

export default function AdminScreen() {
  const { role } = useAuth();
  const { activeProfile } = useProfiles();
  const [state, setState] = useState<AdminState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [old, setOld] = useState(false);
  const last = useBackLeaves(state?.devices.some((d) => d.id === open) ? open : null, () => setOpen(null));
  useFocusEffect(
    useCallback(() => {
      if (role !== 'admin') return;
      let id: ReturnType<typeof setTimeout>;
      let stop = false;
      const ask = async () => {
        try {
          const s = await loadAdmin();
          if (!stop) (setState(s), setError(null));
        } catch (e) {
          if (!stop) setError(why(e));
        }
        if (!stop) id = setTimeout(ask, 10_000);
      };
      void ask();
      return () => {
        stop = true;
        clearTimeout(id);
      };
    }, [role])
  );

  if (role !== 'admin') {
    return (
      <SettingsPage title="Admin">
        <Hint>Only the admin can see this.</Hint>
      </SettingsPage>
    );
  }
  const device = state?.devices.find((d) => d.id === open);
  if (device) return <SettingsPage key={device.id} title={device.name}><Device d={device} onChanged={(devices) => setState((s) => s && { ...s, devices })} onDone={() => setOpen(null)} /></SettingsPage>;
  const kept = state?.kept;
  const known = state?.devices.filter(isKnown) ?? [];
  const shown = known.filter((d) => old || !isOld(d));
  const hidden = known.length - shown.length;
  const stale = state?.devices.filter((d) => d.old && !d.watching).length ?? 0;
  const staleText = `Sign out ${stale} old ${stale === 1 ? 'sign-in' : 'sign-ins'}`;
  const clearOld = () =>
    signOutOld().then(
      (devices) => (setState((s) => s && { ...s, devices }), setError(null)),
      (e) => setError(why(e))
    );
  const own = activeProfile.id === 'default';
  return (
    <SettingsPage key="list" title="Admin">
      {error && !state?.server?.busy ? <Hint color={colors.danger}>{error}</Hint> : null}
      {state ? (
        <>
          <GroupLabel>WATCHING NOW</GroupLabel>
          {state.watching.length ? (
            <CardBlock>
              {state.watching.map((w) => (
                <ListRow
                  key={w.key}
                  label={w.type === 'tv' ? `${w.title} · S${w.season} E${w.episode}` : w.title}
                  detail={dots(w.who, w.device, w.away && 'Away')}
                  value={w.state === 'paused' ? 'Paused' : `${w.percent}%`}
                  icon={w.state === 'paused' ? 'pause' : 'play'}
                  tint={colors.success}
                  chevron={own}
                  onPress={() => (own ? router.push('/stats') : undefined)}
                />
              ))}
            </CardBlock>
          ) : (
            <Hint>Nobody’s watching.</Hint>
          )}

          <GroupLabel>{`DEVICES (${known.length})`}</GroupLabel>
          <CardBlock>
            {shown.map((d) => (
              <ListRow
                key={d.id}
                label={d.name}
                detail={lines(dots(d.here ? 'This device' : seenText(d), d.account, d.profile, d.away && 'Away'), rulesText(d))}
                icon={ICONS[d.kind]}
                tint={d.blocked ? colors.danger : d.watching ? colors.success : rulesText(d) ? colors.accent : colors.brand}
                first={d.id === last}
                onPress={() => setOpen(d.id)}
              />
            ))}
          </CardBlock>
          {hidden ? <ActionButton label={`Show ${hidden} not used this week`} onPress={() => setOld(true)} /> : null}
          {stale ? (
            <ActionButton
              label={staleText}
              icon="log-out-outline"
              onPress={() =>
                alert(`${staleText}?`, 'Any still in use will need the password again.', [
                  { text: 'Sign out', style: 'destructive', onPress: () => void clearOld() },
                  { text: 'Cancel', style: 'cancel' },
                ])
              }
            />
          ) : null}
        </>
      ) : error ? null : (
        <ActivityIndicator color={colors.brand} />
      )}

      <GroupLabel>PEOPLE</GroupLabel>
      <CardBlock>
        <ListRow label="Accounts" detail="Sign-ins and limits" value={state ? String(state.accounts) : undefined} icon="person-add-outline" tint={colors.brand} onPress={() => router.push('/settings/users')} />
        {own ? <ListRow label="Who Can See Stats" icon="stats-chart-outline" tint={colors.brand} onPress={() => router.push('/settings/stats')} /> : null}
        {own ? <ListRow label="Add to Others’ Lists" icon="person-add-outline" tint={colors.brand} onPress={() => router.push('/settings/lists')} /> : null}
      </CardBlock>

      <GroupLabel>STORAGE</GroupLabel>
      <CardBlock>
        <ListRow
          label="Kept on Server"
          detail={kept ? dots(`${kept.titles} ${kept.titles === 1 ? 'title' : 'titles'}`, kept.size > 0 && `${formatBytes(kept.free)} free`, kept.saving > 0 && `${kept.saving} to save`, kept.stuck > 0 && `${kept.stuck} stuck`) : 'Shows and movies saved to your drive'}
          icon={kept?.stuck ? 'warning-outline' : 'server-outline'}
          tint={kept?.stuck ? colors.danger : colors.brand}
          onPress={() => router.push('/settings/kept')}
        />
        <ListRow label="Backups" detail="Accounts, lists, history and settings" icon="archive-outline" tint={colors.brand} onPress={() => router.push('/settings/backups')} />
      </CardBlock>

      {state?.server ? <Server s={state.server} watching={state.watching.length} onChanged={(server) => setState((x) => x && { ...x, server })} /> : null}
    </SettingsPage>
  );
}
