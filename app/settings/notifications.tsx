// Settings > Notifications: which devices tell you, and about what. The Android app's is NoticesPage.kt.
import { useEffect, useState } from 'react';
import { CardBlock, GroupLabel, Hint, ListRow, SettingsPage } from '../../src/components/SettingsKit';
import { useProfiles } from '../../src/context/ProfilesContext';
import { getNotices, NoticePrefs, noticesOn, noticeSupport, saveNotices, sendTest, turnOff, turnOn } from '../../src/lib/notifications';
import { getDefaultRegion } from '../../src/lib/preferences';
import { colors } from '../../src/theme/colors';

const KINDS: { key: keyof NoticePrefs; label: string; detail: string }[] = [
  { key: 'episodes', label: 'New episodes', detail: 'Of the shows on your list' },
  { key: 'seasons', label: 'New seasons', detail: 'When one starts, or comes out all at once' },
  { key: 'home', label: 'Digital releases', detail: 'When a movie can be watched at home' },
  { key: 'cinema', label: 'Cinema releases', detail: 'When a movie opens in your region' },
];

export default function NotificationSettingsScreen() {
  const { activeProfile } = useProfiles();
  const id = activeProfile.id;
  const [prefs, setPrefs] = useState<NoticePrefs | null>(null);
  const [key, setKey] = useState('');
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const support = noticeSupport();
  const failed = (e: unknown) => setSaid({ ok: false, text: e instanceof Error ? e.message : 'That didn’t work. Try again.' });

  useEffect(() => {
    let live = true;
    getNotices(id)
      .then((r) => {
        if (live) (setPrefs(r.prefs), setKey(r.key));
      })
      .catch((e) => live && failed(e));
    noticesOn(id)
      .then((v) => live && setOn(v))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);

  const toggle = async () => {
    if (busy || !prefs) return;
    setBusy(true);
    setSaid(null);
    try {
      if (on) await turnOff(id);
      else {
        await turnOn(id, key);
        // Cinema dates go by your region.
        await saveNotices(id, prefs, await getDefaultRegion());
      }
      setOn(!on);
    } catch (e) {
      failed(e);
    }
    setBusy(false);
  };
  const change = async (k: keyof NoticePrefs) => {
    if (!prefs) return;
    const next = { ...prefs, [k]: !prefs[k] };
    setPrefs(next);
    try {
      await saveNotices(id, next, await getDefaultRegion());
    } catch (e) {
      setPrefs(prefs);
      failed(e);
    }
  };
  const test = async () => {
    setSaid(null);
    try {
      await sendTest(id);
      setSaid({ ok: true, text: 'Sent. It should show up in a few seconds.' });
    } catch (e) {
      failed(e);
    }
  };

  return (
    <SettingsPage title="Notifications">
      <Hint>{`Hear when something on ${activeProfile.name}’s My List comes out, even with WalkerFlix closed.`}</Hint>
      <GroupLabel>THIS DEVICE</GroupLabel>
      {support === 'ok' ? (
        <>
          <CardBlock>
            <ListRow label="Notifications on this device" detail={busy ? 'One moment…' : 'Turn them on once on each device you want them on'} toggle={on} onPress={() => void toggle()} />
            {on ? <ListRow label="Send a test" icon="notifications-outline" tint={colors.accent} chevron={false} onPress={() => void test()} /> : null}
          </CardBlock>
          {on ? <Hint>With this on for more than one profile, each notification says whose list it’s from.</Hint> : null}
        </>
      ) : (
        <Hint color={colors.accent}>
          {
            {
              install: 'On an iPhone or iPad, add WalkerFlix to the Home Screen first: press Share, then Add to Home Screen. Open it from there and come back to this page.',
              http: 'Browsers only allow notifications over a secure (https) address. Open WalkerFlix by its https address to turn them on.',
              old: 'This browser doesn’t support notifications.',
            }[support]
          }
        </Hint>
      )}
      {said ? <Hint color={said.ok ? colors.success : colors.danger}>{said.text}</Hint> : null}
      {prefs ? (
        <>
          <GroupLabel>TELL ME ABOUT</GroupLabel>
          <CardBlock>
            {KINDS.map((k) => (
              <ListRow key={k.key} label={k.label} detail={k.detail} toggle={prefs[k.key]} onPress={() => void change(k.key)} />
            ))}
          </CardBlock>
          <Hint>These follow your profile onto every device. Episodes are announced once they’ve really aired, and ones you’ve already watched aren’t.</Hint>
        </>
      ) : null}
    </SettingsPage>
  );
}
