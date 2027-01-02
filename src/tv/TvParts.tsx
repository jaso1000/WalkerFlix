// What the TV's pages are made of, to the same sizes as the Android TV app's (native/.../ui/Hero.kt, Cards.kt and
// Components.kt): change them together. A page is 1067 wide, as it is there (public/tv.js).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { titleLogo, tmdbApi, TmdbMovieDetail, TmdbTvDetail } from '../api/tmdb';
import type { ServiceConfig } from '../api/types';
import { HoldCard } from '../components/HoldCard';
import { useServers } from '../context/ServersContext';
import { contentRating } from '../lib/cinema';
import { getDefaultRegion } from '../lib/preferences';
import { colors } from '../theme/colors';
import { tvRow, tvSnap } from './tv';

/** From the edge of the page to what's on it. */
export const SIDE = 40;
export const CARD = 116;
export const CARD_GAP = 18;
export const HERO_HEIGHT = 194;

export const runtimeText = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`);
export const seasonsText = (n: number) => `${n} season${n === 1 ? '' : 's'}`;

// --- The top of a page ---
/** A title's picture, filling the top right and fading into the page. */
export function HeroArt({ path, uri }: { path?: string | null; uri?: string }) {
  const from = uri ?? (path ? `https://image.tmdb.org/t/p/w1280${path}` : undefined);
  if (!from) return null;
  return (
    <View style={styles.art} pointerEvents="none">
      <Image source={{ uri: from }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" cachePolicy="memory-disk" transition={250} />
      <LinearGradient colors={[colors.background, 'rgba(19,20,25,0)']} start={{ x: 0, y: 0 }} end={{ x: 0.45, y: 0 }} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={['rgba(19,20,25,0)', colors.background]} locations={[0.45, 1]} style={StyleSheet.absoluteFill} />
    </View>
  );
}

/** The title as its own logo, or its name until there is one. */
export function TitleLogo({ logo, title, height, width = 300 }: { logo: { uri: string; aspect: number } | null | undefined; title: string; height: number; width?: number }) {
  if (logo === undefined) return <View style={{ height }} />;
  if (logo) return <Image key={logo.uri} source={{ uri: logo.uri }} style={{ height, width }} contentFit="contain" contentPosition="bottom left" cachePolicy="memory-disk" accessibilityLabel={title} />;
  return (
    <View style={{ minHeight: height, justifyContent: 'flex-end' }}>
      <Text style={styles.name} numberOfLines={2}>
        {title}
      </Text>
    </View>
  );
}

export interface About {
  title: string;
  art?: string | null;
  logo: { uri: string; aspect: number } | null;
  facts: string;
  overview: string;
}
const known = new Map<string, Promise<About>>();
function aboutTitle(config: ServiceConfig, type: 'movie' | 'tv', id: number): Promise<About> {
  const key = `${type}:${id}`;
  let p = known.get(key);
  if (!p) {
    p = Promise.all([type === 'movie' ? tmdbApi.movieDetail(config, id) : tmdbApi.tvDetail(config, id), titleLogo(config, type, id), getDefaultRegion()]).then(([d, logo, region]) => {
      const film = type === 'movie' ? (d as TmdbMovieDetail) : null;
      const show = film ? null : (d as TmdbTvDetail);
      const seasons = show?.number_of_seasons;
      return {
        title: film?.title ?? show?.name ?? '',
        art: d.backdrop_path,
        logo,
        facts: [
          (film?.release_date ?? show?.first_air_date ?? '').slice(0, 4),
          contentRating(d, region),
          d.vote_average ? `★ ${d.vote_average.toFixed(1)}` : null,
          film?.runtime ? runtimeText(film.runtime) : seasons ? seasonsText(seasons) : null,
          d.genres?.slice(0, 2).map((g) => g.name).join(', '),
        ]
          .filter(Boolean)
          .join('  ·  '),
        overview: d.overview ?? '',
      };
    });
    p.catch(() => known.delete(key)); // try again next time
    known.set(key, p);
  }
  return p;
}

export interface HeroTarget {
  type: 'movie' | 'tv';
  id: number;
  title: string;
  /** What it's in the row for: "S2 E8 · 22m left". */
  extra?: string;
}
/** All about whatever has the focus, a moment after it gets it. Keeps the last one until the next is in. */
export function Hero({ target }: { target: HeroTarget | null }) {
  const { servers } = useServers();
  const [shown, setShown] = useState<(About & { extra?: string; key: string }) | null>(null);
  const key = target ? `${target.type}:${target.id}` : '';
  useEffect(() => {
    if (!target || !servers.tmdb) return;
    let gone = false;
    const config = servers.tmdb;
    const t = setTimeout(() => {
      aboutTitle(config, target.type, target.id).then(
        (a) => !gone && setShown({ ...a, extra: target.extra, key }),
        () => undefined
      );
    }, shown ? 250 : 0);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [key, target?.extra, servers.tmdb]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!shown) return null;
  return (
    <>
      <HeroArt path={shown.art} />
      <View style={styles.hero} pointerEvents="none" testID="tv-hero">
        <TitleLogo logo={shown.logo} title={shown.title} height={80} />
        {shown.extra ? (
          <Text style={styles.extra} numberOfLines={1}>
            {shown.extra}
          </Text>
        ) : null}
        <Text style={styles.facts} numberOfLines={1}>
          {shown.facts}
        </Text>
        <Text style={styles.overview} numberOfLines={shown.extra ? 2 : 3}>
          {shown.overview}
        </Text>
      </View>
    </>
  );
}

const time = () => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export function Clock() {
  const [now, setNow] = useState(time);
  useEffect(() => {
    const t = setInterval(() => setNow(time()), 15_000);
    return () => clearInterval(t);
  }, []);
  return (
    <Text style={styles.clock} pointerEvents="none">
      {now}
    </Text>
  );
}

// --- Rows and cards ---
export function RowTitle({ children }: { children: ReactNode }) {
  return <Text style={styles.rowTitle}>{children}</Text>;
}

/** A titled row. What has the focus goes to the left of it. */
export function TvRow({ title, children, scroller, side = SIDE, gap = CARD_GAP }: { title?: string; children: ReactNode; scroller?: React.Ref<ScrollView>; side?: number; gap?: number }) {
  return (
    <View {...tvRow} style={{ paddingBottom: 6 }}>
      {title ? <RowTitle>{title}</RowTitle> : null}
      <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} {...tvSnap(side)} contentContainerStyle={{ gap, paddingHorizontal: side, paddingVertical: 8 }}>
        {children}
      </ScrollView>
    </View>
  );
}

const Mark = ({ icon, color }: { icon: keyof typeof Ionicons.glyphMap; color: string }) => (
  <View style={[styles.mark, { backgroundColor: color }]}>
    <Ionicons name={icon} size={14} color={colors.background} />
  </View>
);

export interface PosterProps {
  title: string;
  poster?: string | null;
  width?: number;
  lines?: number;
  sub?: string;
  note?: string;
  rating?: number;
  watched?: boolean;
  listed?: boolean;
  /** Episodes still to watch. */
  left?: string | number;
  progress?: number;
  onPress: () => void;
  onHold?: () => void;
  onFocus?: () => void;
  item?: number;
}
export function TvPoster({ title, poster, width = CARD, lines = 2, sub, note, rating, watched, listed, left, progress, onPress, onHold, onFocus, item }: PosterProps) {
  const height = width * 1.5;
  const props = { style: { width }, onPress, onFocus, accessibilityLabel: title, ...(item === undefined ? {} : ({ dataSet: { tvItem: String(item) } } as object)) };
  const inside = (
    <>
      <View style={[styles.poster, { width, height }]}>
        {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" recyclingKey={poster} /> : <Text style={styles.noPoster}>{title}</Text>}
        {watched ? (
          <Mark icon="checkmark" color={colors.success} />
        ) : listed ? (
          <Mark icon="bookmark" color={colors.brand} />
        ) : left ? (
          <View style={styles.left}>
            <Text style={styles.leftText}>{left}</Text>
          </View>
        ) : null}
        {progress ? <Bar part={progress} /> : null}
      </View>
      <Text style={styles.cardTitle} numberOfLines={lines}>
        {title}
      </Text>
      {rating ? (
        <Text style={styles.cardSub} numberOfLines={1}>
          <Ionicons name="star" size={11} color={colors.brand} /> {rating.toFixed(1)}
        </Text>
      ) : sub ? (
        <Text style={styles.cardSub} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
      {note ? (
        <Text style={[styles.cardSub, { color: colors.brand }]} numberOfLines={1}>
          {note}
        </Text>
      ) : null}
    </>
  );
  return onHold ? (
    <HoldCard {...props} onHold={onHold}>
      {inside}
    </HoldCard>
  ) : (
    <TouchableOpacity {...props}>{inside}</TouchableOpacity>
  );
}
export const Bar = ({ part }: { part: number }) => (
  <View style={styles.bar}>
    <View style={{ height: 4, width: `${Math.max(3, Math.min(100, part * 100))}%`, backgroundColor: colors.brand }} />
  </View>
);

/** A wide picture: something you're part way through, or an episode. */
export function TvWide({ uri, title, sub, subIcon, play, watched, faded, progress, height = 112, onPress, onHold, onFocus, first }: { uri?: string | null; title: string; sub?: string; subIcon?: ReactNode; play?: boolean; watched?: boolean; faded?: boolean; progress?: number; height?: number; onPress: () => void; onHold: () => void; onFocus?: () => void; first?: boolean }) {
  return (
    <HoldCard style={[{ width: 200 }, faded && { opacity: 0.45 }]} onPress={onPress} onHold={onHold} onFocus={onFocus} accessibilityLabel={title} {...(first ? ({ dataSet: { tvFirst: '1' } } as object) : undefined)}>
      <View style={[styles.poster, { width: 200, height }]}>
        {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" /> : null}
        {watched ? <Mark icon="checkmark" color={colors.success} /> : null}
        {play ? (
          <View style={styles.play}>
            <Ionicons name="play" size={14} color="#fff" style={{ marginLeft: 2 }} />
          </View>
        ) : null}
        {progress ? <Bar part={progress} /> : null}
      </View>
      <Text style={styles.cardTitle} numberOfLines={1}>
        {title}
      </Text>
      {sub ? (
        <Text style={styles.cardSub} numberOfLines={1}>
          {subIcon}
          {sub}
        </Text>
      ) : null}
    </HoldCard>
  );
}

/** A square with a logo or an icon: services, studios, genres. */
export function TvTile({ name, logo, icon, tint, onPress }: { name: string; logo?: string; icon?: keyof typeof Ionicons.glyphMap; tint?: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={{ width: 112 }} onPress={onPress} accessibilityLabel={name}>
      <View style={styles.tile}>
        {logo ? <Image source={{ uri: logo }} style={{ width: '100%', height: '100%' }} contentFit="contain" tintColor={tint} cachePolicy="memory-disk" /> : icon ? <Ionicons name={icon} size={42} color={colors.brand} /> : null}
      </View>
      <Text style={[styles.cardTitle, { textAlign: 'center' }]} numberOfLines={1}>
        {name}
      </Text>
    </TouchableOpacity>
  );
}

/** At the end of a row: the rest of it. */
export function SeeAll({ label = 'See all', onPress }: { label?: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.seeAll} onPress={onPress} accessibilityLabel={label}>
      <Ionicons name="chevron-forward-circle-outline" size={40} color={colors.brand} />
      <Text style={styles.seeAllText}>{label}</Text>
    </TouchableOpacity>
  );
}

// --- Buttons ---
export function TvButton({ label, icon, primary, fill = colors.brand, tint, busy, onPress, onHold }: { label: string; icon?: keyof typeof Ionicons.glyphMap; primary?: boolean; fill?: string; tint?: string; busy?: boolean; onPress: () => void; onHold?: () => void }) {
  const ink = primary ? colors.background : colors.textPrimary;
  const props = { style: [styles.button, primary && { backgroundColor: fill }], onPress, disabled: busy, accessibilityRole: 'button' as const, accessibilityLabel: label };
  const inside = (
    <>
      {busy ? <ActivityIndicator size={16} color={ink} /> : icon ? <Ionicons name={icon} size={16} color={tint ?? (primary ? ink : colors.brand)} /> : null}
      <Text style={[styles.buttonText, { color: ink }, primary && { fontWeight: '800' }]} numberOfLines={1}>
        {label}
      </Text>
    </>
  );
  return onHold ? (
    <HoldCard {...props} onHold={onHold}>
      {inside}
    </HoldCard>
  ) : (
    <TouchableOpacity {...props}>{inside}</TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  art: { position: 'absolute', top: 0, right: 0, width: '68%', aspectRatio: 16 / 9 },
  hero: { position: 'absolute', top: 0, left: 0, height: HERO_HEIGHT, width: '52%', paddingLeft: SIDE, paddingBottom: 8, gap: 5, justifyContent: 'flex-end' },
  name: { color: colors.textPrimary, fontSize: 30, lineHeight: 34, fontWeight: '800' },
  extra: { color: colors.textPrimary, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  facts: { color: colors.textSecondary, fontSize: 13, lineHeight: 17, fontWeight: '600' },
  overview: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  clock: { position: 'absolute', top: 22, right: SIDE, zIndex: 5, color: colors.textPrimary, fontSize: 20, lineHeight: 24, fontWeight: '300' },
  rowTitle: { color: colors.textPrimary, fontSize: 20, lineHeight: 26, fontWeight: '700', paddingHorizontal: SIDE },
  poster: { borderRadius: 10, overflow: 'hidden', backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  noPoster: { color: colors.textSecondary, fontSize: 13, fontWeight: '700', textAlign: 'center', padding: 8 },
  mark: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  left: { position: 'absolute', top: 0, right: 0, minWidth: 26, paddingHorizontal: 7, paddingVertical: 4, borderBottomLeftRadius: 8, backgroundColor: `${colors.background}d1`, alignItems: 'center' },
  leftText: { color: '#fff', fontSize: 12, lineHeight: 15, fontWeight: '700' },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, backgroundColor: 'rgba(0,0,0,0.6)' },
  cardTitle: { color: colors.textPrimary, fontSize: 14, lineHeight: 17, fontWeight: '600', marginTop: 7 },
  cardSub: { color: colors.textSecondary, fontSize: 13, lineHeight: 16, marginTop: 1 },
  play: { position: 'absolute', right: 8, bottom: 10, width: 28, height: 28, borderRadius: 14, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  tile: { width: 112, height: 112, borderRadius: 18, padding: 16, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  seeAll: { width: CARD, height: CARD * 1.5, borderRadius: 10, backgroundColor: colors.brandMuted, alignItems: 'center', justifyContent: 'center', gap: 10 },
  seeAllText: { color: colors.brand, fontSize: 15, lineHeight: 19, fontWeight: '700', textAlign: 'center', paddingHorizontal: 6 },
  button: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8, minHeight: 35, borderRadius: 10, backgroundColor: colors.surfaceAlt },
  buttonText: { fontSize: 14, lineHeight: 18, fontWeight: '600' },
});
