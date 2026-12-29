// Opening the profile switcher (from the sidebar, compact sidebar or the phone's More sheet) now goes
// to the full-screen "Who's watching?" picker (app/who.tsx), which handles PINs and kids profiles.
// Kept as a component so those callers don't change: it renders nothing and just navigates.
import { router } from 'expo-router';
import { useEffect } from 'react';

export function ProfileSwitcher({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!visible) return;
    onClose();
    router.push('/who');
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
