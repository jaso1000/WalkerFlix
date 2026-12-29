// Choose release on the TV: every result from the indexers, ranked for this TV, with what each one
// is (4K, Remux, Dolby Vision, Atmos, size, bitrate) and any reason it won't play well here. OK
// streams exactly that release. Same data as the phone's app/releases.tsx.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { NzbRelease } from '../../src/api/newznab';
import { useServers } from '../../src/context/ServersContext';
import { formatBytes } from '../../src/lib/format';
import { findReleases, setPlayRequest, takePlayRequest } from '../../src/lib/playSession';
import { releaseTags } from '../../src/lib/releaseParse';
import { ScoredRelease } from '../../src/lib/releaseScore';
import { colors } from '../../src/theme/colors';
import { FocusCard } from '../components/FocusCard';
import { Loading, Message, ScreenHeader, SIDE, TV_LIST } from '../components/ui';

function age(pubDate?: number): string {
  if (!pubDate) return '';
  const days = Math.floor((Date.now() - pubDate) / 86_400_000);
  return days < 1 ? 'today' : days < 365 ? `${days}d` : `${(days / 365).toFixed(1)}y`;
}

export default function TvReleases() {
  const { servers } = useServers();
  const [request] = useState(() => takePlayRequest());
  const [ranked, setRanked] = useState<ScoredRelease<NzbRelease>[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!request) return;
    findReleases(servers, request)
      .then((r) => {
        setRanked(r.ranked);
        setErrors(r.errors);
      })
      .catch((e) => setFailed(e instanceof Error ? e.message : 'Search failed'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const play = (release: NzbRelease) => {
    if (!request) return;
    setPlayRequest({ ...request, release });
    router.replace('/player' as never);
  };

  const bestIndex = ranked?.findIndex((r) => !r.problems.length) ?? -1;
  const heading = request ? `${request.title}${request.type === 'tv' ? `  ·  S${request.season} E${request.episode}` : ''}` : 'Choose release';

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScreenHeader title={heading} tint={colors.brand} />
      {!request ? (
        <Message text="Nothing selected." />
      ) : failed ? (
        <Message text={failed} error />
      ) : !ranked ? (
        <Loading tint={colors.brand} />
      ) : (
        <FlatList
          {...TV_LIST}
          data={ranked}
          keyExtractor={(r) => r.release.guid}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            errors.length ? (
              <Text style={styles.warn}>
                {errors.length} indexer{errors.length > 1 ? 's' : ''} didn’t answer: {errors.join('; ')}
              </Text>
            ) : null
          }
          ListEmptyComponent={<Message text="No releases found." />}
          renderItem={({ item, index }) => {
            const r = item.release;
            const best = index === bestIndex;
            return (
              <FocusCard radius={12} scale={1.015} style={[styles.row, item.problems.length > 0 && styles.rowBad]} preferredFocus={index === Math.max(0, bestIndex)} onPress={() => play(r)}>
                <View style={styles.tagRow}>
                  {best ? (
                    <View style={[styles.tag, styles.bestTag]}>
                      <Text style={styles.bestText}>Best for this TV</Text>
                    </View>
                  ) : null}
                  {releaseTags(item.parsed).map((t) => (
                    <View key={t} style={styles.tag}>
                      <Text style={styles.tagText}>{t}</Text>
                    </View>
                  ))}
                </View>
                <Text style={styles.title} numberOfLines={1}>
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
              </FocusCard>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: SIDE, paddingTop: 10, paddingBottom: 40, gap: 10 },
  row: { padding: 16, gap: 6 },
  rowBad: { opacity: 0.55 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { backgroundColor: colors.surfaceAlt, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  tagText: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  bestTag: { backgroundColor: colors.brand },
  bestText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: '600' },
  meta: { color: colors.textMuted, fontSize: 14 },
  warn: { color: colors.accent, fontSize: 14 },
  problem: { color: colors.danger },
});
