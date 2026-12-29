// Settings > Accounts: people with their own sign-in and profiles, and what each may use. Admin only.
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { ActionSheet } from '../../src/components/ActionSheet';
import { ActionButton, CardBlock, Field, GroupLabel, Hint, ListRow, SettingsPage } from '../../src/components/SettingsKit';
import { useAuth } from '../../src/context/AuthContext';
import { alert } from '../../src/lib/alert';
import { AppUser, changeUser, createUser, deleteUser, heightLabel, LIMIT_HEIGHTS, LIMIT_MBPS, LIMIT_STREAMS, Limits, limitsText, listUsers, mbpsLabel, streamsLabel } from '../../src/lib/users';
import { colors } from '../../src/theme/colors';

const why = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
type Allowed = { shared: boolean; limits: Limits };

/** What an account may use. */
function Allow({ value, onChange }: { value: Allowed; onChange: (v: Partial<Allowed>) => void }) {
  const [sheet, setSheet] = useState<'maxHeight' | 'maxMbps' | 'maxStreams' | null>(null);
  const l = value.limits;
  const menu = { maxHeight: { title: 'Highest quality', list: LIMIT_HEIGHTS }, maxMbps: { title: 'Bandwidth for each device', list: LIMIT_MBPS }, maxStreams: { title: 'Playing at once', list: LIMIT_STREAMS } };
  return (
    <>
      <GroupLabel>SERVICES</GroupLabel>
      <CardBlock>
        <ListRow label="Use my services" detail="Your InfiniDysk, indexers and TMDB, without seeing their keys" toggle={value.shared} onPress={() => onChange({ shared: !value.shared })} />
      </CardBlock>
      {value.shared ? null : <Hint>They’ll need to add their own InfiniDysk and indexers before anything plays.</Hint>}
      <GroupLabel>LIMITS</GroupLabel>
      <CardBlock>
        <ListRow label="Highest quality" value={heightLabel(l)} onPress={() => setSheet('maxHeight')} />
        <ListRow label="Bandwidth for each device" value={mbpsLabel(l)} onPress={() => setSheet('maxMbps')} />
        <ListRow label="Playing at once" value={streamsLabel(l)} onPress={() => setSheet('maxStreams')} />
      </CardBlock>
      <Hint>These cover every profile on the account. The server applies them, so they can’t be changed from their side. With a limit set, their video goes through this server. When nothing fits, the server converts it down for them.</Hint>
      {sheet ? (
        <ActionSheet
          visible
          title={menu[sheet].title}
          options={menu[sheet].list.map((o) => ({ label: o.label, selected: l[sheet] === o.value, onPress: () => onChange({ limits: { ...l, [sheet]: o.value } }) }))}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </>
  );
}

function AddUser({ onDone }: { onDone: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [allowed, setAllowed] = useState<Allowed>({ shared: true, limits: {} });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setBusy(true);
    try {
      await createUser({ username: username.trim(), password, ...allowed });
      onDone();
    } catch (e) {
      setError(why(e));
      setBusy(false);
    }
  };
  return (
    <>
      <Field label="Username" value={username} onChangeText={setUsername} />
      <Field label="Password (at least 8 characters)" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
      <Allow value={allowed} onChange={(v) => setAllowed({ ...allowed, ...v })} />
      {error ? <Hint color={colors.danger}>{error}</Hint> : null}
      <ActionButton label="Add account" primary busy={busy} disabled={!username.trim() || password.length < 8} onPress={() => void add()} />
      <ActionButton label="Cancel" onPress={onDone} />
      <Hint>They sign in with this on any device, then make their own profiles.</Hint>
    </>
  );
}

function EditUser({ user, onChanged, onDone }: { user: AppUser; onChanged: (u: AppUser) => void; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const change = async (body: Parameters<typeof changeUser>[1]) => {
    try {
      onChanged(await changeUser(user.id, body));
      setNote(body.password ? { text: 'Password changed. They’ve been signed out everywhere.' } : null);
      if (body.password) setPassword('');
    } catch (e) {
      setNote({ text: why(e), bad: true });
    }
  };
  const remove = () =>
    alert(`Delete ${user.username}?`, 'Their sign-in, profiles, lists and history are removed from the server. This can’t be undone.', [
      { text: 'Delete account', style: 'destructive', onPress: () => void deleteUser(user.id).then(onDone, (e) => setNote({ text: why(e), bad: true })) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  return (
    <>
      <Allow value={user} onChange={(v) => void change(v)} />
      <GroupLabel>PASSWORD</GroupLabel>
      <Field label="New password (at least 8 characters)" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
      <ActionButton label="Change password" icon="key-outline" disabled={password.length < 8} onPress={() => void change({ password })} />
      {note ? <Hint color={note.bad ? colors.danger : colors.success}>{note.text}</Hint> : null}
      <ActionButton label="Delete account" icon="trash-outline" danger onPress={remove} />
      <ActionButton label="Back to accounts" onPress={onDone} />
    </>
  );
}

export default function UsersScreen() {
  const { role } = useAuth();
  const [users, setUsers] = useState<AppUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    listUsers().then((l) => (setUsers(l), setError(null)), (e) => setError(why(e)));
  }, []);
  useEffect(() => {
    if (role === 'admin') load();
  }, [load, role]);
  const done = () => {
    setOpen(null);
    load();
  };

  if (role !== 'admin') {
    return (
      <SettingsPage title="Accounts">
        <Hint>Only the admin can manage accounts.</Hint>
      </SettingsPage>
    );
  }
  const user = users?.find((u) => u.id === open);
  if (open === 'new') return <SettingsPage key="new" title="Add account"><AddUser onDone={done} /></SettingsPage>;
  if (user) return <SettingsPage key={user.id} title={user.username}><EditUser user={user} onChanged={(u) => setUsers(users!.map((x) => (x.id === u.id ? u : x)))} onDone={done} /></SettingsPage>;
  return (
    <SettingsPage key="list" title="Accounts">
      <Hint>Each account has its own sign-in, profiles, lists and history. For people at home who can share your sign-in, add a profile instead.</Hint>
      {users ? (
        <CardBlock>
          {users.map((u) =>
            u.role === 'admin' ? (
              <ListRow key={u.id} label={u.username} detail="Admin" icon="shield-checkmark-outline" tint={colors.brand} chevron={false} onPress={() => undefined} />
            ) : (
              <ListRow key={u.id} label={u.username} detail={[u.shared ? 'Uses your services' : 'Has their own services', limitsText(u.limits) || 'No limits'].join(' · ')} icon="person-outline" onPress={() => setOpen(u.id)} />
            )
          )}
        </CardBlock>
      ) : error ? null : (
        <ActivityIndicator color={colors.brand} />
      )}
      {error ? <Hint color={colors.danger}>{error}</Hint> : null}
      <ActionButton label="Add account" icon="person-add-outline" onPress={() => setOpen('new')} />
    </SettingsPage>
  );
}
