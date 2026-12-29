// Settings > Kept on Server: everything saved to the server's drive, and how much room is left. Shows open
// into seasons, and seasons into episodes. The apps' is KeptPage in native/.../ui/Keep.kt.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { tmdbImageUrl } from '../../src/api/tmdb';
import { KeepMenu } from '../../src/components/KeepMenu';
import { SavedBar } from '../../src/components/ServerNote';
import { GroupLabel, Hint, SettingsPage } from '../../src/components/SettingsKit';
import { apiFetch } from '../../src/lib/backendApi';
import { formatBytes } from '../../src/lib/format';
import { itemText, KeepAll, keepText, KeptItem, keptSeasonName, KeptTitle } from '../../src/lib/keep';
import { colors } from '../../src/theme/colors';

type Part = { key: string; season?: number; episode?: number };
const tintOf = (i: KeptItem) => (i.state === 'ready' && !i.now ? colors.success : i.state === 'soon' ? colors.textMuted : i.stopped ? colors.danger : colors.accent);
const iconOf = (i: KeptItem) => (i.now ? 'arrow-down-circle-outline' : i.state === 'ready' ? 'checkmark-circle' : i.state === 'soon' ? 'calendar-outline' : i.stopped ? 'alert-circle-outline' : 'time-outline');
const poster = (t: KeptTitle) => (t.poster?.startsWith('/') ? tmdbImageUrl(t.poster, 'w185') : t.poster);
const pressed = (st: { pressed: boolean }) => ((st as { hovered?: boolean }).hovered || st.pressed) && { backgroundColor: colors.surfaceAlt };

export default function KeptScreen() {
  const [all, setAll] = useState<KeepAll | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<'all' | 'movie' | 'tv'>('all');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // Stays mounted once closed: what it leads to (quality, stop keeping) is its own.
  const [menu, setMenu] = useState<(Part & { open: boolean }) | null>(null);
  const load = useCallback(() => {
    apiFetch<KeepAll>('/api/keep').then((a) => (setAll(a), setError(null)), (e) => setError(e instanceof Error ? e.message : 'Something went wrong.'));
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const titles = all?.titles ?? [];
  const both = titles.some((t) => t.type === 'movie') && titles.some((t) => t.type === 'tv');
  const shown = titles.filter((t) => !both || kind === 'all' || t.type === kind);
  const total = titles.reduce((n, t) => n + t.size, 0);
  const picked = menu ? titles.find((t) => t.key === menu.key) : undefined;
  const more = (part: Part, label: string) => (
    <Pressable style={styles.more} hitSlop={6} onPress={() => setMenu({ ...part, open: true })} accessibilityRole="button" accessibilityLabel={`Options for ${label}`}>
      <Ionicons name="ellipsis-vertical" size={19} color={colors.textSecondary} />
    </Pressable>
  );
  const page = (t: KeptTitle) => router.push(`/discover/${t.type}/${t.tmdbId}`);

  const show = (t: KeptTitle) => {
    const numbers = [...new Set(t.items.map((i) => i.season ?? 0))].sort((a, b) => (a || 9999) - (b || 9999));
    return (
      <View style={styles.inside}>
        {numbers.map((s) => {
          const eps = t.items.filter((i) => (i.season ?? 0) === s);
          const out = eps.filter((i) => i.state !== 'soon');
          const here = out.filter((i) => i.state === 'ready');
          const size = here.reduce((n, i) => n + (i.size ?? 0), 0);
          const done = out.length > 0 && here.length === out.length;
          const k = `${t.key}:${s}`;
          return (
            <View key={s} style={styles.line}>
              <Pressable style={(st) => [styles.season, pressed(st)]} onPress={() => toggle(k)} accessibilityRole="button" accessibilityState={{ expanded: !!open[k] }}>
                <Ionicons name={done ? 'checkmark-circle' : 'albums-outline'} size={19} color={done ? colors.success : colors.accent} />
                <View style={styles.words}>
                  <Text style={styles.seasonName}>{keptSeasonName(s)}</Text>
                  <Text style={styles.detail}>{[out.length ? `${here.length} of ${out.length} saved` : '', size ? formatBytes(size) : '', eps.length > out.length ? `${eps.length - out.length} still to come` : ''].filter(Boolean).join(' · ')}</Text>
                </View>
                {more({ key: t.key, season: s }, `${t.title} ${keptSeasonName(s)}`)}
                <Ionicons name={open[k] ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
              </Pressable>
              {open[k]
                ? eps.map((i) => (
                    <Pressable key={i.key} style={(st) => [styles.episode, pressed(st)]} onPress={() => router.push(`/discover/episode/${t.tmdbId}?s=${i.season}&e=${i.episode}`)} accessibilityRole="button">
                      <Ionicons name={iconOf(i)} size={17} color={tintOf(i)} />
                      <View style={styles.words}>
                        <Text style={styles.episodeName} numberOfLines={1}>{`${i.episode}. ${i.name ?? `Episode ${i.episode}`}`}</Text>
                        <Text style={styles.detail}>{itemText(i)}</Text>
                        {i.now?.step === 'copying' ? <SavedBar percent={i.now.percent} tint={colors.accent} style={{ marginTop: 5 }} /> : null}
                      </View>
                      {more({ key: t.key, season: i.season, episode: i.episode }, `${t.title} S${i.season} E${i.episode}`)}
                    </Pressable>
                  ))
                : null}
            </View>
          );
        })}
        <Pressable style={(st) => [styles.season, styles.line, pressed(st)]} onPress={() => page(t)} accessibilityRole="button">
          <Ionicons name="tv-outline" size={18} color={colors.brand} />
          <Text style={[styles.seasonName, { flex: 1, color: colors.brand }]}>Go to the show’s page</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
        </Pressable>
      </View>
    );
  };

  return (
    <SettingsPage title="Kept on Server">
      <Hint>To add something, open its page and choose Keep on server.</Hint>
      {error ? <Hint color={colors.danger}>{error}</Hint> : null}
      {!all ? (error ? null : <ActivityIndicator color={colors.brand} />) : null}
      {all && !(all.ready.movie && all.ready.tv) ? (
        <Hint color={colors.accent}>{`The server can’t write to your ${!all.ready.movie && !all.ready.tv ? 'media folders' : all.ready.tv ? 'movies folder' : 'TV folder'} yet. The README says how to add it, under Keeping things on the server.`}</Hint>
      ) : null}
      {all?.size ? (
        <View style={styles.drive}>
          <View style={styles.driveTop}>
            <Text style={styles.free}>{`${formatBytes(all.free)} free of ${formatBytes(all.size)}`}</Text>
            {total ? <Text style={[styles.detail, { color: colors.success, fontWeight: '700' }]}>{`${formatBytes(total)} kept here`}</Text> : null}
          </View>
          <View style={styles.driveBar}>
            <View style={{ width: `${Math.min(100, (total / all.size) * 100)}%`, minWidth: total ? 3 : 0, backgroundColor: colors.success }} />
            <View style={{ width: `${Math.max(0, ((all.size - all.free - total) / all.size) * 100)}%`, backgroundColor: colors.textMuted }} />
          </View>
          <Text style={styles.detail}>{`Saving stops when ${formatBytes(all.reserve)} is left.`}</Text>
        </View>
      ) : null}
      {both ? (
        <View style={styles.kinds}>
          {([['all', 'All'], ['movie', 'Movies'], ['tv', 'TV Shows']] as const).map(([k, l]) => (
            <Pressable key={k} style={[styles.kind, kind === k && { backgroundColor: colors.brand }]} onPress={() => setKind(k)} accessibilityRole="button" accessibilityState={{ selected: kind === k }}>
              <Text style={[styles.kindText, kind === k && { color: '#fff' }]}>{l}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {shown.length ? <GroupLabel>{shown.length === 1 ? '1 TITLE' : `${shown.length} TITLES`}</GroupLabel> : all && !titles.length ? <Hint>Nothing kept yet.</Hint> : null}
      {shown.map((t) => {
        const tv = t.type === 'tv';
        const out = t.ready + t.waiting;
        const going = t.items.find((i) => i.now?.step === 'copying')?.now;
        const uri = poster(t);
        return (
          <View key={t.key} style={styles.card}>
            <Pressable style={(st) => [styles.title, pressed(st)]} onPress={() => (tv ? toggle(t.key) : page(t))} accessibilityRole="button" accessibilityState={tv ? { expanded: !!open[t.key] } : undefined}>
              <Pressable onPress={() => page(t)} accessibilityLabel={`${t.title}, open its page`}>
                {uri ? <Image source={{ uri }} style={styles.poster} contentFit="cover" cachePolicy="memory-disk" /> : <View style={[styles.poster, styles.blank]}><Ionicons name={tv ? 'tv-outline' : 'film-outline'} size={24} color={colors.textMuted} /></View>}
              </Pressable>
              <View style={styles.words}>
                <Text style={styles.name} numberOfLines={2}>{t.title}</Text>
                <Text style={styles.detail}>{[tv ? 'TV show' : 'Movie', t.year, t.quality === 2160 ? '4K' : `${t.quality}p`].filter(Boolean).join(' · ')}</Text>
                <Text style={[styles.status, { color: out && !t.waiting ? colors.success : colors.accent }]}>{keepText(t)}</Text>
                {tv && out && t.waiting ? <SavedBar percent={(t.ready / out) * 100} tint={colors.success} style={{ marginTop: 7 }} /> : !tv && going ? <SavedBar percent={going.percent} tint={colors.accent} style={{ marginTop: 7 }} /> : null}
              </View>
              {more({ key: t.key }, t.title)}
              <Ionicons name={!tv ? 'chevron-forward' : open[t.key] ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />
            </Pressable>
            {tv && open[t.key] ? show(t) : null}
          </View>
        );
      })}
      {picked && menu ? (
        <KeepMenu open={menu.open} onClose={() => setMenu({ ...menu, open: false })} info={{ canChange: true, driveReady: all!.ready[picked.type], title: picked }} titleKey={picked.key} title={picked.title} year={picked.year} poster={picked.poster} season={menu.season ?? null} episode={menu.episode} onChange={load} />
      ) : null}
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  drive: { backgroundColor: colors.surface, borderRadius: 14, padding: 16, gap: 8 },
  driveTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 4 },
  free: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  driveBar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  kinds: { flexDirection: 'row', gap: 8, marginTop: 4 },
  kind: { backgroundColor: colors.surface, borderRadius: 18, paddingHorizontal: 15, paddingVertical: 8 },
  kindText: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  card: { backgroundColor: colors.surface, borderRadius: 14, overflow: 'hidden' },
  title: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  poster: { width: 64, height: 96, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  blank: { alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, minWidth: 0 },
  name: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', lineHeight: 21 },
  detail: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, marginTop: 1 },
  status: { fontSize: 13, lineHeight: 18, fontWeight: '600', marginTop: 4 },
  more: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
  inside: { backgroundColor: colors.background, marginHorizontal: 10, marginBottom: 10, borderRadius: 10, overflow: 'hidden' },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  season: { flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 50, paddingHorizontal: 12, paddingVertical: 6 },
  seasonName: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  episode: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingLeft: 24, paddingRight: 39, paddingVertical: 6 },
  episodeName: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
});
