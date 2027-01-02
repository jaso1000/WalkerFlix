// A movie's, show's or episode's page on a TV, to the Android TV app's layout (TvDetail in native/.../ui/DetailScreen.kt).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { titleLogo, TmdbCastMember, TmdbCrewCredit, tmdbImageUrl, TmdbWatchProvider } from '../api/tmdb';
import type { ServiceConfig } from '../api/types';
import { Sheet } from '../components/Sheet';
import { colors } from '../theme/colors';
import { tvButtons, tvKeep, tvRow } from './tv';
import { HeroArt, SIDE, TitleLogo, TvPoster, TvRow, TvWide } from './TvParts';

export function TvPage({ art, top, children, below }: { art?: string | null; top: number; children: ReactNode; below?: ReactNode }) {
  return (
    <View style={styles.page}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 36 }} showsVerticalScrollIndicator={false}>
        <HeroArt path={art} />
        <View style={{ paddingHorizontal: SIDE, paddingTop: top }}>{children}</View>
        {below}
      </ScrollView>
    </View>
  );
}

export function useLogo(config: ServiceConfig, type: 'movie' | 'tv', id: number) {
  const [logo, setLogo] = useState<{ uri: string; aspect: number } | null | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    titleLogo(config, type, id).then(
      (l) => !gone && setLogo(l),
      () => !gone && setLogo(null)
    );
    return () => {
      gone = true;
    };
  }, [config, type, id]);
  return logo;
}

/** The name, as its logo, and what's under it. `scores` is TitleScores. */
export function TvHead({ config, type, id, title, genres, scores, small }: { config: ServiceConfig; type: 'movie' | 'tv'; id: number; title: string; genres?: string; scores: ReactNode; small?: boolean }) {
  const logo = useLogo(config, type, id);
  return (
    <>
      <TitleLogo logo={logo} title={title} height={small ? 72 : 90} />
      <View style={{ marginTop: 8 }} {...tvKeep}>{scores}</View>
      {genres ? <Text style={styles.genres}>{genres}</Text> : null}
    </>
  );
}

/** The story, cut to a few lines; OK shows the rest. */
export function TvStory({ text, lines, title, small }: { text?: string; lines: number; title: string; small?: boolean }) {
  const [open, setOpen] = useState(false);
  const words = text?.trim() || 'No description yet.';
  const line = small ? 18 : 19;
  // About as much as fits: there's no asking before it's drawn.
  const cut = words.length > lines * 78;
  return (
    <>
      <TouchableOpacity style={{ maxWidth: 514, minHeight: small ? lines * line : undefined, marginTop: 10, borderRadius: 6 }} disabled={!cut} onPress={() => setOpen(true)} accessibilityLabel={cut ? 'Read all of it' : undefined}>
        <Text style={[styles.story, { fontSize: small ? 13 : 14, lineHeight: line }]} numberOfLines={lines}>
          {words}
        </Text>
      </TouchableOpacity>
      <Sheet visible={open} title={title} onClose={() => setOpen(false)} cancel="Close">
        <Text style={styles.all}>{words}</Text>
      </Sheet>
    </>
  );
}

export const TvActions = ({ children }: { children: ReactNode }) => (
  <View style={styles.actions} {...tvButtons}>
    {children}
  </View>
);

/** `beside`: after a show's buttons, as its page has no room for another line. */
export function TvServices({ providers, beside }: { providers: TmdbWatchProvider[]; beside?: boolean }) {
  if (!providers.length) return null;
  return (
    <View style={[styles.services, beside && { marginTop: 0, marginLeft: 8 }]}>
      <Text style={styles.genres}>{beside ? 'Also on' : 'Also streaming on'}</Text>
      {providers.slice(0, beside ? 4 : 6).map((p) => (
        <Image key={p.provider_id} source={{ uri: tmdbImageUrl(p.logo_path ?? undefined, 'w185') }} style={styles.service} accessibilityLabel={p.provider_name} />
      ))}
    </View>
  );
}

export function TvSeasons<S extends { season_number: number }>({ seasons, on, name, done, saved, onPick, onHold }: { seasons: S[]; on: number | null; name: (s: S) => string; done: (s: S) => boolean; saved: (s: S) => boolean; onPick: (n: number) => void; onHold: (n: number) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.seasons}>
      {seasons.map((s) => (
        <View key={s.season_number} style={{ display: 'contents' }} {...({ onContextMenu: (e: Event) => (e.preventDefault(), onHold(s.season_number)) } as object)}>
          <TouchableOpacity style={[styles.season, on === s.season_number && { backgroundColor: colors.brand }]} onPress={() => onPick(s.season_number)} accessibilityState={{ selected: on === s.season_number }}>
            <Text style={[styles.seasonText, on === s.season_number && { color: '#fff' }]}>{name(s)}</Text>
            {done(s) ? <Ionicons name="checkmark-circle" size={14} color={on === s.season_number ? '#fff' : colors.success} /> : null}
            {saved(s) ? <Ionicons name="server" size={12} color={on === s.season_number ? '#fff' : colors.success} /> : null}
          </TouchableOpacity>
        </View>
      ))}
    </ScrollView>
  );
}

export interface TvEpisodeCard { key: string; title: string; sub: string; still?: string; aired: boolean; watched: boolean; saved: boolean; progress?: number; onPress: () => void; onHold: () => void; onFocus: () => void }
/** The season's episodes, starting with the one you're up to. */
export function TvEpisodes({ episodes, at }: { episodes: TvEpisodeCard[] | null; at: number }) {
  const row = useRef<ScrollView>(null);
  const first = episodes?.[0]?.key;
  useEffect(() => {
    if (first && at > 0) row.current?.scrollTo({ x: at * 218, animated: false });
  }, [first]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!episodes) return <ActivityIndicator color={colors.brand} style={{ height: 170 }} />;
  return (
    <TvRow scroller={row}>
      {episodes.map((e) => (
        <TvWide key={e.key} uri={e.still} title={e.title} sub={e.sub} subIcon={e.saved ? <Ionicons name="server" size={12} color={colors.success}>{' '}</Ionicons> : undefined} watched={e.watched} faded={!e.aired} progress={e.progress} onPress={e.onPress} onHold={e.onHold} onFocus={e.onFocus} />
      ))}
    </TvRow>
  );
}

/** The cast, then who directed and wrote it. Someone who did more than one is there once, with each. */
export function TvPeople({ title = 'Cast & Crew', cast, directors, writers }: { title?: string; cast: TmdbCastMember[]; directors: TmdbCrewCredit[]; writers: TmdbCrewCredit[] }) {
  const all = [...cast.slice(0, 20).map((p) => ({ ...p, role: p.character })), ...directors.slice(0, 5).map((p) => ({ ...p, role: 'Director' })), ...writers.slice(0, 5).map((p) => ({ ...p, role: 'Writer' }))];
  const people = [...new Set(all.map((p) => p.id))].map((id) => {
    const same = all.filter((p) => p.id === id);
    return { ...same[0], role: [...new Set(same.map((p) => p.role).filter(Boolean))].join(' · ') };
  });
  if (!people.length) return null;
  return (
    <TvRow title={title}>
      {people.map((p) => (
        <TvPoster key={p.id} title={p.name} poster={tmdbImageUrl(p.profile_path, 'w342')} lines={1} sub={p.role} onPress={() => router.push(`/discover/person/${p.id}`)} />
      ))}
    </TvRow>
  );
}

export type TvFact = [icon: keyof typeof Ionicons.glyphMap, label: string, value: string | null | undefined];
/** What isn't already at the top of the page, in panels side by side. One with nothing known isn't there. */
export function TvDetails({ panels, tags, credit }: { panels: { title: string; facts: TvFact[] }[]; tags: string[]; /** Whose the scores are. */ credit?: string | null }) {
  const known = panels.map((p) => ({ ...p, facts: p.facts.filter((f) => f[2]) })).filter((p) => p.facts.length);
  if (!known.length && !tags.length) return null;
  return (
    // Somewhere for the remote to stop, so it isn't skipped past.
    <View {...tvRow} {...({ tabIndex: 0 } as object)} accessibilityLabel="Details" style={styles.detailsBox}>
      <Text style={styles.detailsTitle}>Details</Text>
      <View style={styles.panels}>
        {known.map((p) => (
          <View key={p.title} style={styles.panel}>
            <Text style={styles.panelTitle}>{p.title}</Text>
            {p.facts.map(([icon, label, value]) => (
              <View key={label} style={styles.fact}>
                <Ionicons name={icon} size={16} color={colors.brand} />
                <Text style={styles.label}>{label}</Text>
                <Text style={styles.value} numberOfLines={1}>
                  {value}
                </Text>
              </View>
            ))}
          </View>
        ))}
        {tags.length ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Themes</Text>
            <View style={styles.tags}>
              {tags.slice(0, 8).map((t) => (
                <Text key={t} style={styles.tag} numberOfLines={1}>
                  {t}
                </Text>
              ))}
            </View>
          </View>
        ) : null}
      </View>
      {credit ? <Text style={styles.credit}>{credit}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  genres: { color: colors.textSecondary, fontSize: 13, lineHeight: 17, marginTop: 4 },
  story: { color: colors.textSecondary },
  all: { color: colors.textPrimary, fontSize: 15, lineHeight: 23, padding: 14, paddingTop: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  services: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  service: { width: 34, height: 34, borderRadius: 9, backgroundColor: colors.surfaceAlt },
  seasons: { gap: 8, paddingHorizontal: SIDE, paddingTop: 14, paddingBottom: 4 },
  season: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  seasonText: { color: colors.textSecondary, fontSize: 13, lineHeight: 17, fontWeight: '700' },
  detailsBox: { marginHorizontal: SIDE - 10, marginBottom: 14, padding: 10, borderRadius: 18 },
  detailsTitle: { color: colors.textPrimary, fontSize: 20, lineHeight: 26, fontWeight: '700' },
  panels: { flexDirection: 'row', gap: 14, paddingTop: 10 },
  panel: { flex: 1, maxWidth: 400, minWidth: 0, padding: 14, gap: 11, borderRadius: 14, backgroundColor: colors.surface },
  panelTitle: { color: colors.textPrimary, fontSize: 14, lineHeight: 18, fontWeight: '700' },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { color: colors.textSecondary, fontSize: 13, lineHeight: 17 },
  value: { flex: 1, color: colors.textPrimary, fontSize: 13, lineHeight: 17, fontWeight: '600', textAlign: 'right' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  tag: { color: colors.textSecondary, fontSize: 12, lineHeight: 16, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 6, backgroundColor: colors.surfaceAlt, maxWidth: '100%' },
  credit: { color: colors.textMuted, fontSize: 12, lineHeight: 16, paddingTop: 10 },
});
