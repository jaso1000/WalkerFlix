// Choose release: every result from the indexers, ranked for this device, with
// what each one is (4K, Remux, Dolby Vision, Atmos, size, bitrate) and any
// reason it won't play well here. Tapping one streams exactly that release.
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NzbRelease } from '../src/api/newznab';
import { useServers } from '../src/context/ServersContext';
import { alert } from '../src/lib/alert';
import { formatBytes } from '../src/lib/format';
import { enterFullscreen } from '../src/lib/fullscreen';
import { chooseKeep, keepReleases } from '../src/lib/keep';
import { findReleases, setPlayRequest, takePlayRequest } from '../src/lib/playSession';
import { Failed, loadFailed, ScoredRelease } from '../src/lib/stream';
import { releaseTags } from '../src/lib/releaseParse';
import { tvFirst } from '../src/tv/tv';
import { colors } from '../src/theme/colors';

function age(pubDate?: number): string {
  if (!pubDate) return '';
  const days = Math.floor((Date.now() - pubDate) / 86_400_000);
  return days < 1 ? 'today' : days < 365 ? `${days}d` : `${(days / 365).toFixed(1)}y`;
}

/** "Didn't work today: Missing pieces" */
const failedText = (f: Failed) => `Didn’t work ${age(f.at) === 'today' ? 'today' : `${age(f.at)} ago`}: ${f.reason}`;

function ReleaseRow({ item, best, failed, onPress }: { item: ScoredRelease; best: boolean; failed?: Failed; onPress: () => void }) {
  const r = item.release;
  const bad = item.problems.length > 0;
  return (
    <TouchableOpacity style={[styles.row, (bad || failed) && styles.rowBad]} onPress={onPress}>
      {failed ? <Text style={[styles.warn, styles.problem, { fontWeight: '700' }]}>✕ {failedText(failed)}</Text> : null}
      <View style={styles.tagRow}>
        {best ? (
          <View style={[styles.tag, styles.bestTag]}>
            <Text style={styles.bestText}>Best for this device</Text>
          </View>
        ) : null}
        {releaseTags(item.parsed).map((t) => (
          <View key={t} style={styles.tag}>
            <Text style={styles.tagText}>{t}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.title} numberOfLines={2}>
        {r.title}
      </Text>
      <Text style={styles.meta}>
        {[formatBytes(r.size), item.mbps ? `~${Math.round(item.mbps)} Mbps` : null, age(r.pubDate), r.indexerName, r.grabs ? `${r.grabs} grabs` : null]
          .filter(Boolean)
          .join('  ·  ')}
      </Text>
      {[...item.problems, ...item.notes].map((p) => (
        <Text key={p} style={[styles.warn, item.problems.includes(p) && styles.problem]}>
          {item.problems.includes(p) ? '✕ ' : '! '}
          {p}
        </Text>
      ))}
    </TouchableOpacity>
  );
}

export default function ReleasesScreen() {
  const { servers } = useServers();
  const [request] = useState(() => takePlayRequest());
  const [ranked, setRanked] = useState<ScoredRelease[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failedOf, setFailedOf] = useState<(r: NzbRelease) => Failed | undefined>(() => () => undefined);

  useEffect(() => {
    if (!request) return;
    if (request.keep) {
      const { key, season, episode } = request.keep;
      keepReleases(key, { season, episode })
        .then((r) => {
          const bad = new Map(r.ranked.map((x) => [x.release.guid, x.failed]));
          setFailedOf(() => (x: NzbRelease) => bad.get(x.guid));
          setRanked(r.ranked);
          setErrors(r.errors);
        })
        .catch((e) => setFailed(e instanceof Error ? e.message : 'Search failed'));
      return;
    }
    const episode = request.type === 'tv' && request.season !== undefined && request.episode !== undefined ? { season: request.season, episode: request.episode } : undefined;
    Promise.all([findReleases(servers, request), loadFailed(servers, episode)])
      .then(([r, f]) => {
        setFailedOf(() => f);
        setRanked(r.ranked);
        setErrors(r.errors);
      })
      .catch((e) => setFailed(e instanceof Error ? e.message : 'Search failed'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const play = (release: NzbRelease) => {
    if (!request) return;
    if (request.keep) {
      if (saving) return;
      setSaving(true);
      const { key, ...rest } = request.keep;
      chooseKeep(key, { ...rest, release }).then(
        () => router.back(),
        (e) => {
          setSaving(false);
          alert('Couldn’t save it', e instanceof Error ? e.message : 'Something went wrong.');
        }
      );
      return;
    }
    setPlayRequest({ ...request, release, chosen: true });
    enterFullscreen();
    router.replace('/player');
  };

  const keep = request?.keep;
  const bestIndex = keep ? -1 : ranked?.findIndex((r) => !r.problems.length && !failedOf(r.release)) ?? -1;
  const season = keep?.season === undefined ? '' : keep.season === 0 ? 'Specials' : `Season ${keep.season}`;
  const heading = keep ? `${keep.title}${keep.episode !== undefined ? `  ·  S${keep.season} E${keep.episode}` : season ? `  ·  ${season}` : ''}` : request ? `${request.title}${request.type === 'tv' ? `  ·  S${request.season} E${request.episode}` : ''}` : 'Choose release';

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.iconButton} onPress={() => router.back()} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.topBarTitle} numberOfLines={1}>
          {heading}
        </Text>
        <View style={{ width: 38 }} />
      </View>
      {!request ? (
        <Text style={styles.empty}>Nothing selected.</Text>
      ) : failed ? (
        <Text style={styles.empty}>{failed}</Text>
      ) : !ranked ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.brand} />
          <Text style={styles.meta}>Searching your indexers…</Text>
        </View>
      ) : (
        <FlatList
          {...tvFirst}
          data={ranked}
          keyExtractor={(r) => r.release.guid}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <>
              {keep ? <Text style={[styles.meta, { marginBottom: 6 }]}>{`Tap the one to save on the server.${season && keep.episode === undefined ? ' These have the whole season in one release.' : ''}`}</Text> : null}
              {errors.length ? (
                <Text style={styles.warn}>
                  {errors.length} indexer{errors.length > 1 ? 's' : ''} didn’t answer: {errors.join('; ')}
                </Text>
              ) : null}
            </>
          }
          ListEmptyComponent={<Text style={styles.empty}>{season && keep?.episode === undefined ? 'Nobody has the whole season in one release. Choose one episode at a time instead, from the episode’s own menu.' : 'No releases found.'}</Text>}
          renderItem={({ item, index }) => <ReleaseRow item={item} best={index === bestIndex} failed={failedOf(item.release)} onPress={() => play(item.release)} />}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingVertical: 8 },
  iconButton: { padding: 8, width: 38 },
  topBarTitle: { flex: 1, color: colors.textPrimary, fontWeight: '700', fontSize: 17, textAlign: 'center' },
  list: { padding: 16, gap: 10, paddingBottom: 48 },
  row: { backgroundColor: colors.surface, borderRadius: 12, padding: 14, gap: 6 },
  rowBad: { opacity: 0.6 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { backgroundColor: colors.surfaceAlt, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  tagText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  bestTag: { backgroundColor: colors.brand },
  bestText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  title: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  meta: { color: colors.textMuted, fontSize: 12 },
  warn: { color: colors.accent, fontSize: 12 },
  problem: { color: colors.danger },
  empty: { color: colors.textMuted, textAlign: 'center', marginTop: 40 },
  loading: { alignItems: 'center', gap: 10, marginTop: 40 },
});
