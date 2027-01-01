// Starts the remote, and shows links as a code to scan: a TV has nowhere good to open another site.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Sheet } from '../components/Sheet';
import { colors } from '../theme/colors';
import { Qr } from './Qr';
import { installRemote } from './remote';

export function TvHost() {
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    installRemote();
    window.open = ((url?: string | URL) => {
      if (url) setLink(String(new URL(String(url), window.location.href)));
      return null;
    }) as typeof window.open;
  }, []);
  return (
    <Sheet visible={!!link} onClose={() => setLink(null)} cancel="Close">
      {link ? (
        <View style={styles.row}>
          <Qr text={link} size={170} />
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={styles.title}>Open it on your phone</Text>
            <Text style={styles.text}>Scan this with your phone’s camera.</Text>
            <Text style={styles.text}>{new URL(link).host.replace(/^www\./, '')}</Text>
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 22, padding: 18 },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: '800' },
  text: { color: colors.textSecondary, fontSize: 15 },
});
