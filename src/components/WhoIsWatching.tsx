// "Who's watching?" - the profile picker (Netflix/Plex style), shared by the phone/web app (app/who.tsx)
// and the TV (tv/app/who.tsx). Big avatar tiles that work with touch, a mouse or a TV remote.
// Profiles can be kids profiles (rating limit), have a 4-digit PIN, and share another profile's
// services so a new family member's profile works straight away. Kids profiles can't manage
// profiles; switching to a PIN-locked profile asks for its PIN.
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Platform, Pressable, PressableStateCallbackType, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useProfiles } from '../context/ProfilesContext';
import { alert, menu } from '../lib/alert';
import { KIDS_LEVELS, KidsLevel, kidsLevelLabel } from '../lib/contentRating';
import { allowTheirList, hiddenFrom } from '../lib/hideTitles';
import { forMobile, HEIGHT_OPTIONS, LimitsHere, limitsHere, MBPS_OPTIONS, setLimitsHere } from '../lib/playbackPrefs';
import { canPickPhoto, pickProfilePhoto } from '../lib/profilePhoto';
import { Profile, PROFILE_AVATARS, PROFILE_COLORS } from '../lib/profiles';
import { colors } from '../theme/colors';
import { ProfileAvatar } from './ProfileAvatar';
import { PromptModal } from './PromptModal';
import { Sheet, SheetButton } from './Sheet';

const tv = Platform.isTV;
const focusStyle = (st: PressableStateCallbackType) => ((st as { focused?: boolean }).focused ? styles.focused : null);

export function WhoIsWatching({ home = '/' }: { home?: string }) {
  const { profiles, activeProfile, switchProfile, addProfile, updateProfile, renameProfile, moveProfile, deleteProfile, servicesProfileId } = useProfiles();
  const { manage } = useLocalSearchParams<{ manage?: string }>();
  const [managing, setManaging] = useState(manage === '1' && !activeProfile.kids);
  const [pinFor, setPinFor] = useState<{ title: string; check?: string; done: (pin: string) => void } | null>(null);
  const [nameFor, setNameFor] = useState<{ title: string; initial?: string; done: (name: string) => void } | null>(null);
  const [pictureFor, setPictureFor] = useState<string | null>(null);
  const canManage = !activeProfile.kids;
  const fail = (e: unknown) => alert('Something went wrong', e instanceof Error ? e.message : String(e));

  const enter = (p: Profile) => {
    const go = () =>
      // The app's screens reload for the new profile (keyed Stack); then go home (on the web the
      // reloaded screens would otherwise reopen at this page's address).
      (p.id === activeProfile.id ? Promise.resolve() : switchProfile(p.id))
        .then(() => setTimeout(() => router.replace(home as never), 60))
        .catch(fail);
    if (p.pin && p.id !== activeProfile.id) setPinFor({ title: `Enter ${p.name}'s PIN`, check: p.pin, done: go });
    else go();
  };

  const owners = (p: Profile) => profiles.filter((o) => o.id !== p.id && !o.servicesFrom);
  // The same menu, in the same order, as the native apps (WhoScreen.kt).
  const edit = async (p: Profile, open?: 'quality') => {
    const save = (patch: Partial<Profile>) => () => void updateProfile(p.id, patch).catch(fail);
    const section = (name: string, icon: 'shuffle' | 'map', gone: boolean, patch: (gone?: true) => Partial<Profile>) => ({
      text: name,
      detail: gone ? 'Removed' : 'Shown',
      icon,
      onPress: () =>
        menu(`${name} for ${p.name}`, [
          { text: 'Show it', selected: !gone, onPress: save(patch(undefined)) },
          { text: 'Remove it', detail: 'It’s gone from their menu on every device', selected: gone, onPress: save(patch(true)) },
        ]),
    });
    const age = () =>
      menu('Kids profile', [
        { text: 'Not a kids profile', selected: !p.kids, onPress: save({ kids: undefined, listOnly: undefined, noSpin: undefined, noFranchises: undefined }) },
        ...KIDS_LEVELS.map((l) => ({ text: l.label, detail: l.detail, selected: p.kids === l.value, onPress: save({ kids: l.value }) })),
      ]);
    const picture = () =>
      menu('Name & picture', [
        { text: 'Change picture', icon: 'image-outline', onPress: () => setPictureFor(p.id) },
        { text: 'Rename', icon: 'pencil', onPress: () => setNameFor({ title: 'Rename profile', initial: p.name, done: (n) => void renameProfile(p.id, n).catch(fail) }) },
        ...(profiles.length > 1
          ? [
              {
                text: 'Change order',
                icon: 'swap-horizontal' as const,
                onPress: () => {
                  const others = profiles.filter((o) => o.id !== p.id);
                  const at = profiles.findIndex((o) => o.id === p.id);
                  const put = (to: number) => () => void (to !== at && moveProfile(p.id, to).catch(fail));
                  menu(`Where should ${p.name} go?`, [
                    { text: 'First', selected: at === 0, onPress: put(0) },
                    ...others.map((o, i) => ({ text: `After ${o.name}`, selected: at === i + 1, onPress: put(i + 1) })),
                  ]);
                },
              },
            ]
          : []),
      ]);
    const kids = () =>
      menu(`Kids settings for ${p.name}`, [
        { text: 'Age limit', detail: kidsLevelLabel(p.kids!), icon: 'people-outline', onPress: age },
        {
          text: 'What they can watch',
          detail: p.listOnly ? 'Only what’s on their My List' : 'Anything for their age',
          icon: 'albums-outline' as const,
          onPress: () =>
            menu('What they can watch', [
              { text: 'Anything for their age', detail: 'They can search and look around', selected: !p.listOnly, onPress: save({ listOnly: undefined }) },
              { text: 'Only what’s on their My List', detail: 'No search, and they can’t add to it. You do, with Add to someone else’s list on any title.', selected: !!p.listOnly, onPress: save({ listOnly: true }) },
            ]),
        },
        { text: 'Allow everything on their list', detail: 'Even what’s rated above them', icon: 'checkmark-done', onPress: () => allowTheirList(p.id, p.name) },
        { text: 'Hidden titles', detail: 'What you’ve hidden from them', icon: 'eye-off-outline', onPress: () => void hiddenFrom(p.id, p.name) },
        section('Spin', 'shuffle', !!p.noSpin, (noSpin) => ({ noSpin })),
        // Already gone when it's only their list.
        ...(p.listOnly ? [] : [section('Franchises', 'map', !!p.noFranchises, (noFranchises) => ({ noFranchises }))]),
      ]);
    const here = await limitsHere(p.id);
    const same = 'Same as their other devices';
    const height = HEIGHT_OPTIONS.map((o) => ({ label: o.label, value: o.value ?? 0 }));
    const rate = MBPS_OPTIONS.map((o) => ({ label: o.label, value: o.value ?? 0 }));
    const said = (list: typeof height, v?: number) => list.find((o) => o.value === v)?.label.replace(/ \(.*\)$/, '');
    const limit = (text: string, key: keyof LimitsHere, list: typeof height, icon: 'tv-outline' | 'speedometer-outline' | 'phone-portrait-outline') => {
      const put = (v?: number) => () => void setLimitsHere(p.id, { ...here, [key]: v }).then(() => edit(p, 'quality'), fail);
      return {
        text,
        detail: said(list, here?.[key]) ?? same,
        icon,
        onPress: () => menu(text, [{ text: same, selected: here?.[key] === undefined, onPress: put() }, ...list.map((o) => ({ text: o.label, selected: here?.[key] === o.value, onPress: put(o.value) }))]),
      };
    };
    const quality = () => menu(`${p.name} on this device`, [limit('Highest resolution', 'maxHeight', height, 'tv-outline'), limit('Bitrate limit', 'maxMbps', rate, 'speedometer-outline'), limit('Resolution on mobile data', 'cellHeight', forMobile(HEIGHT_OPTIONS), 'phone-portrait-outline'), limit('Bitrate on mobile data', 'cellMbps', forMobile(MBPS_OPTIONS), 'phone-portrait-outline')]);
    if (open === 'quality') return quality();
    menu(p.name, [
      { text: 'Name & picture', icon: 'image-outline', onPress: picture },
      p.kids
        ? { text: 'Kids settings', detail: [kidsLevelLabel(p.kids), p.listOnly && 'only their My List'].filter(Boolean).join(', '), icon: 'people-outline', onPress: kids }
        : { text: 'Kids profile', detail: 'No', icon: 'people-outline', onPress: age },
      { text: 'Quality on this device', detail: [said(height, here?.maxHeight), said(rate, here?.maxMbps), (here?.cellHeight ?? here?.cellMbps) !== undefined && 'own limits on mobile data'].filter(Boolean).join(', ') || same, icon: 'tablet-portrait-outline', onPress: quality },
      {
        text: 'PIN',
        detail: p.pin ? 'On' : 'Off',
        icon: 'lock-closed',
        onPress: () => {
          const pick = () => setPinFor({ title: 'New 4-digit PIN', done: (pin) => save({ pin })() });
          if (!p.pin) return pick();
          menu('PIN', [
            { text: 'Change PIN', icon: 'lock-closed', onPress: pick },
            { text: 'Remove PIN', icon: 'close', onPress: save({ pin: undefined }) },
          ]);
        },
      },
      {
        text: 'Services',
        detail: p.servicesFrom ? `Same as ${profiles.find((o) => o.id === p.servicesFrom)?.name ?? 'another profile'}` : 'Its own',
        icon: 'server-outline',
        onPress: () =>
          menu('Services', [
            { text: 'Its own', detail: 'Set up under Settings > Services in this profile', selected: !p.servicesFrom, onPress: save({ servicesFrom: undefined }) },
            ...owners(p).map((o) => ({ text: `Same as ${o.name}`, selected: p.servicesFrom === o.id, onPress: save({ servicesFrom: o.id }) })),
          ]),
      },
      ...(profiles.length > 1
        ? [
            {
              text: 'Delete profile',
              icon: 'trash-outline' as const,
              style: 'destructive' as const,
              onPress: () =>
                alert(`Delete ${p.name}?`, 'Its My List, watch history and any services set up under it are removed. This can’t be undone.', [
                  { text: 'Delete profile', style: 'destructive', onPress: () => void deleteProfile(p.id).catch(fail) },
                  { text: 'Cancel', style: 'cancel' },
                ]),
            },
          ]
        : []),
    ]);
  };

  const add = () =>
    setNameFor({
      title: 'New profile',
      done: (name) =>
        menu(`Is ${name} for a child?`, [
          { text: 'No', detail: 'Everything your server can find', onPress: () => void create(name) },
          ...KIDS_LEVELS.map((l) => ({ text: l.label, detail: l.detail, onPress: () => void create(name, l.value) })),
        ]),
    });
  // New profiles use the current services, so they work straight away (changeable under Manage).
  // ...and start with a random fun picture (changeable under Manage, like Netflix).
  const create = (name: string, kids?: KidsLevel) =>
    addProfile(name, { kids, servicesFrom: servicesProfileId, avatar: PROFILE_AVATARS[Math.floor(Math.random() * PROFILE_AVATARS.length)], color: Math.floor(Math.random() * PROFILE_COLORS.length) }, { switchTo: false }).catch(fail);

  const narrow = useWindowDimensions().width < 440;
  const tile = tv ? 124 : narrow ? 140 : 168; // TV lays out at ~960x540 dp; phones fit two across
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.heading}>{managing ? 'Manage profiles' : 'Who’s watching?'}</Text>
        <View style={styles.grid}>
          {profiles.map((p, i) => (
            <Pressable
              key={p.id}
              style={(st) => [styles.tile, { width: tile }, focusStyle(st)]}
              hasTVPreferredFocus={p.id === activeProfile.id}
              onPress={() => (managing ? void edit(p) : enter(p))}
              accessibilityLabel={p.name}
            >
              <View>
                <ProfileAvatar profile={p} index={i} size={tile - 28} radius={18} style={p.id === activeProfile.id && styles.avatarOn} />
                {managing ? (
                  <View style={styles.editBadge}>
                    <Ionicons name="pencil" size={18} color="#fff" />
                  </View>
                ) : null}
              </View>
              <Text style={styles.name} numberOfLines={1}>
                {p.name}
              </Text>
              <View style={styles.tags}>
                {p.kids ? <Text style={styles.kids}>KIDS</Text> : null}
                {p.pin ? <Ionicons name="lock-closed" size={14} color={colors.textMuted} /> : null}
              </View>
            </Pressable>
          ))}
        </View>
        {canManage ? (
          <View style={styles.actions}>
            <Pressable style={(st) => [styles.manage, focusStyle(st)]} onPress={add}>
              <Ionicons name="add" size={18} color={colors.textPrimary} />
              <Text style={styles.manageText}>Add profile</Text>
            </Pressable>
            <Pressable style={(st) => [styles.manage, focusStyle(st)]} onPress={() => setManaging(!managing)}>
              <Ionicons name={managing ? 'checkmark' : 'pencil'} size={18} color={colors.textPrimary} />
              <Text style={styles.manageText}>{managing ? 'Done' : 'Manage profiles'}</Text>
            </Pressable>
          </View>
        ) : null}
        {managing ? <Text style={styles.hint}>Give your own profile a PIN so kids can’t switch to it.</Text> : null}
      </ScrollView>

      <PicturePicker
        profile={profiles.find((p) => p.id === pictureFor)}
        index={profiles.findIndex((p) => p.id === pictureFor)}
        onChange={(patch) => pictureFor && updateProfile(pictureFor, patch).catch(fail)}
        onClose={() => setPictureFor(null)}
        fail={fail}
      />
      <PinPad
        visible={!!pinFor}
        title={pinFor?.title ?? ''}
        check={pinFor?.check}
        onDone={(pin) => {
          const f = pinFor;
          setPinFor(null);
          f?.done(pin);
        }}
        onCancel={() => setPinFor(null)}
      />
      <PromptModal
        key={`${nameFor?.title}|${nameFor?.initial}`}
        visible={!!nameFor}
        title={nameFor?.title ?? ''}
        initialValue={nameFor?.initial}
        placeholder="Name"
        confirmLabel="Save"
        onCancel={() => setNameFor(null)}
        onConfirm={(name) => {
          const f = nameFor;
          setNameFor(null);
          if (name.trim()) f?.done(name.trim());
        }}
      />
    </View>
  );
}

// Change a profile's picture: upload a photo (phone/web), pick a fun default, or just the initial;
// plus the colour behind it. Changes apply as you pick them.
function PicturePicker({
  profile,
  index,
  onChange,
  onClose,
  fail,
}: {
  profile?: Profile;
  index: number;
  onChange: (patch: Partial<Profile>) => void;
  onClose: () => void;
  fail: (e: unknown) => void;
}) {
  const [busy, setBusy] = useState(false);
  const upload = () => {
    setBusy(true);
    pickProfilePhoto()
      .then((photo) => photo && onChange({ photo }))
      .catch(fail)
      .finally(() => setBusy(false));
  };
  const cell = tv ? 44 : 52;
  return (
    <Sheet visible={!!profile} cancel={null} onClose={onClose}>
        {profile ? (
            <View style={styles.picContent}>
              <View style={styles.picHeader}>
                <ProfileAvatar profile={profile} index={index} size={tv ? 72 : 88} radius={16} />
                <View style={{ flex: 1, gap: 8 }}>
                  <Text style={styles.pinTitle} numberOfLines={1}>
                    {profile.name}
                  </Text>
                  {canPickPhoto ? (
                    <Pressable style={(st) => [styles.picButton, focusStyle(st)]} onPress={upload} disabled={busy}>
                      <Ionicons name="image-outline" size={18} color={colors.textPrimary} />
                      <Text style={styles.picButtonText}>{busy ? 'Loading…' : profile.photo ? 'Upload a different photo' : 'Upload a photo'}</Text>
                    </Pressable>
                  ) : null}
                  {profile.photo || profile.avatar ? (
                    <Pressable style={(st) => [styles.picButton, focusStyle(st)]} onPress={() => onChange({ photo: undefined, avatar: undefined })}>
                      <Text style={styles.picButtonText}>Just the initial</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <Text style={styles.picLabel}>Pictures</Text>
              <View style={styles.picGrid}>
                {PROFILE_AVATARS.map((a, k) => (
                  <Pressable
                    key={a}
                    hasTVPreferredFocus={k === 0}
                    style={(st) => [styles.picCell, { width: cell, height: cell }, !profile.photo && profile.avatar === a && styles.picOn, focusStyle(st)]}
                    onPress={() => onChange({ avatar: a, photo: undefined })}
                    accessibilityLabel={`Picture ${a}`}
                  >
                    <Text style={{ fontSize: cell * 0.58 }} allowFontScaling={false}>
                      {a}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.picLabel}>Colour</Text>
              <View style={styles.picGrid}>
                {PROFILE_COLORS.map((c, k) => (
                  <Pressable
                    key={c}
                    style={(st) => [styles.swatch, { backgroundColor: c }, (profile.color ?? index) % PROFILE_COLORS.length === k && styles.picOn, focusStyle(st)]}
                    onPress={() => onChange({ color: k })}
                    accessibilityLabel={`Colour ${k + 1}`}
                  />
                ))}
              </View>

              <SheetButton label="Done" onPress={onClose} />
            </View>
        ) : null}
    </Sheet>
  );
}

// 4-digit PIN entry with an on-screen keypad (works with a TV remote). With `check`, a wrong PIN
// shakes it off and clears; without, whatever's entered is the new PIN.
function PinPad({ visible, title, check, onDone, onCancel }: { visible: boolean; title: string; check?: string; onDone: (pin: string) => void; onCancel: () => void }) {
  const [digits, setDigits] = useState('');
  const [wrong, setWrong] = useState(false);
  const press = (d: string) => {
    const next = (digits + d).slice(0, 4);
    setWrong(false);
    if (next.length < 4) return setDigits(next);
    if (check && next !== check) {
      setWrong(true);
      setDigits('');
      return;
    }
    setDigits('');
    onDone(next);
  };
  const cancel = () => {
    setDigits('');
    setWrong(false);
    onCancel();
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'];
  return (
    <Sheet visible={visible} onClose={cancel}>
        <View style={styles.pinCard}>
          <Text style={styles.pinTitle}>{title}</Text>
          <View style={styles.dots}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={[styles.dot, i < digits.length && styles.dotOn, wrong && styles.dotWrong]} />
            ))}
          </View>
          <Text style={styles.pinError}>{wrong ? 'Wrong PIN - try again' : ' '}</Text>
          <View style={styles.keypad}>
            {keys.map((k) =>
              k ? (
                <Pressable
                  key={k}
                  style={(st) => [styles.key, focusStyle(st)]}
                  hasTVPreferredFocus={k === '1'}
                  onPress={() => (k === 'back' ? setDigits(digits.slice(0, -1)) : press(k))}
                  accessibilityLabel={k === 'back' ? 'Delete' : k}
                >
                  {k === 'back' ? <Ionicons name="backspace-outline" size={22} color={colors.textPrimary} /> : <Text style={styles.keyText}>{k}</Text>}
                </Pressable>
              ) : (
                <View key="gap" style={[styles.key, { backgroundColor: 'transparent' }]} />
              )
            )}
          </View>
        </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: tv ? 20 : 32, gap: tv ? 18 : 28 },
  heading: { color: colors.textPrimary, fontSize: tv ? 26 : 30, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: tv ? 14 : 18, maxWidth: 1100 },
  tile: { alignItems: 'center', padding: tv ? 10 : 14, borderRadius: 16, gap: tv ? 6 : 10, borderWidth: 3, borderColor: 'transparent' },
  focused: { borderColor: '#fff', transform: [{ scale: 1.05 }] },
  avatar: { borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  avatarOn: { borderWidth: 3, borderColor: '#fff' },
  picContent: { padding: 14, gap: tv ? 8 : 12 },
  picHeader: { flexDirection: 'row', alignItems: 'center', gap: 18, marginBottom: 4 },
  picButton: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8, backgroundColor: colors.surfaceAlt, borderWidth: 2, borderColor: 'transparent' },
  picButtonText: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  picLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase', marginTop: 6 },
  picGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  picCell: { borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceAlt, borderWidth: 2, borderColor: 'transparent' },
  picOn: { borderColor: colors.brand },
  swatch: { width: tv ? 32 : 40, height: tv ? 32 : 40, borderRadius: tv ? 16 : 20, borderWidth: 3, borderColor: 'transparent' },
  initial: { color: '#fff', fontWeight: '800' },
  editBadge: { position: 'absolute', right: 8, bottom: 8, width: 32, height: 32, borderRadius: 8, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  name: { color: colors.textPrimary, fontSize: tv ? 15 : 17, fontWeight: '700', maxWidth: '100%' },
  tags: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 18 },
  kids: { color: colors.background, backgroundColor: colors.brand, fontSize: 11, fontWeight: '800', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, overflow: 'hidden' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12 },
  manage: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.textMuted },
  manageText: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  hint: { color: colors.textMuted, fontSize: 14, textAlign: 'center' },
  pinCard: { alignItems: 'center', gap: 14, paddingVertical: 14 },
  pinTitle: { color: colors.textPrimary, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  dots: { flexDirection: 'row', gap: 16 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.textSecondary },
  dotOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  dotWrong: { borderColor: colors.danger },
  pinError: { color: colors.danger, fontSize: 13, fontWeight: '600' },
  keypad: { flexDirection: 'row', flexWrap: 'wrap', width: 3 * 84, gap: 0 },
  key: { width: 76, height: 60, margin: 4, borderRadius: 10, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  keyText: { color: colors.textPrimary, fontSize: 24, fontWeight: '700' },
});
