// Under a title's name: its age rating, and its scores with each source's mark. The marks are drawn here, in
// the style of the real ones. A score opens its source; the age rating says what it means, and leads to
// Common Sense Media's guide for parents (theirs isn't free to show here).
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { tmdbApi } from '../api/tmdb';
import type { ServiceConfig } from '../api/types';
import type { Scores } from '../lib/ratings';
import { colors } from '../theme/colors';
import { Sheet, SheetRow } from './Sheet';

// TMDB's own logo, which it lets apps that credit it show (README.md). The Android app's is in ui/Scores.kt.
const TMDB = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 20"><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="44" y2="0"><stop stop-color="#90CEA1"/><stop offset=".56" stop-color="#3CBEC9"/><stop offset="1" stop-color="#00B3E5"/></linearGradient><g fill="none" stroke="url(#g)"><path stroke-width="2.3" d="M0 1.25H9M4.5 1.25V8.5M12.25 8.5V1.2L16 5.8L19.75 1.2V8.5M24.25 12.75H26.8a3 3 0 0 1 0 6H24.25ZM35.25 12.75H39.6a1.5 1.5 0 0 1 0 3H35.25M39.6 15.75H40.5a1.5 1.5 0 0 1 0 3H35.25V12.75"/><path stroke-width="8.5" stroke-linecap="round" d="M28.25 4.25H39.75M4.25 15.75H15.75"/></g></svg>')}`;

// In the style of Metacritic's: a gold ring round a leaning M.
const METACRITIC = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8.7" fill="#1A1A1A" stroke="#FFBD3F" stroke-width="2.6"/><path transform="rotate(-25 10 10)" fill="none" stroke="#fff" stroke-width="2.3" d="M6.2 14.2V6.6L10 11L13.8 6.6V14.2"/></svg>')}`;

export function TitleScores({ config, type, tmdbId, imdbId, title, age, region, scores, tmdb, kids, episode, before, between, after }: { config: ServiceConfig; type: 'movie' | 'tv'; tmdbId: number; imdbId?: string; title: string; age?: string; region: string; scores: Scores | null; tmdb?: number; kids: boolean; /** An episode's page, not the show's. */ episode?: { season: number; number: number }; /** Plain facts in the same line: before the age rating, after it, and at the end. */ before?: string | null; between?: string | null; after?: string | null }) {
  const [open, setOpen] = useState(false);
  const [meaning, setMeaning] = useState('');
  useEffect(() => {
    if (!open || !age) return;
    let live = true;
    tmdbApi.ageMeaning(config, type, age, region).then(
      (m) => live && setMeaning(m),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [open, age, config, type, region]);

  const q = encodeURIComponent(title);
  const all: { name: string; mark: React.ReactNode; value: string; url?: string }[] = [];
  if (scores?.imdb) all.push({ name: 'IMDb', mark: <Mark text="IMDb" back="#F5C518" ink="#000" />, value: scores.imdb.toFixed(1), url: imdbId ? `https://www.imdb.com/title/${imdbId}/${episode ? `episodes/?season=${episode.season}` : ''}` : undefined });
  const rotten = `https://www.rottentomatoes.com/search?search=${q}`;
  if (scores?.tomatoes) all.push({ name: 'Rotten Tomatoes critics', mark: <Text style={styles.emoji}>🍅</Text>, value: `${scores.tomatoes}%`, url: rotten });
  if (scores?.popcorn) all.push({ name: 'Rotten Tomatoes audience', mark: <Text style={styles.emoji}>🍿</Text>, value: `${scores.popcorn}%`, url: rotten });
  if (tmdb) all.push({ name: 'TMDB', mark: <Image source={{ uri: TMDB }} style={styles.tmdb} />, value: tmdb.toFixed(1), url: `https://www.themoviedb.org/${type}/${tmdbId}${episode ? `/season/${episode.season}/episode/${episode.number}` : ''}` });
  if (scores?.metacritic) all.push({ name: 'Metacritic', mark: <Image source={{ uri: METACRITIC }} style={styles.metacritic} />, value: String(scores.metacritic), url: `https://www.metacritic.com/search/${q}/` });
  if (!age && !all.length && !before && !between && !after) return null;
  const fact = (s?: string | null) => (s ? <Text style={styles.value}>{s}</Text> : null);
  return (
    <View style={styles.row}>
      {fact(before)}
      {age ? (
        <TouchableOpacity style={styles.age} disabled={kids} onPress={() => setOpen(true)} accessibilityLabel={`Rated ${age}`}>
          <Text style={styles.ageText}>{age}</Text>
        </TouchableOpacity>
      ) : null}
      {fact(between)}
      {all.map((s) => (
        // Other sites aren't kept to a kids profile's limits.
        <TouchableOpacity key={s.name} style={styles.score} disabled={kids || !s.url} onPress={() => void Linking.openURL(s.url!)} accessibilityLabel={`${s.name} ${s.value}`}>
          {s.mark}
          <Text style={styles.value}>{s.value}</Text>
        </TouchableOpacity>
      ))}
      {fact(after)}
      <Sheet visible={open} title={`Rated ${age}`} onClose={() => setOpen(false)} cancel="Close">
        {meaning ? <Text style={styles.meaning}>{meaning}</Text> : null}
        <SheetRow
          label="Common Sense Media"
          detail="A guide for parents: what’s in it, and who it’s for"
          icon="open-outline"
          onPress={() => {
            setOpen(false);
            void Linking.openURL(`https://www.commonsensemedia.org/search/${q}`);
          }}
        />
      </Sheet>
    </View>
  );
}

function Mark({ text, back, ink }: { text: string; back: string; ink: string }) {
  return (
    <View style={[styles.mark, { backgroundColor: back }]}>
      <Text style={[styles.markText, { color: ink }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 7, marginTop: 4 },
  age: { borderWidth: 1, borderColor: colors.textMuted, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 1 },
  ageText: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },
  score: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  value: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  emoji: { fontSize: 14 },
  tmdb: { width: 32, height: 14.5 },
  metacritic: { width: 16, height: 16 },
  mark: { borderRadius: 3, paddingHorizontal: 4, height: 16, justifyContent: 'center' },
  markText: { fontSize: 10, lineHeight: 13, fontWeight: '900' },
  meaning: { color: colors.textPrimary, fontSize: 15, lineHeight: 22, padding: 14, paddingTop: 4 },
});
