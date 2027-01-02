// Locking this device to one profile (a child's iPad): it opens as that profile every time, and getting out
// takes the account's password. The server holds the lock (server/src/deviceLock.ts), so nothing done in the
// browser undoes it. The Android apps' is native/.../ui/DeviceLock.kt.
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { alert, menu } from '../lib/alert';
import { apiFetch } from '../lib/backendApi';
import { Profile } from '../lib/profiles';
import { PromptModal } from './PromptModal';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
// Everything starts again as the other kind of sign-in.
const restart = () => window.location.replace('/');

export function askToLock(profiles: Profile[]) {
  const lock = (p: Profile) =>
    alert(
      `Lock to ${p.name}?`,
      `WalkerFlix on this device will always open as ${p.name}. Settings, the other profiles and Log Out are gone until someone enters your account’s password.${p.kids ? '' : ` ${p.name} isn’t a kids profile, so it can still find everything.`}`,
      [
        { text: 'Lock this device', onPress: () => void apiFetch('/api/auth/lock', { method: 'POST', body: { profileId: p.id } }).then(restart, (e) => alert('Couldn’t lock it', message(e))) },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  menu(
    'Lock this device to who?',
    profiles.map((p) => ({ text: p.name, detail: p.kids ? 'Kids profile' : undefined, icon: 'person-outline' as const, onPress: () => setTimeout(() => lock(p), 250) }))
  );
}

/** For the menus: `ask` wants the password, and `sheet` goes on the page. */
export function useUnlock() {
  const { lock } = useAuth();
  const [open, setOpen] = useState(false);
  const unlock = (password: string) => {
    if (!password) return;
    setOpen(false);
    apiFetch('/api/auth/unlock', { method: 'POST', body: { password } }).then(restart, (e) => alert('Still locked', message(e)));
  };
  return {
    lock,
    ask: () => setOpen(true),
    sheet: lock ? <PromptModal visible={open} title="Unlock this device" placeholder="Your account’s password" confirmLabel="Unlock" secureTextEntry onCancel={() => setOpen(false)} onConfirm={unlock} /> : null,
  };
}
