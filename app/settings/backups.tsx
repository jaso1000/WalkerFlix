// Settings > Admin > Backups: the ones there are, making one, taking one away and putting one back.
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { PromptModal } from '../../src/components/PromptModal';
import { ActionButton, CardBlock, GroupLabel, Hint, ListRow, SettingsPage } from '../../src/components/SettingsKit';
import { useAuth } from '../../src/context/AuthContext';
import { alert } from '../../src/lib/alert';
import { Backup, Backups, backUpNow, deleteBackup, downloadBackup, KIND, loadBackups, MIN_PASSWORD, pickFile, restoreBackup, setNightly, setSecondPassword, uploadBackup } from '../../src/lib/backups';
import { formatBytes } from '../../src/lib/format';
import { isTv } from '../../src/tv/tv';
import { colors } from '../../src/theme/colors';

const why = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const when = (at: number) => new Date(at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const ICONS = { auto: 'moon-outline', manual: 'archive-outline', update: 'arrow-up-circle-outline', restore: 'arrow-undo-outline', upload: 'cloud-upload-outline' } as const;
/** `first`: a new password, once typed. It's asked for twice, as a slip would make the backup useless. */
type Asking = ({ for: 'second' } | { for: 'download' | 'restore'; b: Backup }) & { first?: string };
const sizeOf = (n: number) => (n < 2 ** 20 ? `${Math.ceil(n / 1024)} KB` : formatBytes(n));

export default function BackupsScreen() {
  const { role } = useAuth();
  const [all, setAll] = useState<Backups | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  /** One thing at a time. True if it worked. */
  const run = useCallback(async (what: string, go: () => Promise<Backups | void>) => {
    setBusy(what);
    setError(null);
    try {
      const now = await go();
      if (now) setAll(now);
      return true;
    } catch (e) {
      setError(why(e));
      return false;
    } finally {
      setBusy(null);
    }
  }, []);
  useEffect(() => {
    if (role === 'admin') void run('load', loadBackups);
  }, [role, run]);

  if (role !== 'admin') {
    return (
      <SettingsPage title="Backups">
        <Hint>Only the admin can see this.</Hint>
      </SettingsPage>
    );
  }

  const putBack = async (b: Backup, password?: string) => {
    // Nobody's signed in any more, and everything on the page is from before.
    if (await run('restore', async () => void (await restoreBackup(b.id, password)))) window.location.assign('/');
  };
  const askRestore = (b: Backup) =>
    alert(`Go back to ${when(b.at)}?`, 'Lists, history, accounts and settings go back to how they were then. How things are now is saved first.\n\nEveryone has to sign in again, and anything playing stops.', [
      { text: 'Restore', style: 'destructive', onPress: () => (b.locked ? setAsking({ for: 'restore', b }) : void putBack(b)) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  const askDelete = (b: Backup) =>
    alert('Delete this backup?', b.here && b.there ? 'The copy in the second folder goes too. This can’t be undone.' : 'This can’t be undone.', [
      { text: 'Delete', style: 'destructive', onPress: () => void run('delete', () => deleteBackup(b.id)) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  const open = (b: Backup) =>
    alert(when(b.at), `${KIND[b.kind]} · WalkerFlix ${b.version}`, [
      { text: 'Restore', onPress: () => askRestore(b) },
      // A TV has nowhere to put it.
      ...(isTv ? [] : [{ text: 'Download', onPress: () => (b.locked ? void run('download', () => downloadBackup(b.id)) : setAsking({ for: 'download', b })) }]),
      { text: 'Delete', style: 'destructive' as const, onPress: () => askDelete(b) },
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  const upload = async () => {
    const file = await pickFile();
    if (!file) return;
    let added: Backup | undefined;
    await run('upload', async () => {
      const r = await uploadBackup(file);
      added = r.list.find((b) => b.id === r.id);
      return r;
    });
    if (added) askRestore(added);
  };
  const second = () =>
    all?.second.on
      ? alert('Second folder', 'Copies already there keep the password they were made with.', [
          { text: 'Change the password', onPress: () => setAsking({ for: 'second' }) },
          { text: 'Stop saving copies', style: 'destructive', onPress: () => void run('second', () => setSecondPassword(null)) },
          { text: 'Cancel', style: 'cancel' },
        ])
      : setAsking({ for: 'second' });
  const answer = (password: string) => {
    const a = asking!;
    const stop = (say: string) => (setError(say), setAsking(null));
    if (a.for !== 'restore') {
      if (password.length < MIN_PASSWORD) return stop(`Use a password of at least ${MIN_PASSWORD} characters.`);
      if (!a.first) return (setError(null), setAsking({ ...a, first: password }));
      if (a.first !== password) return stop('Those passwords weren’t the same. Try again.');
    }
    setAsking(null);
    if (a.for === 'second') void run('second', () => setSecondPassword(password));
    else if (a.for === 'download') void run('download', () => downloadBackup(a.b.id, password));
    else void putBack(a.b, password);
  };
  const working = busy && busy !== 'load' ? { now: 'Backing up…', restore: 'Restoring…', upload: 'Uploading…', download: 'Getting it ready…', second: 'Saving…', delete: 'Deleting…' }[busy] : undefined;

  return (
    <SettingsPage title="Backups">
      {error ?? all?.wrong ? <Hint color={colors.danger}>{error ?? all!.wrong!}</Hint> : null}
      {working ? <Hint>{working}</Hint> : null}
      {all ? (
        <>
          <CardBlock>
            <ListRow label="Back up every night" detail="Keeps the last 7" icon="moon-outline" tint={colors.brand} toggle={all.auto} onPress={() => void run('auto', () => setNightly(!all.auto))} />
            {all.second.ready || all.second.on ? (
              <ListRow label="Save a copy in the second folder" detail={all.second.on ? 'Locked with your password' : 'Set a password to turn it on'} value={all.second.on ? 'On' : 'Off'} icon="server-outline" tint={all.second.wrong ? colors.danger : colors.brand} onPress={second} />
            ) : null}
          </CardBlock>
          {all.second.on && all.second.wrong ? <Hint color={colors.danger}>{all.second.wrong}</Hint> : null}
          <ActionButton label="Back up now" icon="archive-outline" primary busy={busy === 'now'} disabled={!!busy} onPress={() => void run('now', backUpNow)} />

          <GroupLabel>{`BACKUPS (${all.list.length})`}</GroupLabel>
          {all.list.length ? (
            <CardBlock>
              {all.list.map((b) => (
                <ListRow key={b.id} label={when(b.at)} detail={[KIND[b.kind], sizeOf(b.size), b.there && (b.here ? 'Copied' : 'Second folder'), b.locked && 'Needs its password'].filter(Boolean).join(' · ')} icon={ICONS[b.kind]} tint={colors.brand} onPress={() => !busy && open(b)} />
              ))}
            </CardBlock>
          ) : (
            <Hint>None yet.</Hint>
          )}
          {isTv ? null : <ActionButton label="Restore from a file" icon="cloud-upload-outline" disabled={!!busy} onPress={() => void upload()} />}
          <Hint>Not included: videos kept on the server, and InfiniDysk’s own settings.</Hint>
        </>
      ) : error ? null : (
        <ActivityIndicator color={colors.brand} />
      )}
      {asking ? (
        <PromptModal
          key={asking.first ? 'again' : 'first'}
          visible
          secureTextEntry
          title={asking.for === 'restore' ? 'This backup’s password' : asking.first ? 'Type it again' : 'Choose a password'}
          placeholder={asking.for === 'restore' || asking.first ? 'Password' : 'You’ll need it to restore, so save it'}
          confirmLabel={asking.for !== 'restore' && !asking.first ? 'Next' : { second: 'Turn on', download: 'Download', restore: 'Restore' }[asking.for]}
          onConfirm={answer}
          onCancel={() => setAsking(null)}
        />
      ) : null}
    </SettingsPage>
  );
}
