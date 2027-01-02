// Home (My List and Discover in one page) and the TV Shows / Movies nav sections. All have a
// search bar on top. Home starts with Continue Watching (resume straight from here), then shows
// New Episodes and Recently Released Movies from your list, your list itself, and Discover's rows
// (Trending / Popular / Upcoming, streaming services, studios - src/lib/homeDiscover.ts); its search
// looks in your list first, then all of TMDB. Voice search via the mic (src/lib/voiceSearch.ts).
// The TV Shows / Movies sections (app/shows.tsx, app/movies.tsx, `only`) are just a wall of posters:
// every title of that type A to Z with the alphabet down the right (LetterStrip), search, a sort
// toggle, and a Filters sheet (watched status, new out, genre, decade, show running/ended, movie
// length - genres etc. come from recentReleases). Built as one virtualised list of header and
// poster-row items so a library of hundreds of titles (an import from Radarr/Sonarr) stays smooth.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { HeaderTitle } from './HeaderTitle';
import { HoldCard } from './HoldCard';
import { LETTERS, LetterStrip, sortTitle, STRIP_WIDTH, titleLetter } from './LetterStrip';
import { LogoRow, LogoRowItem } from './LogoRow';
import { VoiceButton } from './VoiceButton';
import { Found, FoundPerson, NOTHING_FOUND, tmdbApi, tmdbImageUrl, TmdbMovie, TmdbSearchResult, TmdbTv, widePicture } from '../api/tmdb';
import { CATEGORY_LABELS, DiscoverCategory } from '../lib/discoverCategories';
import { dismissNextUp, useNextUp } from '../lib/continueNextUp';
import { picksInput, releaseDateOf, releaseLabel, useHomeDiscover } from '../lib/homeDiscover';
import { genreHref, genreTiles } from '../lib/homeGenres';
import { useSectionReset } from '../lib/sectionReset';
import { useServers } from '../context/ServersContext';
import { isNewlyReleased, isOutNow, Released, releasedLabel, releasedOn, titleInfo, useRecentReleases, watchSummary } from '../lib/recentReleases';
import { useProfiles } from '../context/ProfilesContext';
import { onlyList } from '../lib/profiles';
import { useSectionNames } from '../context/SectionNamesContext';
import { menu } from '../lib/alert';
import { hideFromKids, useCanHide } from '../lib/hideTitles';
import { addForOthers } from '../lib/othersLists';
import { useListAccess } from '../lib/statsAccess';
import { enterFullscreen } from '../lib/fullscreen';
import { PlayRequest, setPlayRequest } from '../lib/playSession';
import { SECTION_META } from '../lib/sectionMeta';
import { useTabBarClearance } from '../lib/tabBarClearance';
import { clearProgress, continueWatching, continueLabel, ListItem, Progress, progressKey, toggleList, useWatchState } from '../lib/watchState';
import { colors } from '../theme/colors';
import { isTv, TV_NAV_WIDTH } from '../tv/tv';
import { TvChip, TvHome, TvLetters, TvLine, TvWall } from '../tv/TvLibrary';
import { CARD, CARD_GAP, HeroTarget, SeeAll, TvPoster, TvRow, TvTile, TvWide } from '../tv/TvParts';

/** A wide picture for a wide card. The poster (cropped) only when there isn't one, not while it's looked up. */
function useWidePicture({ type, id, poster }: { type: 'movie' | 'tv'; id: number; poster?: string | null }) {
  const { servers } = useServers();
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    const show = (u: string | null) => !gone && setUri(u ?? poster ?? null);
    if (servers.tmdb) widePicture(servers.tmdb, type, id).then(show, () => show(null));
    else show(null);
    return () => {
      gone = true;
    };
  }, [servers.tmdb, type, id, poster]);
  return uri;
}
function ContinuePicture(p: { type: 'movie' | 'tv'; id: number; poster?: string | null }) {
  const uri = useWidePicture(p);
  return uri ? <Image source={{ uri }} style={styles.contPoster} contentFit="cover" /> : <View style={styles.contPoster} />;
}
function TvContinue({ p, onPress, onHold, onFocus }: { p: Progress; onPress: () => void; onHold: () => void; onFocus: () => void }) {
  return <TvWide uri={useWidePicture({ type: p.type, id: p.tmdbId, poster: p.poster })} title={p.title} sub={continueLabel(p)} play progress={p.duration ? p.position / p.duration : undefined} onPress={onPress} onHold={onHold} onFocus={onFocus} />;
}

type Sort = 'added' | 'title' | 'released' | 'year';
type Status = 'all' | 'new' | 'started' | 'watched';
type Length = 'any' | 'short' | 'mid' | 'long';
interface Filters {
  status: Status;
  genres: string[];
  decades: number[];
  newOnly: boolean;
  running: 'any' | 'running' | 'ended';
  length: Length;
}
const NO_FILTERS: Filters = { status: 'all', genres: [], decades: [], newOnly: false, running: 'any', length: 'any' };
const LENGTHS: { id: Length; label: string }[] = [
  { id: 'any', label: 'Any' },
  { id: 'short', label: 'Under 1h 40' },
  { id: 'mid', label: '1h 40 – 2h 20' },
  { id: 'long', label: 'Over 2h 20' },
];
const activeCount = (f: Filters) =>
  (f.status !== 'all' ? 1 : 0) + f.genres.length + f.decades.length + (f.newOnly ? 1 : 0) + (f.running !== 'any' ? 1 : 0) + (f.length !== 'any' ? 1 : 0);
const SORT_LABEL: Record<Sort, string> = { added: 'Recently added', title: 'A–Z', released: 'Recently released', year: 'Newest' };
const SORT_ICON: Record<Sort, keyof typeof Ionicons.glyphMap> = { added: 'time-outline', title: 'text-outline', released: 'film-outline', year: 'calendar-outline' };
const NEXT_SORT: Record<Sort, Sort> = { added: 'title', title: 'released', released: 'year', year: 'added' };
const PAD = 16;
const GAP = 12;
const RECENT = 20;
/** Under a poster in TV Shows / Movies: two lines of title and one more. Fixed, so letters can jump straight to a row. */
const CAPTION = 60;

type Row =
  | { kind: 'continue' }
  | { kind: 'recent'; type: 'tv' | 'movie'; items: Released[]; total: number }
  | { kind: 'header'; title: string; count: number }
  | { kind: 'posters'; key: string; items: ListItem[] }
  | { kind: 'empty'; text: string }
  | { kind: 'strip'; key: string; title: string; items: ListItem[]; count?: number; category?: DiscoverCategory; href?: string; dates?: (string | undefined)[] }
  | { kind: 'logos'; key: string; title: string; items: LogoRowItem[]; studios?: boolean; genres?: boolean }
  | { kind: 'people'; items: FoundPerson[] }
  | { kind: 'loading' };

// A TMDB result as a poster card item.
/** For the TV's cards. Not part of a ListItem, which is kept when it's added. */
const ratings = new Map<string, number>();
const fromTmdb = (t: TmdbMovie | TmdbTv | TmdbSearchResult, fallback: 'movie' | 'tv' = 'movie'): ListItem => {
  const x = t as TmdbSearchResult;
  const type = x.media_type === 'tv' || x.media_type === 'movie' ? x.media_type : 'title' in t && t.title ? 'movie' : 'name' in t && t.name ? 'tv' : fallback;
  if (isTv && t.vote_average) ratings.set(`${type}:${t.id}`, t.vote_average);
  return {
    type,
    tmdbId: t.id,
    title: x.title ?? x.name ?? '',
    poster: tmdbImageUrl(t.poster_path) ?? null,
    year: (x.release_date ?? x.first_air_date ?? '').slice(0, 4) || undefined,
    addedAt: 0,
  };
};

const requestOf = (p: Progress): PlayRequest => ({
  type: p.type,
  tmdbId: p.tmdbId,
  title: p.title,
  poster: p.poster ?? undefined,
  season: p.season,
  episode: p.episode,
  episodeTitle: p.episodeTitle,
  imdbId: p.imdbId,
  tvdbId: p.tvdbId,
  year: p.year,
  runtimeMinutes: p.runtimeMinutes,
  release: p.release,
  startAt: p.position,
});

function resume(p: Progress) {
  setPlayRequest(requestOf(p));
  enterFullscreen();
  router.push('/player');
}

export function LibraryView({ section = 'library', only }: { section?: 'library' | 'shows' | 'movies'; only?: 'tv' | 'movie' }) {
  const { names } = useSectionNames();
  const { activeProfileId, activeProfile } = useProfiles();
  const watch = useWatchState(activeProfileId);
  const forOthers = useListAccess();
  const canHide = useCanHide();
  const tabBarClearance = useTabBarClearance();
  // Nothing wide while another page is over it: kept, or the list would be thrown away, and your place in it.
  const [measured, setWidth] = useState(0);
  const screen = useWindowDimensions().width;
  // On a TV, always beside the menu, even as that goes away for the next page: nothing here moves.
  const width = isTv ? screen - TV_NAV_WIDTH : measured;
  const [sort, setSort] = useState<Sort>(only ? 'title' : 'added');
  const { servers } = useServers();
  const released = useRecentReleases(watch, servers.tmdb);

  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [outOnly, setOutOnly] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const status = filters.status;
  const nFilters = activeCount(filters);
  const [query, setQuery] = useState('');
  useNextUp(watch, servers.tmdb);
  const home = !only;
  const pick = useMemo(() => picksInput(watch), [watch]);
  // A kids profile that only gets its list: Home is that list, with nothing to search or browse.
  const picked = onlyList(activeProfile);
  const discover = useHomeDiscover(home && !picked ? servers.tmdb : undefined, pick.seeds, pick.exclude);
  const listed = useMemo(() => new Set(watch.list.map((i) => `${i.type}:${i.tmdbId}`)), [watch.list]);
  const cont = only ? [] : continueWatching(watch).filter((p) => !picked || listed.has(`${p.type}:${p.tmdbId}`));

  // Home's search: your list (instant) plus TMDB, 350 ms after typing stops.
  const [results, setResults] = useState<Found>(NOTHING_FOUND);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (!home) return;
    const q = query.trim();
    if (!q || !servers.tmdb) {
      setResults(NOTHING_FOUND);
      setSearching(false);
      return;
    }
    setSearching(true);
    const cfg = servers.tmdb;
    let gone = false; // typed on since: a slow answer to the old search mustn't replace the new one's
    const timer = setTimeout(() => {
      tmdbApi
        .searchAll(cfg, q)
        .catch(() => NOTHING_FOUND)
        .then((found) => {
          if (gone) return;
          setResults(found);
          setSearching(false);
        });
    }, 350);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [home, query, servers.tmdb]);
  useSectionReset('/library', () => setQuery(''));

  const [listHeight, setListHeight] = useState(0);
  // Not when it's too short to tell the letters apart (a phone on its side), and only in A–Z order.
  const strip = !!only && sort === 'title' && listHeight - tabBarClearance >= 27 * 11;
  const inner = width - PAD * 2 - (strip ? STRIP_WIDTH - 10 : 0);
  const columns = isTv ? 7 : Math.max(3, Math.floor((inner + GAP) / (120 + GAP)));
  const cardWidth = isTv ? CARD : width ? (inner - (columns - 1) * GAP) / columns : 110;
  const narrow = width > 0 && width < 900;

  // Per title: started anything (any progress) / finished (movies: watched).
  const progressOf = useMemo(() => {
    const m = new Map<string, { started: boolean; watched: boolean }>();
    for (const p of Object.values(watch.progress)) {
      const k = `${p.type}:${p.tmdbId}`;
      const cur = m.get(k) ?? { started: false, watched: false };
      cur.started ||= p.watched || p.position > 0;
      if (p.type === 'movie') cur.watched ||= p.watched;
      m.set(k, cur);
    }
    return m;
  }, [watch.progress]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    if (cont.length) out.push({ kind: 'continue' });
    const byAdded = [...watch.list].sort((a, b) => b.addedAt - a.addedAt);
    if (!only && query.trim()) {
      // Search: matches in your list, then everything else on TMDB, people first if that's who it sounds like.
      const q = query.trim().toLowerCase();
      const mine = byAdded.filter((i) => i.title.toLowerCase().includes(q));
      const others = results.titles.map((x) => fromTmdb(x)).filter((i) => !listed.has(`${i.type}:${i.tmdbId}`));
      if (mine.length) {
        out.push({ kind: 'header', title: 'In My List', count: mine.length });
        for (let i = 0; i < mine.length; i += columns) out.push({ kind: 'posters', key: `mine-${i}`, items: mine.slice(i, i + columns) });
      }
      const people = results.people.length > 0;
      if (people && results.peopleFirst) out.push({ kind: 'people', items: results.people });
      // Only people found: nothing to say about titles.
      if (others.length || !people) out.push({ kind: 'header', title: 'Movies & TV Shows', count: others.length });
      if (searching && !others.length && !people) out.push({ kind: 'loading' });
      else if (!others.length && !people) out.push({ kind: 'empty', text: servers.tmdb ? `No results for "${query.trim()}".` : 'Add a TMDB API key in Settings to search.' });
      for (let i = 0; i < others.length; i += columns) out.push({ kind: 'posters', key: `found-${i}`, items: others.slice(i, i + columns) });
      if (people && !results.peopleFirst) out.push({ kind: 'people', items: results.people });
      return out;
    }
    if (!only) {
      for (const type of ['tv', 'movie'] as const) {
        const items = released[type];
        if (items.length) out.push({ kind: 'recent', type, items: items.slice(0, RECENT), total: items.length });
      }
      if (picked) {
        for (const type of ['tv', 'movie'] as const) {
          const items = byAdded.filter((i) => i.type === type);
          if (items.length) out.push({ kind: 'strip', key: `list-${type}`, title: type === 'tv' ? names.shows : names.movies, items: items.slice(0, 40), href: type === 'tv' ? '/shows' : '/movies' });
        }
        if (!watch.list.length) out.push({ kind: 'empty', text: 'Nothing here yet. Ask a grown-up to add something to your list.' });
        return out;
      }
      // The list itself is under TV Shows and Movies.
      if (!watch.list.length) out.push({ kind: 'empty', text: 'Tap My List on any movie or show to save it here, or import your Radarr, Sonarr and Plex library from Settings.' });
      // Discover
      if (discover.error && !discover.trending.length && !discover.popular.length) out.push({ kind: 'empty', text: discover.error });
      else if (discover.loading && !discover.trending.length) out.push({ kind: 'loading' });
      if (discover.picks.length) out.push({ kind: 'strip', key: 'picks', title: 'Top Picks for You', items: discover.picks.map((t) => fromTmdb(t)), href: '/discover/category/picks?mediaType=all' });
      if (discover.trending.length) out.push({ kind: 'strip', key: 'trending', title: CATEGORY_LABELS.trending, items: discover.trending.map((t) => fromTmdb(t)), category: 'trending' });
      if (discover.atHome.length) out.push({ kind: 'strip', key: 'athome', title: 'New to Watch at Home', items: discover.atHome.map((t) => fromTmdb(t, 'movie')) });
      if (discover.popular.length) out.push({ kind: 'strip', key: 'popular', title: CATEGORY_LABELS.popular, items: discover.popular.map((t) => fromTmdb(t)), category: 'popular' });
      if (discover.soon.length)
        out.push({ kind: 'strip', key: 'soon', title: 'Coming Soon', items: discover.soon.map((t) => fromTmdb(t)), dates: discover.soon.map((t) => releaseLabel(releaseDateOf(t))) });
      if (discover.upcoming.length) out.push({ kind: 'strip', key: 'upcoming', title: CATEGORY_LABELS.upcoming, items: discover.upcoming.map((t) => fromTmdb(t)), category: 'upcoming' });
      if (discover.providers.length) out.push({ kind: 'logos', key: 'providers', title: 'Streaming Services', items: discover.providers });
      if (discover.studios.length) out.push({ kind: 'logos', key: 'studios', title: 'Studios', items: discover.studios, studios: true });
      if (servers.tmdb && !discover.loading && !discover.error) out.push({ kind: 'logos', key: 'genres', title: 'Genres', items: genreTiles(!!activeProfile.kids), genres: true });
      return out;
    }
    // TV Shows / Movies: the whole list. Continue Watching and what's new are on Home.
    const q = query.trim().toLowerCase();
    const items = byAdded
      .filter((i) => i.type === only)
      .filter((i) => !q || i.title.toLowerCase().includes(q))
      .filter((i) => {
        const info = titleInfo(i);
        if (filters.genres.length && !filters.genres.some((g) => info?.genres?.includes(g))) return false;
        if (filters.decades.length && !filters.decades.includes(Math.floor(Number(i.year) / 10) * 10)) return false;
        if (outOnly && !progressOf.get(`${i.type}:${i.tmdbId}`)?.started && !isOutNow(i)) return false;
        if (filters.newOnly && !isNewlyReleased(i)) return false;
        if (filters.running !== 'any' && (info?.ended === undefined || info.ended !== (filters.running === 'ended'))) return false;
        if (filters.length !== 'any') {
          const m = info?.runtime;
          if (!m) return false;
          if (filters.length === 'short' ? m >= 100 : filters.length === 'mid' ? m < 100 || m > 140 : m <= 140) return false;
        }
        if (status === 'all') return true;
        const p = progressOf.get(`${i.type}:${i.tmdbId}`);
        const done = watchSummary(watch, i).done;
        if (status === 'new') return !p?.started;
        if (status === 'watched') return done;
        return !!p?.started && !done;
      })
      .sort((a, b) => {
        if (sort === 'title') return sortTitle(a.title).localeCompare(sortTitle(b.title));
        if (sort === 'released') return releasedOn(b).localeCompare(releasedOn(a)) || sortTitle(a.title).localeCompare(sortTitle(b.title));
        return sort === 'year' ? Number(b.year ?? 0) - Number(a.year ?? 0) : b.addedAt - a.addedAt;
      });
    const noun = only === 'tv' ? 'shows' : 'movies';
    // Released is on to begin with, so say when that's what's hiding something.
    const waiting = outOnly && watch.list.some((i) => i.type === only && !isOutNow(i) && (!q || i.title.toLowerCase().includes(q)));
    if (!items.length)
      out.push({ kind: 'empty', text: waiting ? 'Nothing here is out yet. Turn off Released to see what’s coming.' : watch.list.some((i) => i.type === only) && (q || nFilters) ? `No ${noun} match.` : `No ${noun} in My List yet.` });
    for (let i = 0; i < items.length; i += columns) out.push({ kind: 'posters', key: `${only}-${i}`, items: items.slice(i, i + columns) });
    return out;
  }, [watch, sort, filters, nFilters, outOnly, status, query, only, columns, cont.length, progressOf, released, results, searching, listed, discover, servers.tmdb, activeProfile.kids, picked, names]);

  // TV Shows / Movies: the titles in the order shown, and each row the same height.
  const shown = useMemo(() => (only ? rows.flatMap((r) => (r.kind === 'posters' ? r.items : [])) : []), [rows, only]);
  const letters = useMemo(() => shown.map((i) => titleLetter(i.title)), [shown]);
  const letterSet = useMemo(() => new Set(letters), [letters]);
  const rowHeight = cardWidth * 1.5 + (isTv ? 78 : CAPTION + GAP);
  const list = useRef<FlatList<Row>>(null);
  const [topRow, setTopRow] = useState(0);
  const jumpTo = (letter: string) => {
    // Nothing under this letter: the next one that has something, else the last.
    const found = letters.findIndex((l) => LETTERS.indexOf(l) >= LETTERS.indexOf(letter));
    const at = found < 0 ? letters.length - 1 : found;
    list.current?.scrollToOffset({ offset: Math.floor(at / columns) * rowHeight, animated: false });
    return at;
  };
  // Another sort, filter or search starts from the top.
  useEffect(() => {
    if (only) list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [only, sort, filters, query]);

  // Choose release for the card's own episode. On a kids profile, holding a card is one of the ways to it.
  const choose = (r: PlayRequest) => {
    setPlayRequest({ ...r, release: undefined });
    router.push('/releases');
  };
  const chooseEpisode = async (item: ListItem, season: number, episode: number) => {
    // Searching goes by the show's other ids, which My List doesn't keep.
    const [ids, eps] = await Promise.all([
      tmdbApi.tvExternalIds(servers.tmdb!, item.tmdbId).catch(() => undefined),
      tmdbApi.tvSeason(servers.tmdb!, item.tmdbId, season).catch(() => undefined),
    ]);
    const ep = eps?.episodes.find((x) => x.episode_number === episode);
    const p = watch.progress[progressKey('tv', item.tmdbId, season, episode)];
    choose({
      type: 'tv',
      tmdbId: item.tmdbId,
      title: item.title,
      poster: item.poster,
      year: item.year ? Number(item.year) : undefined,
      imdbId: ids?.imdb_id ?? undefined,
      tvdbId: ids?.tvdb_id ?? undefined,
      season,
      episode,
      episodeTitle: ep?.name,
      runtimeMinutes: ep?.runtime ?? undefined,
      startAt: p && !p.watched ? p.position : 0,
    });
  };

  const holdCard = (item: ListItem, season?: number, episode?: number) =>
    menu(item.title, [
      ...(season !== undefined && episode !== undefined
        ? [
            { text: 'Episode details', icon: 'information-circle-outline' as const, onPress: () => router.push(`/discover/episode/${item.tmdbId}?s=${season}&e=${episode}`) },
            ...(!servers.tmdb ? [] : [{ text: 'Choose release', icon: 'list' as const, onPress: () => void chooseEpisode(item, season, episode) }]),
          ]
        : []),
      { text: 'Open', icon: 'information-circle-outline', onPress: () => router.push(`/discover/${item.type}/${item.tmdbId}`) },
      ...(picked && !listed.has(`${item.type}:${item.tmdbId}`) ? [] : [{ text: listed.has(`${item.type}:${item.tmdbId}`) ? 'Remove from My List' : 'Add to My List', icon: listed.has(`${item.type}:${item.tmdbId}`) ? ('close' as const) : ('add' as const), onPress: () => toggleList(item) }]),
      ...(forOthers ? [{ text: 'Add to someone else’s list', icon: 'person-add-outline' as const, onPress: () => void addForOthers(activeProfileId, item, servers.tmdb) }] : []),
      ...(canHide ? [{ text: 'Hide from kids', icon: 'eye-off-outline' as const, onPress: () => void hideFromKids(item) }] : []),
    ]);

  // `subtitle` replaces the usual line; `note` adds one under it. In the New Episodes row the
  // show-progress bar is left off - it read as being partway through that episode.
  const posterCard = (item: ListItem, w: number, subtitle?: string, note?: string, season?: number, episode?: number) => {
    const ws = watchSummary(watch, item);
    const seasons = only === 'tv' ? titleInfo(item)?.seasons : undefined;
    const meta = subtitle ?? (seasons ? `${seasons} season${seasons === 1 ? '' : 's'}` : only === 'tv' ? item.year : ws.label ?? item.year);
    return (
      <HoldCard
        key={`${item.type}:${item.tmdbId}`}
        style={only ? { width: w, height: w * 1.5 + CAPTION } : { width: w }}
        onPress={() => router.push(`/discover/${item.type}/${item.tmdbId}`)}
        onHold={() => holdCard(item, season, episode)}
      >
        <View style={[styles.poster, { width: w, height: w * 1.5, overflow: 'hidden' }]}>
          {item.poster ? (
            <Image source={{ uri: item.poster }} style={{ width: w, height: w * 1.5 }} contentFit="cover" recyclingKey={`${item.type}-${item.tmdbId}`} />
          ) : (
            <View style={[styles.posterFallback, { width: w, height: w * 1.5 }]}>
              <Text style={styles.fallbackText} numberOfLines={4}>
                {item.title}
              </Text>
            </View>
          )}
          {/* Watched: dimmed with a big tick, so it stands out at a glance. */}
          {ws.done ? (
            <View style={styles.watchedOverlay}>
              <View style={styles.watchedCircle}>
                <Ionicons name="checkmark" size={Math.round(w / 5)} color="#fff" />
              </View>
            </View>
          ) : null}
          {only && ws.left && !ws.done ? (
            <View style={styles.left}>
              <Text style={styles.leftText}>{ws.left}</Text>
            </View>
          ) : null}
          {ws.fraction !== undefined && !subtitle ? (
            <View style={styles.posterTrack}>
              <View style={[styles.posterFill, { width: `${Math.min(100, Math.max(4, ws.fraction * 100))}%` }]} />
            </View>
          ) : null}
        </View>
        <Text style={[styles.cardTitle, ws.done && { color: colors.textSecondary }]} numberOfLines={2}>
          {item.title}
        </Text>
        {meta ? (
          <Text style={styles.cardMeta} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
        {note ? (
          <Text style={styles.cardNote} numberOfLines={1}>
            {note}
          </Text>
        ) : null}
      </HoldCard>
    );
  };

  // "You're on S2 E1" for a show with something unwatched lined up (Continue Watching's pick).
  const upTo = useMemo(() => {
    const m = new Map<number, { season: number; episode: number }>();
    for (const p of continueWatching(watch)) if (p.type === 'tv' && p.season && p.episode) m.set(p.tmdbId, { season: p.season, episode: p.episode });
    return m;
  }, [watch]);

  // Only when you're behind the new episode, as in the native apps (ReleasedCard in Cards.kt).
  const behind = (id: number, season?: number, episode?: number) => {
    const at = upTo.get(id);
    if (!at || season === undefined || episode === undefined) return undefined;
    return at.season * 10_000 + at.episode < season * 10_000 + episode ? `You’re on S${at.season} E${at.episode}` : undefined;
  };

  const holdContinue = (p: Progress) =>
    menu(p.title, [
      ...(isTv ? [{ text: p.position > 0 && !p.nextUp ? 'Resume' : 'Play', icon: 'play' as const, onPress: () => resume(p) }] : []),
      { text: p.type === 'tv' ? 'Open show' : 'Open', icon: p.type === 'tv' ? 'tv-outline' : 'information-circle-outline', onPress: () => router.push(`/discover/${p.type}/${p.tmdbId}`) },
      ...(p.type === 'tv' && p.season !== undefined && p.episode !== undefined
        ? [{ text: 'Episode details', icon: 'information-circle-outline' as const, onPress: () => router.push(`/discover/episode/${p.tmdbId}?s=${p.season}&e=${p.episode}`) }]
        : []),
      { text: 'Choose release', icon: 'list' as const, onPress: () => choose(requestOf(p)) },
      { text: 'Remove from Continue Watching', icon: 'trash-outline', style: 'destructive', onPress: () => (p.nextUp ? dismissNextUp(p) : clearProgress(p.type, p.tmdbId)) },
    ]);
  const logosHref = (row: Row & { kind: 'logos' }, it: LogoRowItem) =>
    row.genres
      ? genreHref(it.id)
      : row.studios
        ? `/discover/category/popular?mediaType=movie&studioId=${it.id}&studioName=${encodeURIComponent(it.name)}`
        : `/discover/category/popular?mediaType=all&providerId=${it.id}&providerName=${encodeURIComponent(it.name)}`;

  const renderRow = ({ item: row }: { item: Row }) => {
    if (row.kind === 'continue') {
      return (
        <View style={{ marginBottom: 8 }}>
          <Text style={styles.heading}>Continue Watching</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP }}>
            {cont.map((p) => (
              <HoldCard
                key={`${p.type}:${p.tmdbId}`}
                style={styles.contCard}
                onPress={() => resume(p)}
                onHold={() => holdContinue(p)}
              >
                <View>
                  <ContinuePicture type={p.type} id={p.tmdbId} poster={p.poster} />
                  <View style={styles.playBadge}>
                    <Ionicons name="play" size={16} color="#fff" />
                  </View>
                </View>
                <View style={styles.track}>
                  <View style={[styles.fill, { width: `${p.duration ? Math.min(100, (p.position / p.duration) * 100) : 0}%` }]} />
                </View>
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {p.title}
                </Text>
                <Text style={styles.cardMeta} numberOfLines={1}>
                  {continueLabel(p)}
                </Text>
              </HoldCard>
            ))}
          </ScrollView>
        </View>
      );
    }
    if (row.kind === 'recent') {
      const href = row.type === 'tv' ? '/shows' : '/movies';
      return (
        <View style={{ marginBottom: 8 }}>
          <TouchableOpacity style={styles.recentHeader} onPress={() => router.push(href)}>
            <Text style={styles.heading}>{row.type === 'tv' ? 'New Episodes in My List' : 'New Movies in My List'}</Text>
            <View style={styles.seeAll}>
              <Text style={styles.seeAllText}>All {row.type === 'tv' ? 'shows' : 'movies'}</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.brand} />
            </View>
          </TouchableOpacity>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP }}>
            {row.items.map((r) =>
              posterCard(
                r.item,
                120,
                [r.season !== undefined ? `S${r.season} E${r.episode}` : 'Out', releasedLabel(r.date)].filter(Boolean).join(' · '),
                behind(r.item.tmdbId, r.season, r.episode),
                r.season,
                r.episode
              )
            )}
          </ScrollView>
        </View>
      );
    }
    if (row.kind === 'header') {
      return (
        <View style={styles.sectionHeader}>
          <Text style={styles.heading}>{row.title}</Text>
          <Text style={styles.count}>{row.count}</Text>
        </View>
      );
    }
    if (row.kind === 'empty') return <Text style={styles.empty}>{row.text}</Text>;
    if (row.kind === 'loading') return <ActivityIndicator color={colors.brand} style={{ marginVertical: 16 }} />;
    if (row.kind === 'people')
      return (
        <View style={{ marginBottom: 8 }}>
          <Text style={[styles.heading, { marginBottom: 8 }]}>People</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP }}>
            {row.items.map((p) => (
              <TouchableOpacity key={p.id} style={{ width: 100 }} accessibilityLabel={p.name} onPress={() => router.push(`/discover/person/${p.id}`)}>
                {p.photo ? (
                  <Image source={{ uri: p.photo }} style={styles.face} contentFit="cover" recyclingKey={`person-${p.id}`} />
                ) : (
                  <View style={[styles.face, styles.posterFallback]}>
                    <Ionicons name="person" size={36} color={colors.textMuted} />
                  </View>
                )}
                <Text style={styles.faceName} numberOfLines={1}>
                  {p.name}
                </Text>
                {p.knownFor ? (
                  <Text style={styles.faceFrom} numberOfLines={1}>
                    {p.knownFor}
                  </Text>
                ) : null}
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      );
    if (row.kind === 'logos') {
      const open = (it: LogoRowItem) => router.push(logosHref(row, it) as never);
      return (
        <View style={{ marginHorizontal: -PAD, marginTop: -18 }}>
          <LogoRow title={row.title} items={row.items} onPressItem={open} logoTintColor={row.studios ? colors.textPrimary : undefined} />
        </View>
      );
    }
    if (row.kind === 'strip') {
      const href = row.href ?? (row.category ? `/discover/category/${row.category}?mediaType=all` : null);
      return (
        <View style={{ marginBottom: 8 }}>
          <TouchableOpacity style={styles.recentHeader} disabled={!href} onPress={() => href && router.push(href)}>
            <Text style={styles.heading}>
              {row.title}
              {row.count ? <Text style={styles.count}>  {row.count}</Text> : null}
            </Text>
            {href ? (
              <View style={styles.seeAll}>
                <Text style={styles.seeAllText}>See all</Text>
                <Ionicons name="chevron-forward" size={14} color={colors.brand} />
              </View>
            ) : null}
          </TouchableOpacity>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP }}>
            {row.items.map((it, i) => posterCard(it, 120, row.dates?.[i]))}
          </ScrollView>
        </View>
      );
    }
    return <View style={[{ flexDirection: 'row', gap: GAP }, only && { height: rowHeight }]}>{row.items.map((item) => posterCard(item, cardWidth))}</View>;
  };

  const ofType = useMemo(() => watch.list.filter((i) => i.type === only), [watch.list, only]);
  const genreOptions = useMemo(() => {
    const n = new Map<string, number>();
    for (const i of ofType) for (const g of titleInfo(i)?.genres ?? []) n.set(g, (n.get(g) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ofType, released.tick]);
  const decadeOptions = useMemo(
    () => [...new Set(ofType.map((i) => Math.floor(Number(i.year) / 10) * 10).filter((d) => d > 1900))].sort((a, b) => b - a),
    [ofType]
  );
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

  const statuses: { id: Status; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'new', label: 'Not started' },
    { id: 'started', label: only === 'tv' ? 'Watching' : 'In progress' },
    { id: 'watched', label: only === 'tv' ? 'All watched' : 'Watched' },
  ];

  const filterSheet = only ? (
        <Modal visible={filtersOpen} transparent animationType="slide" onRequestClose={() => setFiltersOpen(false)}>
          <Pressable style={styles.backdrop} onPress={() => setFiltersOpen(false)} />
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter {only === 'tv' ? 'TV Shows' : 'Movies'}</Text>
              <TouchableOpacity onPress={() => setFilters(NO_FILTERS)} disabled={!nFilters}>
                <Text style={[styles.sheetReset, !nFilters && { opacity: 0.4 }]}>Reset</Text>
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ gap: 18, paddingBottom: 12 }}>
              <View style={styles.group}>
                <Text style={styles.groupLabel}>WATCHED</Text>
                <View style={styles.wrap}>
                  {statuses.map((x) => (
                    <TouchableOpacity key={x.id} style={[styles.chip, filters.status === x.id && styles.chipOn]} onPress={() => setFilters({ ...filters, status: x.id })}>
                      <Text style={[styles.chipText, filters.status === x.id && styles.chipTextOn]}>{x.label}</Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity style={[styles.chip, filters.newOnly && styles.chipOn]} onPress={() => setFilters({ ...filters, newOnly: !filters.newOnly })}>
                    <Text style={[styles.chipText, filters.newOnly && styles.chipTextOn]}>{only === 'tv' ? 'New episode out' : 'Newly released'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
              {only === 'tv' ? (
                <View style={styles.group}>
                  <Text style={styles.groupLabel}>SHOW</Text>
                  <View style={styles.wrap}>
                    {(['any', 'running', 'ended'] as const).map((v) => (
                      <TouchableOpacity key={v} style={[styles.chip, filters.running === v && styles.chipOn]} onPress={() => setFilters({ ...filters, running: v })}>
                        <Text style={[styles.chipText, filters.running === v && styles.chipTextOn]}>{v === 'any' ? 'Any' : v === 'running' ? 'Still running' : 'Ended'}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ) : (
                <View style={styles.group}>
                  <Text style={styles.groupLabel}>LENGTH</Text>
                  <View style={styles.wrap}>
                    {LENGTHS.map((x) => (
                      <TouchableOpacity key={x.id} style={[styles.chip, filters.length === x.id && styles.chipOn]} onPress={() => setFilters({ ...filters, length: x.id })}>
                        <Text style={[styles.chipText, filters.length === x.id && styles.chipTextOn]}>{x.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}
              {genreOptions.length ? (
                <View style={styles.group}>
                  <Text style={styles.groupLabel}>GENRE</Text>
                  <View style={styles.wrap}>
                    {genreOptions.map((g) => (
                      <TouchableOpacity key={g} style={[styles.chip, filters.genres.includes(g) && styles.chipOn]} onPress={() => setFilters({ ...filters, genres: toggle(filters.genres, g) })}>
                        <Text style={[styles.chipText, filters.genres.includes(g) && styles.chipTextOn]}>{g}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ) : null}
              {decadeOptions.length ? (
                <View style={styles.group}>
                  <Text style={styles.groupLabel}>DECADE</Text>
                  <View style={styles.wrap}>
                    {decadeOptions.map((d) => (
                      <TouchableOpacity key={d} style={[styles.chip, filters.decades.includes(d) && styles.chipOn]} onPress={() => setFilters({ ...filters, decades: toggle(filters.decades, d) })}>
                        <Text style={[styles.chipText, filters.decades.includes(d) && styles.chipTextOn]}>{d}s</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ) : null}
            </ScrollView>
            <TouchableOpacity style={styles.done} onPress={() => setFiltersOpen(false)}>
              <Text style={styles.doneText}>Show {shown.length}</Text>
            </TouchableOpacity>
          </View>
        </Modal>
      ) : null;
  const key = (r: Row, i: number) => (r.kind === 'posters' || r.kind === 'strip' || r.kind === 'logos' ? r.key : r.kind === 'recent' ? `recent-${r.type}` : `${r.kind}-${i}`);

  if (isTv) {
    const open = (i: { type: string; tmdbId: number }) => router.push(`/discover/${i.type}/${i.tmdbId}` as never);
    const about = (i: ListItem | Progress, extra?: string): HeroTarget => ({ type: i.type, id: i.tmdbId, title: i.title, extra });
    if (only)
      return (
        <TvWall
          title={`${names[section]} in My List`}
          count={shown.length}
          chips={
            <>
              <TvChip icon="options-outline" label={nFilters ? `Filters · ${nFilters}` : 'Filters'} on={!!nFilters} onPress={() => setFiltersOpen(true)} />
              <TvChip icon="checkmark-circle" label="Released" name="Only what's released" on={outOnly} onPress={() => setOutOnly(!outOnly)} />
              <TvChip icon={SORT_ICON[sort]} label={SORT_LABEL[sort]} onPress={() => setSort(NEXT_SORT[sort])} />
            </>
          }
          letters={sort === 'title' && shown.length ? <TvLetters has={letterSet} here={letters[topRow * columns]} onLetter={jumpTo} list={list} /> : undefined}
        >
          <FlatList
            ref={list}
            data={rows}
            getItemLayout={shown.length ? (_d, index) => ({ length: rowHeight, offset: rowHeight * index, index }) : undefined}
            onScroll={(e) => setTopRow(Math.max(0, Math.floor(e.nativeEvent.contentOffset.y / rowHeight + 0.1)))}
            scrollEventThrottle={50}
            keyExtractor={key}
            renderItem={({ item: row, index }) =>
              row.kind === 'posters' ? (
                <View style={{ flexDirection: 'row', gap: CARD_GAP - 3, height: rowHeight }}>
                  {row.items.map((item, n) => {
                    const ws = watchSummary(watch, item);
                    const seasons = only === 'tv' ? titleInfo(item)?.seasons : undefined;
                    return (
                      <TvPoster
                        key={item.tmdbId}
                        item={index * columns + n}
                        title={item.title}
                        poster={item.poster}
                        sub={seasons ? `${seasons} season${seasons === 1 ? '' : 's'}` : only === 'tv' ? item.year : (ws.label ?? item.year)}
                        watched={ws.done}
                        left={ws.left}
                        progress={ws.fraction}
                        onPress={() => open(item)}
                        onHold={() => holdCard(item)}
                      />
                    );
                  })}
                </View>
              ) : (
                <TvLine text={row.kind === 'empty' ? row.text : undefined} />
              )
            }
            contentContainerStyle={{ paddingLeft: 28, paddingTop: 8, paddingBottom: 24 }}
            initialNumToRender={4}
            windowSize={7}
            showsVerticalScrollIndicator={false}
          />
          {filterSheet}
        </TvWall>
      );
    const top = rows[0];
    const first = cont[0] ? about(cont[0], continueLabel(cont[0])) : top?.kind === 'recent' ? about(top.items[0].item) : top?.kind === 'strip' ? about(top.items[0]) : null;
    const poster = (item: ListItem, more: { sub?: string; note?: string; extra?: string; season?: number; episode?: number } = {}) => {
      const ws = watchSummary(watch, item);
      return (focus: (t: HeroTarget) => void) => (
        <TvPoster
          key={`${item.type}:${item.tmdbId}`}
          title={item.title}
          lines={1}
          poster={item.poster}
          sub={more.sub ?? item.year}
          note={more.note}
          rating={more.sub ? undefined : ratings.get(`${item.type}:${item.tmdbId}`)}
          watched={!more.extra && ws.done}
          listed={!more.extra && listed.has(`${item.type}:${item.tmdbId}`)}
          onPress={() => open(item)}
          onHold={() => holdCard(item, more.season, more.episode)}
          onFocus={() => focus(about(item, more.extra))}
        />
      );
    };
    return (
      <TvHome
        rows={rows}
        keyOf={key}
        first={first}
        row={(row, focus) => {
          if (row.kind === 'continue')
            return (
              <TvRow title="Continue Watching">
                {cont.map((p) => (
                  <TvContinue key={`${p.type}:${p.tmdbId}`} p={p} onPress={() => open(p)} onHold={() => holdContinue(p)} onFocus={() => focus(about(p, continueLabel(p)))} />
                ))}
              </TvRow>
            );
          if (row.kind === 'recent')
            return (
              <TvRow title={row.type === 'tv' ? 'New Episodes in My List' : 'New Movies in My List'}>
                {row.items.map((r) => {
                  const ep = r.season !== undefined ? `S${r.season} E${r.episode}` : undefined;
                  return poster(r.item, { sub: [ep ?? 'Out', releasedLabel(r.date)].filter(Boolean).join(' · '), note: behind(r.item.tmdbId, r.season, r.episode), extra: ep ? `New: ${ep}` : 'New to watch', season: r.season, episode: r.episode })(focus);
                })}
                <SeeAll label={`All ${row.type === 'tv' ? names.shows : names.movies}`} onPress={() => router.push(row.type === 'tv' ? '/shows' : '/movies')} />
              </TvRow>
            );
          if (row.kind === 'strip') {
            const href = row.href ?? (row.category ? `/discover/category/${row.category}?mediaType=all` : null);
            return (
              <TvRow title={row.title}>
                {row.items.map((it, i) => poster(it, { sub: row.dates?.[i] })(focus))}
                {href ? <SeeAll onPress={() => router.push(href as never)} /> : null}
              </TvRow>
            );
          }
          if (row.kind === 'logos')
            return (
              <TvRow title={row.title}>
                {row.items.map((it) => (
                  <TvTile key={it.id} name={it.name} logo={it.logoUrl} icon={it.icon} tint={row.studios ? colors.textPrimary : undefined} onPress={() => router.push(logosHref(row, it) as never)} />
                ))}
              </TvRow>
            );
          return <TvLine text={row.kind === 'empty' ? row.text : undefined} />;
        }}
      />
    );
  }

  return (
    <View style={styles.screen} onLayout={(e) => setWidth((w) => e.nativeEvent.layout.width || w)}>
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackVisible: false,
          headerLeft: () => null,
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerTintColor: colors.textPrimary,
          headerTitleAlign: 'left',
          headerTitle: () => <HeaderTitle icon={SECTION_META[section].icon} tint={SECTION_META[section].tint} title={home ? names[section] : `${names[section]} in My List`} count={home ? undefined : shown.length} />,
        }}
      />
      {/* Search on top (Home also searches TMDB); filters and sort on the TV Shows / Movies pages. */}
        {home && picked ? null : <View style={styles.toolbarWrap}>
          <View style={[styles.toolbar, narrow && styles.toolbarNarrow, home && { paddingTop: 4 }]}>
            <View style={[styles.search, narrow && styles.searchNarrow]}>
              <Ionicons name="search" size={16} color={colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder={home ? 'Search movies, shows & people' : `Search ${only === 'tv' ? 'shows' : 'movies'}`}
                placeholderTextColor={colors.textMuted}
                autoCorrect={false}
                returnKeyType="search"
              />
              {query ? (
                <TouchableOpacity onPress={() => setQuery('')}>
                  <Ionicons name="close-circle" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              ) : null}
              <VoiceButton onText={(t) => setQuery(t)} />
            </View>
            {/* Search gets its own line unless there's plenty of room (phones, folding ones open or shut). */}
            {narrow && !home ? <View style={styles.lineBreak} /> : null}
            {home ? null : (
            <>
            <TouchableOpacity style={[styles.filterButton, nFilters ? styles.filterButtonOn : null]} onPress={() => setFiltersOpen(true)}>
              <Ionicons name="options-outline" size={16} color={nFilters ? '#fff' : colors.textSecondary} />
              <Text style={[styles.sortText, nFilters ? { color: '#fff' } : null]}>{nFilters ? `Filters · ${nFilters}` : 'Filters'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.filterButton, outOnly ? styles.filterButtonOn : null]}
              onPress={() => setOutOnly(!outOnly)}
              accessibilityRole="button"
              accessibilityState={{ selected: outOnly }}
              accessibilityLabel="Only what's released"
            >
              <Ionicons name="checkmark-circle" size={16} color={outOnly ? '#fff' : colors.textSecondary} />
              <Text style={[styles.sortText, outOnly ? { color: '#fff' } : null]}>Released</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sortButton} onPress={() => setSort(NEXT_SORT[sort])}>
              <Ionicons name={SORT_ICON[sort]} size={16} color={colors.textSecondary} />
              <Text style={styles.sortText}>{SORT_LABEL[sort]}</Text>
            </TouchableOpacity>
            </>
            )}
          </View>
          {nFilters ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {[
                filters.status !== 'all' ? { label: statuses.find((x) => x.id === filters.status)?.label ?? '', clear: () => setFilters({ ...filters, status: 'all' }) } : null,
                ...filters.genres.map((g) => ({ label: g, clear: () => setFilters({ ...filters, genres: toggle(filters.genres, g) }) })),
                ...filters.decades.map((d) => ({ label: `${d}s`, clear: () => setFilters({ ...filters, decades: toggle(filters.decades, d) }) })),
                filters.newOnly ? { label: 'New out', clear: () => setFilters({ ...filters, newOnly: false }) } : null,
                filters.running !== 'any' ? { label: filters.running === 'ended' ? 'Ended' : 'Still running', clear: () => setFilters({ ...filters, running: 'any' }) } : null,
                filters.length !== 'any' ? { label: LENGTHS.find((x) => x.id === filters.length)?.label ?? '', clear: () => setFilters({ ...filters, length: 'any' }) } : null,
              ]
                .filter((x): x is { label: string; clear: () => void } => !!x)
                .map((x) => (
                  <TouchableOpacity key={x.label} style={[styles.chip, styles.chipOn, styles.activeChip]} onPress={x.clear}>
                    <Text style={[styles.chipText, styles.chipTextOn]}>{x.label}</Text>
                    <Ionicons name="close" size={13} color="#fff" />
                  </TouchableOpacity>
                ))}
              <TouchableOpacity style={styles.chip} onPress={() => setFilters(NO_FILTERS)}>
                <Text style={styles.chipText}>Clear all</Text>
              </TouchableOpacity>
            </ScrollView>
          ) : null}
        </View>}
      {filterSheet}
      <View style={{ flex: 1 }} onLayout={(e) => setListHeight((h) => e.nativeEvent.layout.height || h)}>
      {width ? (
        <FlatList
          ref={list}
          data={rows}
          getItemLayout={only && shown.length ? (_d, index) => ({ length: rowHeight, offset: rowHeight * index, index }) : undefined}
          onScroll={only ? (e) => setTopRow(Math.max(0, Math.floor(e.nativeEvent.contentOffset.y / rowHeight + 0.1))) : undefined}
          scrollEventThrottle={50}
          keyExtractor={key}
          renderItem={renderRow}
          contentContainerStyle={{ paddingHorizontal: PAD, paddingTop: only ? 0 : 4, gap: only ? 0 : GAP + 4, paddingBottom: tabBarClearance + 24 }}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={8}
          windowSize={7}
          showsVerticalScrollIndicator={!strip}
        />
      ) : null}
      {strip && shown.length ? <LetterStrip letters={letterSet} here={letters[topRow * columns]} bottom={tabBarClearance} onLetter={jumpTo} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  toolbarWrap: { gap: 10, paddingBottom: 10 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: PAD },
  toolbarNarrow: { flexWrap: 'wrap', rowGap: 10 },
  searchNarrow: { flexBasis: '100%', maxWidth: '100%', minHeight: 40 },
  lineBreak: { flexBasis: '100%', height: 0 },
  chips: { gap: 8, paddingHorizontal: PAD },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surfaceAlt, borderRadius: 10, paddingHorizontal: 10 },
  // 16+ so iOS Safari doesn't zoom in on focus.
  face: { width: 100, height: 100, borderRadius: 50, backgroundColor: colors.surfaceAlt },
  faceName: { color: colors.textPrimary, fontSize: 13, fontWeight: '600', textAlign: 'center', marginTop: 6 },
  faceFrom: { color: colors.textMuted, fontSize: 11, textAlign: 'center' },
  searchInput: { flex: 1, color: colors.textPrimary, fontSize: 16, paddingVertical: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  chipOn: { backgroundColor: colors.brand },
  chipText: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  chipTextOn: { color: '#fff' },
  activeChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  filterButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  filterButtonOn: { backgroundColor: colors.brand },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 18, paddingBottom: 28, maxHeight: '80%', width: '100%', maxWidth: 640, alignSelf: 'center' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  sheetTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  sheetReset: { color: colors.brand, fontSize: 14, fontWeight: '700' },
  group: { gap: 8 },
  groupLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  done: { backgroundColor: colors.brand, borderRadius: 12, paddingVertical: 13, alignItems: 'center', marginTop: 8 },
  doneText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  sortButton: { flexDirection: 'row', alignItems: 'center', gap: 5, padding: 6 },
  sortText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  recentHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  seeAllText: { color: colors.brand, fontSize: 13, fontWeight: '700' },
  sectionHeader: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 6 },
  heading: { color: colors.textPrimary, fontSize: 18, fontWeight: '800', marginBottom: 10 },
  count: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  empty: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  contCard: { width: 200 },
  contPoster: { width: 200, height: 112, borderRadius: 10, backgroundColor: colors.surfaceAlt },
  playBadge: { position: 'absolute', right: 8, bottom: 8, backgroundColor: colors.brand, borderRadius: 14, padding: 6 },
  track: { height: 3, borderRadius: 2, backgroundColor: colors.surfaceAlt, overflow: 'hidden', marginTop: 6 },
  fill: { height: 3, backgroundColor: colors.brand },
  poster: { borderRadius: 10, backgroundColor: colors.surfaceAlt },
  watchedOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  watchedCircle: { backgroundColor: colors.success, borderRadius: 999, padding: 8 },
  left: { position: 'absolute', top: 0, right: 0, minWidth: 26, paddingHorizontal: 7, paddingVertical: 4, borderBottomLeftRadius: 8, backgroundColor: `${colors.background}d1`, alignItems: 'center' },
  leftText: { color: '#fff', fontSize: 12, lineHeight: 15, fontWeight: '700' },
  posterTrack: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 5, backgroundColor: 'rgba(0,0,0,0.6)' },
  posterFill: { height: 5, backgroundColor: colors.brand },
  posterFallback: { alignItems: 'center', justifyContent: 'center', padding: 8 },
  fallbackText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  cardTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: '600', marginTop: 6 },
  cardMeta: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  cardNote: { color: colors.brand, fontSize: 11, fontWeight: '600', marginTop: 1 },
});
