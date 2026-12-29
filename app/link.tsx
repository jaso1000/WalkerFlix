// Where a TV's sign-in QR code leads (/link?code=…). Signed out, the login screen comes first and this
// follows. Approving signs the TV in to this account (server/src/deviceLink.ts).
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { ActionButton, ButtonRow, Field, Hint, SettingsPage } from '../src/components/SettingsKit';
import { useAuth } from '../src/context/AuthContext';
import { apiFetch } from '../src/lib/backendApi';
import { colors } from '../src/theme/colors';

const GONE = 'That code has run out or isn’t right. Check the one on your TV; it changes every 10 minutes.';

export default function LinkScreen() {
  const { code: given } = useLocalSearchParams<{ code?: string }>();
  const { username } = useAuth();
  const [code, setCode] = useState(typeof given === 'string' ? given : '');
  const [device, setDevice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const look = async () => {
    setBusy(true);
    setError(null);
    try {
      setDevice((await apiFetch<{ name: string }>(`/api/auth/device/waiting?code=${encodeURIComponent(code)}`)).name);
    } catch {
      setError(GONE);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (code) void look();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const approve = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/auth/device/approve', { method: 'POST', body: { code } });
      setDone(true);
    } catch {
      setDevice(null);
      setError(GONE);
    } finally {
      setBusy(false);
    }
  };
  const home = () => router.replace('/library');

  return (
    <SettingsPage title="Sign in a TV">
      {done ? (
        <>
          <View style={styles.big}>
            <Ionicons name="checkmark-circle" size={56} color={colors.success} />
            <Text style={styles.title}>{`${device} is signed in`}</Text>
            <Hint>It should open on the TV in a moment. You can close this page.</Hint>
          </View>
          <ActionButton label="Go to WalkerFlix" onPress={home} />
        </>
      ) : device ? (
        <>
          <View style={styles.big}>
            <Ionicons name="tv-outline" size={56} color={colors.brand} />
            <Text style={styles.title}>{`Sign in to ${device}?`}</Text>
            <Text style={styles.code}>{code.toUpperCase()}</Text>
            <Hint>{`Check this code matches the one on your TV. It’ll be signed in as ${username ?? 'you'}, with all your profiles.`}</Hint>
          </View>
          <ButtonRow>
            <ActionButton label="Sign in TV" icon="checkmark" primary busy={busy} onPress={() => void approve()} />
            <ActionButton label="Cancel" onPress={home} />
          </ButtonRow>
        </>
      ) : busy ? (
        <ActivityIndicator color={colors.brand} />
      ) : (
        <>
          <Field label="Code on your TV" value={code} onChangeText={setCode} placeholder="ABCD-EFGH" autoCapitalize="characters" onSubmitEditing={() => void look()} />
          {error ? <Hint color={colors.danger}>{error}</Hint> : null}
          <ActionButton label="Continue" primary disabled={code.replace(/[^a-z0-9]/gi, '').length < 8} onPress={() => void look()} />
        </>
      )}
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  big: { alignItems: 'center', gap: 10, paddingVertical: 24 },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  code: { color: colors.textPrimary, fontSize: 26, fontWeight: '700', letterSpacing: 3 },
});
