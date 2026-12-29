// The TV browse pages' hero: the focused title's backdrop across the top right, fading into the
// page, with its logo (or name), a details line and the start of its overview - like Netflix or
// Plex. Follows focus (tv/lib/hero.ts); details come from TMDB, cached, after a short pause so
// scrolling quickly along a row doesn't fetch every poster on the way.
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { tmdbApi } from '../../src/api/tmdb';
import { useServers } from '../../src/context/ServersContext';
import { colors } from '../../src/theme/colors';
import { HeroTarget, useHeroTarget } from '../lib/hero';

interface HeroInfo {
  title: string;
  backdrop?: string;
  logo?: string;
  details: string;
  overview?: string;
}

const IMG = 'https://image.tmdb.org/t/p';
const cache = new Map<string, HeroInfo | Promise<HeroInfo>>();

function load(config: Parameters<typeof tmdbApi.movieDetail>[0], t: HeroTarget): Promise<HeroInfo> {
  const key = `${t.type}:${t.id}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const p = (async () => {
    const [d, imgs] = await Promise.all([
      t.type === 'movie' ? tmdbApi.movieDetail(config, t.id) : tmdbApi.tvDetail(config, t.id),
      (t.type === 'movie' ? tmdbApi.movieImages(config, t.id) : tmdbApi.tvImages(config, t.id)).catch(() => null),
    ]);
    const m = d as { title?: string; name?: string; release_date?: string; first_air_date?: string; vote_average?: number; runtime?: number; number_of_seasons?: number; genres?: { name: string }[]; backdrop_path?: string | null; overview?: string };
    const logo = (imgs?.logos ?? []).filter((l) => !l.iso_639_1 || l.iso_639_1 === 'en').sort((a, b) => (b.iso_639_1 === 'en' ? 1 : 0) - (a.iso_639_1 === 'en' ? 1 : 0))[0];
    const year = (m.release_date ?? m.first_air_date ?? '').slice(0, 4);
    const info: HeroInfo = {
      title: m.title ?? m.name ?? '',
      backdrop: m.backdrop_path ? `${IMG}/w1280${m.backdrop_path}` : undefined,
      logo: logo ? `${IMG}/w500${logo.file_path}` : undefined,
      details: [
        year,
        m.vote_average ? `★ ${m.vote_average.toFixed(1)}` : null,
        t.type === 'movie' ? (m.runtime ? `${Math.floor(m.runtime / 60) ? `${Math.floor(m.runtime / 60)}h ` : ''}${m.runtime % 60}m` : null) : m.number_of_seasons ? `${m.number_of_seasons} season${m.number_of_seasons === 1 ? '' : 's'}` : null,
        (m.genres ?? []).slice(0, 2).map((g) => g.name).join(', ') || null,
      ]
        .filter(Boolean)
        .join('  ·  '),
      overview: m.overview || undefined,
    };
    cache.set(key, info);
    return info;
  })();
  cache.set(key, p);
  p.catch(() => cache.delete(key));
  return p;
}

/** The hero's fixed-height block; put it above the page's ScrollView (it draws its backdrop behind the page too). */
export function Hero() {
  const target = useHeroTarget();
  const { servers } = useServers();
  const { width, height } = useWindowDimensions();
  const [info, setInfo] = useState<HeroInfo | null>(null);
  const [line, setLine] = useState<string | undefined>();

  useEffect(() => {
    if (!target || !servers.tmdb) return;
    let gone = false;
    const timer = setTimeout(() => {
      load(servers.tmdb!, target)
        .then((i) => {
          if (gone) return;
          setInfo(i);
          setLine(target.line);
        })
        .catch(() => undefined);
    }, 250);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [target, servers.tmdb]);

  const h = Math.round(height * 0.42);
  const artW = width * 0.68;
  const artH = artW * 0.5625;
  return (
    <View style={{ height: h }}>
      {info?.backdrop ? (
        <View style={[styles.art, { width: artW, height: artH }]} pointerEvents="none">
          <Image source={{ uri: info.backdrop }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} cachePolicy="memory-disk" />
          <LinearGradient colors={[colors.background, `${colors.background}00`]} start={{ x: 0, y: 0 }} end={{ x: 0.45, y: 0 }} style={StyleSheet.absoluteFill} />
          <LinearGradient colors={[`${colors.background}00`, colors.background]} start={{ x: 0, y: 0.45 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
        </View>
      ) : null}
      {info ? (
        <View style={[styles.text, { width: width * 0.5, height: h }]} pointerEvents="none">
          {info.logo ? (
            <Image source={{ uri: info.logo }} style={styles.logo} contentFit="contain" contentPosition="left" transition={200} cachePolicy="memory-disk" />
          ) : (
            <Text style={styles.title} numberOfLines={2}>
              {info.title}
            </Text>
          )}
          {line ? (
            <Text style={styles.line} numberOfLines={1}>
              {line}
            </Text>
          ) : null}
          {info.details ? (
            <Text style={styles.details} numberOfLines={1}>
              {info.details}
            </Text>
          ) : null}
          {info.overview ? (
            <Text style={styles.overview} numberOfLines={3}>
              {info.overview}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  art: { position: 'absolute', top: 0, right: 0 },
  text: { justifyContent: 'flex-end', paddingLeft: 40, paddingBottom: 14, gap: 6 },
  logo: { width: 300, height: 84, marginBottom: 4 },
  title: { color: colors.textPrimary, fontSize: 30, fontWeight: '800' },
  line: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  details: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  overview: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
});
