// Signing in on a TV: scan the code with a phone and approve it there (server/src/deviceLink.ts), or type a
// username and password with the remote.
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { apiFetch } from '../lib/backendApi';
import { deviceUnit } from '../lib/unit';
import { colors } from '../theme/colors';
import { Qr } from './Qr';
import { TV_NAME } from './tv';

interface Link {
  code: string;
  secret: string;
  expiresIn: number;
}

export function TvLogin({ onComplete, children }: { onComplete: () => void; children: React.ReactNode }) {
  const [link, setLink] = useState<Link | null>(null);
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    let gone = false;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      while (!gone) {
        try {
          const l = await apiFetch<Link>('/api/auth/device/start', { method: 'POST', body: { name: TV_NAME } });
          if (gone) return;
          setLink(l);
          setProblem(false);
          const until = Date.now() + (l.expiresIn - 15) * 1000;
          while (!gone && Date.now() < until) {
            await wait(2000);
            if (gone) return;
            try {
              const r = await apiFetch<{ state: string }>('/api/auth/device/collect', { method: 'POST', body: { secret: l.secret, device: deviceUnit(), cookie: true } });
              if (r.state === 'ready') return onComplete();
            } catch (e) {
              if ((e as { status?: number }).status === 410) break; // run out: another
            }
          }
        } catch {
          setLink(null);
          setProblem(true);
          await wait(6000);
        }
      }
    })();
    return () => {
      gone = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={styles.screen}>
      <Text style={styles.name}>
        Walker<Text style={{ color: colors.brand }}>Flix</Text>
      </Text>
      <View style={styles.sides}>
        <View style={styles.side}>
          <Text style={styles.title}>Sign in with your phone</Text>
          {link ? <Qr text={`${window.location.origin}/link?code=${link.code}`} size={230} /> : <View style={styles.blank}>{problem ? <Text style={styles.text}>Can’t reach the server. Trying again.</Text> : <ActivityIndicator color={colors.brand} />}</View>}
          {link ? <Text style={styles.code}>{link.code}</Text> : null}
          <Text style={styles.text}>Scan this with your phone’s camera, sign in there and tap Sign in TV.</Text>
        </View>
        <View style={styles.line} />
        <View style={styles.side}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center', gap: 34 },
  name: { color: '#fff', fontSize: 36, fontWeight: '800' },
  sides: { flexDirection: 'row', alignItems: 'center', gap: 56 },
  side: { width: 360, alignItems: 'center', gap: 16 },
  line: { width: 1, height: 340, backgroundColor: colors.border },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: '700' },
  blank: { width: 230, height: 230, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', padding: 20 },
  code: { color: colors.textPrimary, fontSize: 28, fontWeight: '700', letterSpacing: 3 },
  text: { color: colors.textSecondary, fontSize: 15, lineHeight: 21, textAlign: 'center' },
});
