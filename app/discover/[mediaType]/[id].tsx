import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ImageBackground, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  extractCrewCredits,
  extractKeywords,
  extractMovieReleaseInfo,
  normalizeAggregateCredits,
  originalLanguageName,
  tmdbApi,
  tmdbImageUrl,
  TmdbMovie,
  TmdbMovieDetail,
  TmdbTv,
  TmdbEpisode,
  TmdbTvDetail,
  TmdbWatchProvidersRegion,
} from '../../../src/api/tmdb';
import { HoldCard } from '../../../src/components/HoldCard';
import { ActionSheet, ActionSheetOption } from '../../../src/components/ActionSheet';
import { CollectionBanner } from '../../../src/components/CollectionBanner';
import { CastCrewSection } from '../../../src/components/CastCrewSection';
import { DiscoverCardItem, DiscoverRow } from '../../../src/components/DiscoverRow';
import { DownloadButton, downloadOptions, useDownloader } from '../../../src/components/DownloadButton';
import { KeepMenu } from '../../../src/components/KeepMenu';
import { ServerNote } from '../../../src/components/ServerNote';
import { PageButton } from '../../../src/components/PageButton';
import { ReleaseTriptych } from '../../../src/components/ReleaseTriptych';
import { Reviews } from '../../../src/components/Reviews';
import { StreamingProviders, streamingProviders } from '../../../src/components/StreamingProviders';
import { TagList } from '../../../src/components/TagList';
import { TitleScores } from '../../../src/components/TitleScores';
import { useProfiles } from '../../../src/context/ProfilesContext';
import { useServers } from '../../../src/context/ServersContext';
import { alert } from '../../../src/lib/alert';
import { cinemaNotice, contentRating } from '../../../src/lib/cinema';
import { formatDate, formatMoney } from '../../../src/lib/format';
import { useCollection } from '../../../src/lib/franchises';
import { goesWithout, onlyList } from '../../../src/lib/profiles';
import { itemText, keepText, seasonSaved, serverNote, useKeep } from '../../../src/lib/keep';
import { airedIn, isOut, nextUp } from '../../../src/lib/nextUp';
import { enterFullscreen } from '../../../src/lib/fullscreen';
import { getReviews, getScores, Review, Scores } from '../../../src/lib/ratings';
import { PlayRequest, setPlayRequest } from '../../../src/lib/playSession';
import { FALLBACK_WATCH_REGION, getDefaultRegion } from '../../../src/lib/preferences';
import { hideFromKids, useCanHide } from '../../../src/lib/hideTitles';
import { addForOthers } from '../../../src/lib/othersLists';
import { useListAccess } from '../../../src/lib/statsAccess';
import { formatRemaining, inList, markAllWatched, markWatched, progressKey, toggleList, unmarkSeasons, useWatchState } from '../../../src/lib/watchState';
import { downloadText, useDownloads } from '../../../src/lib/webDownloads';
import { useTabBarClearance } from '../../../src/lib/tabBarClearance';
import { colors, overEdges } from '../../../src/theme/colors';
import { isTv, tvRow } from '../../../src/tv/tv';
import { runtimeText, seasonsText, SIDE, TvButton, TvPoster, TvRow } from '../../../src/tv/TvParts';
import { TvActions, TvDetails, TvEpisodes, TvHead, TvPage, TvPeople, TvSeasons, TvServices, TvStory } from '../../../src/tv/TvTitle';

// The detail page for a movie or show, reached from every Discover row,
// search, category grid and person filmography. TMDB data plus the play
// controls: Play (the best release for this device) / Resume, Choose release,
// My List - and for shows, the season picker and episode list. One route
// handles both media types via the `mediaType` param.
type MediaType = 'movie' | 'tv';

function InfoRow({ icon, label, value }: { icon: keyof typeof Ionicons.glyphMap; label: string; value?: string | number }) {
  if (value === undefined || value === null || value === '') return null;
  return (
    <View style={styles.infoRow}>
      <Ionicons name={icon} size={16} color={colors.brand} style={styles.infoIcon} />
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

export default function DiscoverDetailScreen() {
  const tabBarClearance = useTabBarClearance();
  const { mediaType, id, season: asked } = useLocalSearchParams<{ mediaType: MediaType; id: string; season?: string }>();
  const { servers } = useServers();
  const tmdbConfig = servers.tmdb;
  const rated = !!servers.mdblist || !!servers.omdb;
  const tmdbId = Number(id);

  const [detail, setDetail] = useState<TmdbMovieDetail | TmdbTvDetail | null>(null);
  const [problem, setProblem] = useState('');
  const [recommendations, setRecommendations] = useState<(TmdbMovie | TmdbTv)[]>([]);
  const [watchProviders, setWatchProviders] = useState<Record<string, TmdbWatchProvidersRegion> | null>(null);
  const [region, setRegion] = useState(FALLBACK_WATCH_REGION);

  const [tvdbId, setTvdbId] = useState<number | null>(null);
  const [tvImdbId, setTvImdbId] = useState<string | null>(null);
  const [scores, setScores] = useState<Scores | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [season, setSeason] = useState<number | null>(/^\d+$/.test(asked ?? '') ? Number(asked) : null); // an episode's page and Franchises open a show at one season
  const [episodes, setEpisodes] = useState<TmdbEpisode[] | null>(null);
  const [menu, setMenu] = useState<{ title: string; options: ActionSheetOption[] } | null>(null);
  const [keepOpen, setKeepOpen] = useState(false);
  /** TV: the episode the remote is on, whose story shows at the top. */
  const [storyOf, setStoryOf] = useState<number | null>(null);
  const [keepOne, setKeepOne] = useState<{ season: number; episode: number } | null>(null);
  const [marking, setMarking] = useState(false);
  const { activeProfileId, activeProfile, loading: profilesLoading } = useProfiles();
  const keep = useKeep(tmdbId ? `${mediaType}:${tmdbId}` : null);
  const films = useDownloads(mediaType, tmdbId, activeProfileId);
  const downloader = useDownloader();
  const saved = new Set(keep.info?.title?.items.filter((i) => i.state === 'ready').map((i) => `${i.season}:${i.episode}`));
  const profileNow = useRef(activeProfileId);
  profileNow.current = activeProfileId;
  const watch = useWatchState(activeProfileId);
  const forOthers = useListAccess();
  const canHide = useCanHide();
  // Kids profiles without Franchises don't get this either: it opens the same page.
  const collection = useCollection(detail && 'belongs_to_collection' in detail && !goesWithout(activeProfile).includes('franchises') ? detail.belongs_to_collection?.id : null);

  // Loads the TMDB detail payload (movie or TV depending on `mediaType`)
  // plus its "More Like This" recommendations, independently - a
  // recommendations failure shouldn't block the main detail content.
  useFocusEffect(
    useCallback(() => {
      if (!tmdbConfig || !tmdbId) return;
      const fetchDetail = mediaType === 'movie' ? tmdbApi.movieDetail(tmdbConfig, tmdbId) : tmdbApi.tvDetail(tmdbConfig, tmdbId);
      fetchDetail
        .then((d) => {
          setDetail(d);
          setProblem('');
        })
        .catch((e) => setProblem(e instanceof Error ? e.message : 'Couldn’t load this title.'));

      const fetchRecs = mediaType === 'movie' ? tmdbApi.movieRecommendations(tmdbConfig, tmdbId) : tmdbApi.tvRecommendations(tmdbConfig, tmdbId);
      fetchRecs
        .then((r) => setRecommendations(r.results))
        .catch(() => setRecommendations([]));

      const fetchProviders =
        mediaType === 'movie' ? tmdbApi.movieWatchProviders(tmdbConfig, tmdbId) : tmdbApi.tvWatchProviders(tmdbConfig, tmdbId);
      fetchProviders.then(setWatchProviders).catch(() => setWatchProviders(null));
    }, [tmdbConfig, tmdbId, mediaType])
  );

  useEffect(() => {
    getDefaultRegion().then(setRegion).catch((e) => console.error('Failed to load default region', e));
  }, []);

  // TV: TheTVDB/IMDb ids (indexers search by them) - movies carry imdb_id in their detail.
  useEffect(() => {
    if (mediaType !== 'tv' || !tmdbConfig || !tmdbId) return;
    tmdbApi
      .tvExternalIds(tmdbConfig, tmdbId)
      .then((ids) => {
        setTvdbId(ids.tvdb_id ?? null);
        setTvImdbId(ids.imdb_id ?? null);
      })
      .catch(() => {});
  }, [mediaType, tmdbConfig, tmdbId]);

  // The season shown in the episode list: where you're up to, else the first real season.
  const tvSeasons = mediaType === 'tv' ? (detail as TmdbTvDetail | null)?.seasons : undefined;
  const upNext = mediaType === 'tv' ? nextUp(tmdbId, tvSeasons, watch.progress) : null;
  useEffect(() => {
    if (season === null && upNext && tvSeasons) setSeason(upNext.season);
  }, [season, upNext, tvSeasons]);
  useEffect(() => {
    if (mediaType !== 'tv' || !tmdbConfig || season === null) return;
    setEpisodes(null);
    let gone = false; // another season picked meanwhile
    tmdbApi
      .tvSeason(tmdbConfig, tmdbId, season)
      .then((s) => !gone && setEpisodes(s.episodes))
      .catch(() => !gone && setEpisodes([]));
    return () => {
      gone = true;
    };
  }, [mediaType, tmdbConfig, tmdbId, season]);

  // Asked for a season: straight to its episodes, once they're there to go to.
  const scroller = useRef<ScrollView>(null);
  const jump = useRef({ y: 0, left: asked !== undefined });
  const jumpDown = () => {
    if (!jump.current.left || !episodes || !jump.current.y) return;
    jump.current.left = false;
    setTimeout(() => scroller.current?.scrollTo({ y: jump.current.y - 12, animated: false }), 30);
  };
  useEffect(jumpDown, [episodes]);

  // Its scores. A show's IMDb id comes from a lookup of its own (above): asked again once that's in.
  const imdb = mediaType === 'movie' ? (detail as TmdbMovieDetail | null)?.imdb_id : tvImdbId;
  const loaded = !!detail;
  useEffect(() => {
    if (!rated || !loaded) return;
    let live = true;
    getScores(activeProfileId, mediaType, tmdbId, imdb ?? undefined).then(
      (s) => live && setScores(s),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [rated, loaded, activeProfileId, mediaType, tmdbId, imdb]);
  // Anyone can write these, so not for a kids profile.
  const grown = !profilesLoading && !activeProfile.kids;
  useEffect(() => {
    if (!tmdbConfig || !tmdbId || !grown) return;
    let live = true;
    getReviews(tmdbConfig, mediaType, tmdbId).then(
      (r) => live && setReviews(r),
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [tmdbConfig, mediaType, tmdbId, grown]);

  if (!tmdbConfig) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={styles.emptyText}>TMDB isn&apos;t connected.</Text>
      </SafeAreaView>
    );
  }

  if (!detail) {
    return (
      <SafeAreaView style={styles.center}>
        {problem ? (
          <>
            <Text style={styles.emptyText}>{problem}</Text>
            <TouchableOpacity style={styles.seasonChip} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
              <Text style={styles.seasonChipText}>Back</Text>
            </TouchableOpacity>
          </>
        ) : (
          <ActivityIndicator color={colors.brand} />
        )}
      </SafeAreaView>
    );
  }

  // Everything below derives display values from the TMDB `detail` payload,
  // branching per media type since `TmdbMovieDetail`/`TmdbTvDetail` don't
  // share field names for most of these (title/name, runtime/episode_run_time,
  // release_date/first_air_date, etc).
  const title = mediaType === 'movie' ? (detail as TmdbMovieDetail).title : (detail as TmdbTvDetail).name;
  const imdbId = mediaType === 'movie' ? (detail as TmdbMovieDetail).imdb_id ?? undefined : tvImdbId ?? undefined;
  const dateStr = mediaType === 'movie' ? (detail as TmdbMovieDetail).release_date : (detail as TmdbTvDetail).first_air_date;
  const year = dateStr ? dateStr.slice(0, 4) : undefined;
  const runtime =
    mediaType === 'movie'
      ? (detail as TmdbMovieDetail).runtime
      : (detail as TmdbTvDetail).episode_run_time?.[0];
  const genres = detail.genres?.map((g) => g.name).join(' · ');
  const poster = tmdbImageUrl(detail.poster_path, 'w342');
  const backdrop = tmdbImageUrl(detail.backdrop_path, 'w780');

  const studio = detail.production_companies?.[0]?.name;
  const productionCountry = detail.production_countries?.[0]?.name;
  const budget = 'budget' in detail ? formatMoney(detail.budget) : null;
  const boxOffice = 'revenue' in detail ? formatMoney(detail.revenue) : null;
  const originalLanguage = originalLanguageName(detail);
  const tags = extractKeywords(detail).map((k) => k.name);
  const movieReleases = mediaType === 'movie' ? extractMovieReleaseInfo((detail as TmdbMovieDetail).release_dates) : null;
  const notice = cinemaNotice(detail as TmdbMovieDetail | TmdbTvDetail, mediaType, region, streamingProviders(watchProviders?.[region]).length > 0);
  const tvDetail = mediaType === 'tv' ? (detail as TmdbTvDetail) : null;
  const credits =
    mediaType === 'movie' ? (detail as TmdbMovieDetail).credits ?? null : normalizeAggregateCredits(tvDetail?.aggregate_credits);
  const posterUrl = tmdbImageUrl(detail.poster_path, 'w780');
  const base: PlayRequest = {
    type: mediaType,
    tmdbId,
    title,
    poster: posterUrl,
    year: year ? Number(year) : undefined,
    imdbId,
    tvdbId: tvdbId ?? undefined,
    runtimeMinutes: runtime ?? undefined,
  };
  const go = (req: PlayRequest, choose = false) => {
    setPlayRequest(req);
    if (!choose) enterFullscreen();
    router.push(choose ? '/releases' : '/player');
  };
  const episodeRequest = (s: number, e: number, ep?: TmdbEpisode): PlayRequest => {
    const p = watch.progress[progressKey('tv', tmdbId, s, e)];
    return {
      ...base,
      season: s,
      episode: e,
      episodeTitle: ep?.name,
      runtimeMinutes: ep?.runtime ?? base.runtimeMinutes,
      startAt: p && !p.watched ? p.position : 0,
      release: p && !p.watched ? p.release : undefined,
    };
  };
  const movieProgress = mediaType === 'movie' ? watch.progress[progressKey('movie', tmdbId)] : undefined;
  const listed = inList(mediaType, tmdbId);
  const playLabel =
    mediaType === 'movie'
      ? movieProgress && !movieProgress.watched
        ? `Resume · ${formatRemaining(movieProgress)}`
        : 'Play'
      : `${upNext!.label} S${upNext!.season} E${upNext!.episode}`;
  const chooseMain = () => (mediaType === 'movie' ? go(base, true) : go(episodeRequest(upNext!.season, upNext!.episode), true));
  const mainRequest = (): PlayRequest =>
    mediaType === 'movie'
      ? { ...base, ...(movieProgress && !movieProgress.watched ? { startAt: movieProgress.position, release: movieProgress.release } : {}) }
      : episodeRequest(upNext!.season, upNext!.episode, episodes?.find((e) => e.season_number === upNext!.season && e.episode_number === upNext!.episode));
  const playMain = () => go(mainRequest());
  const realSeasons = (tvSeasons ?? []).filter((s) => s.episode_count > 0).sort((a, b) => (a.season_number || 999) - (b.season_number || 999));
  // Mark a season, or everything that's out, watched or not.
  type Season = (typeof realSeasons)[number];
  const lastOut = tvDetail?.last_episode_to_air;
  const seenBySeason = new Map<number, number>();
  if (mediaType === 'tv') for (const p of Object.values(watch.progress)) if (p.type === 'tv' && p.tmdbId === tmdbId && p.watched) seenBySeason.set(p.season ?? -1, (seenBySeason.get(p.season ?? -1) ?? 0) + 1);
  const airedOf = (s: Season) => airedIn(s, lastOut);
  const seenOf = (s: Season) => seenBySeason.get(s.season_number) ?? 0;
  const allSeen = (s: Season) => airedOf(s) > 0 && seenOf(s) >= airedOf(s);
  const outSeasons = realSeasons.filter((s) => s.season_number > 0 && airedOf(s) > 0);
  const seriesSeen = outSeasons.length > 0 && outSeasons.every(allSeen);
  const seasonName = (s: Season) => (s.season_number === 0 ? 'Specials' : `Season ${s.season_number}`);
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
  const markSeasons = async (list: Season[]) => {
    const profile = activeProfileId;
    const today = new Date().toISOString().slice(0, 10);
    const tv = { tmdbId, type: 'tv' as const, title, poster: posterUrl, imdbId, tvdbId: tvdbId ?? undefined, year: base.year };
    const found: Parameters<typeof markAllWatched>[0][] = [];
    setMarking(true);
    try {
      // The real episode numbers and names, six seasons at a time.
      for (let i = 0; i < list.length; i += 6) {
        found.push(
          ...(await Promise.all(
            list.slice(i, i + 6).map(async (s) => {
              const eps = await tmdbApi.tvSeason(tmdbConfig, tmdbId, s.season_number).then((x) => x.episodes, () => []);
              if (!eps.length) return Array.from({ length: airedOf(s) }, (_, n) => ({ ...tv, season: s.season_number, episode: n + 1 }));
              return eps
                .filter((e) => isOut(e, lastOut, today))
                .sort((a, b) => a.episode_number - b.episode_number)
                .map((e) => ({ ...tv, season: e.season_number, episode: e.episode_number, episodeTitle: e.name, runtimeMinutes: e.runtime ?? undefined }));
            })
          ))
        );
      }
      // Someone else is watching now: this isn't theirs.
      if (profileNow.current === profile) markAllWatched(found.flat());
    } finally {
      setMarking(false);
    }
  };
  const unmark = (list: Season[]) =>
    alert(`Mark ${list.length === 1 ? seasonName(list[0]) : 'the whole series'} unwatched?`, `This forgets that you watched ${count(list.reduce((n, s) => n + seenOf(s), 0), 'episode')}, and when.`, [
      { text: 'Mark unwatched', style: 'destructive', onPress: () => unmarkSeasons(tmdbId, list.map((s) => s.season_number)) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  const canKeep = !!keep.info?.canChange && !activeProfile.kids;
  /** `then` opens a keep menu, once there's somewhere to keep things. */
  const keepable = (then: () => void) =>
    keep.info?.driveReady === false
      ? alert('No media folder yet', 'The server can’t write to your media folder. Add it to docker-compose.yml first: the README says how, under Keeping things on the server.')
      : void setTimeout(then, 250);
  const toOthers: ActionSheetOption = { label: 'Add to someone else’s list', detail: 'Puts it in their My List', icon: 'person-add-outline', onPress: () => void addForOthers(activeProfileId, { tmdbId, type: mediaType, title, poster: posterUrl, year }, servers.tmdb) };
  // Holding My List: yours, or someone else's.
  const openLists = () =>
    setMenu({ title, options: [{ label: listed ? 'Remove from My List' : 'Add to My List', icon: listed ? 'checkmark' : 'add', onPress: () => toggleList({ tmdbId, type: mediaType, title, poster: posterUrl, year }) }, toOthers] });
  // What isn't needed often enough for a button of its own.
  const openMore = () => {
    const kept = keep.info?.title;
    const options: ActionSheetOption[] = [];
    if (canKeep)
      options.push({
        label: kept ? 'Kept on the server' : 'Keep on server',
        detail: kept ? keepText(kept) : 'Saves it to your drive, so it’s there even if Usenet loses it',
        icon: 'server-outline',
        tint: kept?.ready ? colors.success : undefined,
        onPress: () => keepable(() => setKeepOpen(true)),
      });
    if (forOthers) options.push(toOthers);
    if (canHide) options.push({ label: 'Hide from kids', detail: 'They won’t see it anywhere', icon: 'eye-off-outline', onPress: () => void hideFromKids({ tmdbId, type: mediaType, title, poster: posterUrl, year }) });
    // Elsewhere, from the poster itself. Once the menu has closed, so that Back comes to this button.
    if (isTv && poster) options.push({ label: 'Posters', icon: 'image-outline', onPress: () => void setTimeout(() => router.push({ pathname: '/gallery', params: { mediaType, tmdbId: String(tmdbId), fallbackPosterUrl: poster } }), 250) });
    setMenu({ title, options });
  };
  const openWatched = (which: number | null = season) => {
    const s = realSeasons.find((x) => x.season_number === which);
    const options: ActionSheetOption[] = [];
    if (s && airedOf(s) > 0 && !allSeen(s))
      options.push({ label: `Mark ${seasonName(s)} watched`, detail: count(airedOf(s), 'episode') + (airedOf(s) < s.episode_count ? ' out so far' : ''), icon: 'eye', onPress: () => void markSeasons([s]) });
    if (s && seenOf(s)) options.push({ label: `Mark ${seasonName(s)} unwatched`, detail: `${seenOf(s)} watched`, icon: 'eye-outline', onPress: () => unmark([s]) });
    if (outSeasons.length && !seriesSeen)
      options.push({
        label: 'Mark whole series watched',
        detail: `${count(outSeasons.length, 'season')}, ${count(outSeasons.reduce((n, x) => n + airedOf(x), 0), 'episode')}`,
        icon: 'eye',
        onPress: () => void markSeasons(outSeasons),
      });
    const seen = realSeasons.reduce((n, x) => n + seenOf(x), 0);
    if (seen) options.push({ label: 'Mark whole series unwatched', detail: `${seen} watched`, icon: 'eye-outline', onPress: () => unmark(realSeasons) });
    setMenu({ title, options });
  };
  // To download: the season showing, as far as it's out.
  const episodeFilm = (e: TmdbEpisode) => ({ request: { ...episodeRequest(e.season_number, e.episode_number, e), release: undefined, startAt: undefined }, image: tmdbImageUrl(e.still_path ?? undefined, 'w342') ?? poster, airDate: e.air_date });
  const seasonNow = realSeasons.find((x) => x.season_number === season);
  const seasonOut = (episodes ?? []).filter((e) => e.season_number === season && isOut(e, lastOut, new Date().toISOString().slice(0, 10)));
  const recommendationItems: DiscoverCardItem[] = recommendations.map((r) => ({
    id: r.id,
    title: mediaType === 'movie' ? (r as TmdbMovie).title : (r as TmdbTv).name,
    posterUrl: tmdbImageUrl(r.poster_path),
    rating: r.vote_average,
  }));

  const openEpisodePage = (ep: TmdbEpisode) => router.push(`/discover/episode/${tmdbId}?s=${ep.season_number}&e=${ep.episode_number}`);
  const episodeMenu = (ep: TmdbEpisode) => {
    const p = watch.progress[progressKey('tv', tmdbId, ep.season_number, ep.episode_number)];
    const aired = !ep.air_date || ep.air_date <= new Date().toISOString().slice(0, 10);
    const film = films.get(`${ep.season_number}:${ep.episode_number}`);
    const keptItem = keep.info?.title?.items.find((i) => i.season === ep.season_number && i.episode === ep.episode_number);
    setMenu({
      title: `S${ep.season_number} E${ep.episode_number} · ${ep.name}`,
      options: [
        { label: 'Episode details', icon: 'information-circle-outline', onPress: () => openEpisodePage(ep) },
        ...(p && !p.watched && p.position ? [{ label: 'Start over', icon: 'refresh' as const, onPress: () => go({ ...episodeRequest(ep.season_number, ep.episode_number, ep), startAt: 0 }) }] : []),
        { label: 'Choose release', icon: 'list', onPress: () => go(episodeRequest(ep.season_number, ep.episode_number, ep), true) },
        {
          label: p?.watched ? 'Mark unwatched' : 'Mark watched',
          icon: p?.watched ? 'eye-off-outline' : 'eye-outline',
          onPress: () =>
            markWatched(
              { tmdbId, type: 'tv', title, poster: posterUrl, season: ep.season_number, episode: ep.episode_number, episodeTitle: ep.name },
              !p?.watched
            ),
        },
        ...(film ? downloadOptions(film) : aired && !isTv ? [{ label: 'Download', detail: 'To watch without internet', icon: 'arrow-down-circle-outline' as const, onPress: () => void setTimeout(() => downloader.ask(`S${ep.season_number} E${ep.episode_number}`, () => [episodeFilm(ep)], ep.runtime ?? 0), 250) }] : []),
        ...(canKeep && (aired || keep.info?.title) ? [{ label: 'Keep on server', detail: keptItem ? itemText(keptItem) : 'Saves this episode to your drive', icon: 'server-outline' as const, tint: keptItem?.state === 'ready' ? colors.success : undefined, onPress: () => keepable(() => setKeepOne({ season: ep.season_number, episode: ep.episode_number })) }] : []),
      ],
    });
  };
  const sheets = (
    <>
      {downloader.sheet}
      {canKeep && keepOne ? <KeepMenu open onClose={() => setKeepOne(null)} info={keep.info!} titleKey={`tv:${tmdbId}`} title={title} year={Number(year) || undefined} poster={detail.poster_path ?? undefined} season={keepOne.season} episode={keepOne.episode} onChange={() => void keep.load()} /> : null}
      {canKeep ? <KeepMenu open={keepOpen} onClose={() => setKeepOpen(false)} info={keep.info!} titleKey={`${mediaType}:${tmdbId}`} title={title} year={Number(year) || undefined} poster={detail.poster_path ?? undefined} season={season} onChange={() => void keep.load()} /> : null}
      <ActionSheet visible={!!menu} title={menu?.title ?? ''} options={menu?.options ?? []} onClose={() => setMenu(null)} />
    </>
  );
  const age = contentRating(detail as TmdbMovieDetail | TmdbTvDetail, region);

  if (isTv) {
    const film = mediaType === 'movie';
    const seasonCount = tvDetail?.number_of_seasons;
    const today = new Date().toISOString().slice(0, 10);
    const story = !film && storyOf ? episodes?.find((e) => e.id === storyOf) : undefined;
    const upTo = upNext && season === upNext.season ? (episodes?.findIndex((e) => e.episode_number === upNext.episode) ?? 0) : 0;
    return (
      <>
        <TvPage
          art={detail.backdrop_path}
          top={film ? 44 : 24}
          below={
            <>
              {realSeasons.length ? (
                <>
                  <TvSeasons seasons={realSeasons} on={season} name={seasonName} done={allSeen} saved={(s) => seasonSaved(keep.info?.title, s.season_number)} onPick={setSeason} onHold={(n) => (setSeason(n), openWatched(n))} />
                  <TvEpisodes
                    at={upTo}
                    episodes={
                      episodes &&
                      episodes.map((ep) => {
                        const p = watch.progress[progressKey('tv', tmdbId, ep.season_number, ep.episode_number)];
                        const aired = !ep.air_date || ep.air_date <= today;
                        return {
                          key: String(ep.id),
                          title: `${ep.episode_number}. ${ep.name}`,
                          sub: [ep.air_date ? `${aired ? '' : 'Airs '}${formatDate(ep.air_date)}` : null, ep.runtime ? `${ep.runtime}m` : null].filter(Boolean).join(' · '),
                          still: tmdbImageUrl(ep.still_path ?? undefined, 'w342'),
                          aired,
                          watched: !!p?.watched,
                          saved: saved.has(`${ep.season_number}:${ep.episode_number}`),
                          progress: p && !p.watched && p.duration ? p.position / p.duration : undefined,
                          onPress: () => (aired ? go(episodeRequest(ep.season_number, ep.episode_number, ep)) : openEpisodePage(ep)),
                          onHold: () => episodeMenu(ep),
                          onFocus: () => setStoryOf(ep.id),
                        };
                      })
                    }
                  />
                </>
              ) : null}
              <View style={{ height: 10 }} />
              {credits ? <TvPeople cast={credits.cast} directors={extractCrewCredits(credits.crew, ['Director'])} writers={extractCrewCredits(credits.crew, ['Writer', 'Screenplay', 'Story', 'Teleplay'])} /> : null}
              {collection.f ? <CollectionBanner f={collection.f} watch={watch} /> : null}
              <TvDetails
                tags={tags}
                credit={scores?.mdblist ? 'Ratings data via MDBList' : null}
                panels={[
                  film
                    ? {
                        title: 'Release dates',
                        facts: [
                          ['film-outline', 'In cinemas', formatDate(movieReleases?.theatrical)],
                          ['cloud-outline', 'Digital', formatDate(movieReleases?.digital)],
                          ['disc-outline', 'Disc', formatDate(movieReleases?.physical)],
                        ],
                      }
                    : {
                        title: 'On air',
                        facts: [
                          ['calendar-outline', 'First aired', formatDate(tvDetail?.first_air_date)],
                          ['tv-outline', /^(Ended|Canceled)$/.test(detail.status ?? '') ? 'Last aired' : 'Latest episode', formatDate(tvDetail?.last_air_date)],
                          ['information-circle-outline', 'Status', detail.status],
                        ],
                      },
                  {
                    title: 'About',
                    facts: [
                      ['business-outline', 'Studio', studio === tvDetail?.networks?.[0]?.name ? null : studio],
                      ['globe-outline', 'Language', originalLanguage],
                      ['flag-outline', 'Country', productionCountry],
                      ['cash-outline', 'Budget', budget],
                      ['ticket-outline', 'Box office', boxOffice],
                      // A film that's out says so with its dates.
                      ['information-circle-outline', 'Status', film && detail.status !== 'Released' ? detail.status : null],
                    ],
                  },
                ]}
              />
              {grown && reviews.length ? <View {...tvRow} style={{ marginHorizontal: SIDE - 16, marginBottom: 14 }}><Reviews reviews={reviews} /></View> : null}
              {recommendationItems.length ? (
                <TvRow title="More Like This">
                  {recommendationItems.map((r) => (
                    <TvPoster key={r.id} title={r.title} poster={r.posterUrl} rating={r.rating} listed={inList(mediaType, r.id)} onPress={() => router.push(`/discover/${mediaType}/${r.id}`)} />
                  ))}
                </TvRow>
              ) : null}
            </>
          }
        >
          <TvHead
            config={tmdbConfig}
            type={mediaType}
            id={tmdbId}
            title={title}
            small={!film}
            genres={detail.genres?.map((g) => g.name).join('  /  ')}
            scores={
              <TitleScores config={tmdbConfig} type={mediaType} tmdbId={tmdbId} imdbId={imdbId} title={title} age={age} region={region} scores={scores} tmdb={detail.vote_average || undefined} kids={!grown} before={year} between={[film ? (runtime ? runtimeText(runtime) : null) : seasonCount ? seasonsText(seasonCount) : null, tvDetail?.networks?.[0]?.name].filter(Boolean).join('  ·  ') || null} />
            }
          />
          <TvStory key={film ? 'film' : 'show'} title={story ? story.name : title} text={story?.overview || detail.overview} lines={film ? 4 : 3} small={!film} />
          {notice ? (
            <Text style={{ color: colors.accent, fontSize: 14, lineHeight: 19, fontWeight: '700', marginTop: 10, maxWidth: 514 }}>
              {notice.title}
              <Text style={{ color: colors.textPrimary, fontWeight: '400' }}>{`  ${notice.detail}`}</Text>
            </Text>
          ) : null}
          {!activeProfile.kids && keep.info?.title ? (
            <View style={{ maxWidth: 420, marginTop: 10 }}>
              <ServerNote note={serverNote(keep.info.title)} onPress={canKeep ? () => keepable(() => setKeepOpen(true)) : undefined} />
            </View>
          ) : null}
          <TvActions>
            <TvButton primary icon="play" label={playLabel} onPress={playMain} onHold={() => setMenu({ title, options: [{ label: 'Choose release', icon: 'list', onPress: chooseMain }] })} />
            {mainRequest().startAt ? <TvButton icon="refresh" label="Start over" onPress={() => go({ ...mainRequest(), startAt: 0 })} /> : null}
            {activeProfile.kids ? null : <TvButton icon="list" label="Choose release" onPress={chooseMain} />}
            {onlyList(activeProfile) ? null : <TvButton icon={listed ? 'checkmark' : 'add'} tint={listed ? colors.success : undefined} label={listed ? 'In My List' : 'My List'} onPress={() => toggleList({ tmdbId, type: mediaType, title, poster: posterUrl, year })} onHold={forOthers ? openLists : undefined} />}
            {film ? (
              <TvButton icon={movieProgress?.watched ? 'eye' : 'eye-outline'} tint={movieProgress?.watched ? colors.success : undefined} label={movieProgress?.watched ? 'Watched' : 'Mark watched'} onPress={() => markWatched({ tmdbId, type: 'movie', title, poster: posterUrl }, !movieProgress?.watched)} />
            ) : realSeasons.length ? (
              <TvButton icon={seriesSeen ? 'eye' : 'eye-outline'} tint={seriesSeen ? colors.success : undefined} busy={marking} label={seriesSeen ? 'Watched' : 'Mark watched'} onPress={() => openWatched()} />
            ) : null}
            {canKeep || forOthers || canHide || poster ? <TvButton icon="ellipsis-horizontal" label="More" onPress={openMore} /> : null}
            {film ? null : <TvServices beside providers={streamingProviders(watchProviders?.[region])} />}
          </TvActions>
          {film ? <TvServices providers={streamingProviders(watchProviders?.[region])} /> : null}
        </TvPage>
        {sheets}
      </>
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView ref={scroller} bounces={false} contentContainerStyle={{ paddingBottom: tabBarClearance }}>
        <ImageBackground source={backdrop ? { uri: backdrop } : undefined} style={styles.hero}>
          <LinearGradient colors={['transparent', colors.background]} style={overEdges} />
          <SafeAreaView edges={['top']} style={styles.heroTopBar}>
            <TouchableOpacity style={styles.circleButton} onPress={() => router.back()}>
              <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </SafeAreaView>
          <View style={styles.heroBottom}>
            <TouchableOpacity
              onPress={() =>
                router.push({
                  pathname: '/gallery',
                  params: { mediaType, tmdbId: String(tmdbId), fallbackPosterUrl: poster ?? '' },
                })
              }
              disabled={!poster}
            >
              {poster ? (
                <Image source={{ uri: poster }} style={styles.poster} cachePolicy="memory-disk" />
              ) : (
                <View style={[styles.poster, styles.posterPlaceholder]} />
              )}
            </TouchableOpacity>
            <View style={styles.heroInfo}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.meta}>{[year, runtime ? `${runtime}m` : null].filter(Boolean).join(' · ')}</Text>
              {genres ? <Text style={styles.meta}>{genres}</Text> : null}
              <TitleScores config={tmdbConfig} type={mediaType} tmdbId={tmdbId} imdbId={imdbId} title={title} age={contentRating(detail as TmdbMovieDetail | TmdbTvDetail, region)} region={region} scores={scores} tmdb={detail.vote_average || undefined} kids={!grown} />
            </View>
          </View>
        </ImageBackground>

        <View style={styles.addSection}>
          {notice ? (
            <View style={styles.notice}>
              <Ionicons name={notice.title === 'Not out yet' ? 'calendar-outline' : 'film-outline'} size={22} color={colors.accent} />
              <View style={{ flex: 1 }}>
                <Text style={styles.noticeTitle}>{notice.title}</Text>
                <Text style={styles.noticeText}>{notice.detail}</Text>
              </View>
            </View>
          ) : null}
          {activeProfile.kids ? null : <ServerNote note={serverNote(keep.info?.title)} onPress={canKeep ? () => keepable(() => setKeepOpen(true)) : undefined} />}
          <View style={styles.playRow}>
            <HoldCard style={[styles.playButton, { flex: 1 }]} onPress={playMain} onHold={() => setMenu({ title, options: [{ label: 'Choose release', icon: 'list', onPress: chooseMain }] })}>
              <Ionicons name="play" size={20} color="#fff" />
              <Text style={styles.playText} numberOfLines={1}>{playLabel}</Text>
            </HoldCard>
            {mainRequest().startAt ? (
              <TouchableOpacity style={[styles.playButton, styles.startOver]} onPress={() => go({ ...mainRequest(), startAt: 0 })}>
                <Text style={styles.startOverText}>Start over</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <View style={styles.secondaryRow}>
            {/* On a kids profile it's only behind holding Play or an episode. */}
            {activeProfile.kids ? null : <PageButton label="Releases" full="Choose release" icon="list" onPress={chooseMain} />}
            {onlyList(activeProfile) ? null : <PageButton label="My List" icon={listed ? 'checkmark' : 'add'} tint={listed ? colors.success : undefined} onPress={() => toggleList({ tmdbId, type: mediaType, title, poster: posterUrl, year })} onHold={forOthers ? openLists : undefined} />}
            {mediaType === 'movie' ? (
              <PageButton
                label="Watched"
                full={movieProgress?.watched ? 'Watched' : 'Mark watched'}
                icon={movieProgress?.watched ? 'eye' : 'eye-outline'}
                tint={movieProgress?.watched ? colors.success : undefined}
                onPress={() => markWatched({ tmdbId, type: 'movie', title, poster: posterUrl }, !movieProgress?.watched)}
              />
            ) : realSeasons.length ? (
              <PageButton label="Watched" full={seriesSeen ? 'Watched' : 'Mark watched'} icon={seriesSeen ? 'eye' : 'eye-outline'} tint={seriesSeen ? colors.success : undefined} busy={marking} onPress={() => openWatched()} />
            ) : null}
            {mediaType === 'movie' && (films.size || !notice) ? <DownloadButton films={films} one={{ request: base, image: backdrop }} /> : null}
            {seasonNow && seasonOut.length ? (
              <DownloadButton
                films={films}
                season={{ name: seasonName(seasonNow), number: seasonNow.season_number, episodes: seasonOut.map((e) => ({ ...episodeFilm(e), watched: !!watch.progress[progressKey('tv', tmdbId, e.season_number, e.episode_number)]?.watched })) }}
              />
            ) : null}
            {canKeep || forOthers || canHide ? <PageButton label="More" full="More options" icon="ellipsis-horizontal" onPress={openMore} /> : null}
          </View>
          {movieProgress && !movieProgress.watched && movieProgress.duration ? (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.min(100, (movieProgress.position / movieProgress.duration) * 100)}%` }]} />
            </View>
          ) : null}
        </View>

        {mediaType === 'tv' && realSeasons.length ? (
          <View
            style={styles.episodesSection}
            onLayout={(e) => {
              jump.current.y = e.nativeEvent.layout.y;
              jumpDown();
            }}
          >
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.seasonChips}>
              {realSeasons.map((s) => (
                <HoldCard
                  key={s.id}
                  style={[styles.seasonChip, season === s.season_number && styles.seasonChipActive]}
                  onPress={() => setSeason(s.season_number)}
                  onHold={() => {
                    setSeason(s.season_number);
                    openWatched(s.season_number);
                  }}
                >
                  <Text style={[styles.seasonChipText, season === s.season_number && styles.seasonChipTextActive]}>
                    {s.season_number === 0 ? 'Specials' : `Season ${s.season_number}`}
                  </Text>
                  {s.episode_count &&
                  Object.values(watch.progress).filter((p) => p.type === 'tv' && p.tmdbId === tmdbId && p.season === s.season_number && p.watched).length >= s.episode_count ? (
                    <Ionicons name="checkmark-circle" size={15} color={colors.success} />
                  ) : null}
                  {seasonSaved(keep.info?.title, s.season_number) ? <Ionicons name="server" size={13} color={season === s.season_number ? '#fff' : colors.success} accessibilityLabel="On the server" /> : null}
                </HoldCard>
              ))}
            </ScrollView>
            {!episodes ? (
              <ActivityIndicator color={colors.brand} style={{ marginTop: 16 }} />
            ) : (
              episodes.map((ep) => {
                const p = watch.progress[progressKey('tv', tmdbId, ep.season_number, ep.episode_number)];
                const aired = !ep.air_date || ep.air_date <= new Date().toISOString().slice(0, 10);
                const still = tmdbImageUrl(ep.still_path ?? undefined, 'w342');
                const openEpisode = () => openEpisodePage(ep);
                const film = films.get(`${ep.season_number}:${ep.episode_number}`);
                const openMenu = () => episodeMenu(ep);
                return (
                  <HoldCard
                    key={ep.id}
                    style={[styles.episodeRow, !aired && { opacity: 0.45 }]}
                    onPress={openEpisode}
                    onHold={openMenu}
                  >
                    {/* The picture plays; the rest of the row opens the episode's page. */}
                    <TouchableOpacity disabled={!aired} onPress={() => go(episodeRequest(ep.season_number, ep.episode_number, ep))} onLongPress={openMenu} accessibilityLabel={`Play episode ${ep.episode_number}`}>
                      {still ? <Image source={{ uri: still }} style={styles.still} /> : <View style={[styles.still, styles.posterPlaceholder]} />}
                      {p?.watched ? (
                        <View style={[styles.still, styles.stillWatched]}>
                          <Ionicons name="checkmark-circle" size={26} color={colors.success} />
                        </View>
                      ) : aired ? (
                        <View style={[styles.still, styles.stillPlay]}>
                          <View style={styles.playDot}>
                            <Ionicons name="play" size={14} color="#fff" />
                          </View>
                        </View>
                      ) : null}
                      {p && !p.watched && p.duration ? (
                        <View style={[styles.progressTrack, styles.stillProgress]}>
                          <View style={[styles.progressFill, { width: `${Math.min(100, (p.position / p.duration) * 100)}%` }]} />
                        </View>
                      ) : null}
                    </TouchableOpacity>
                    <View style={styles.episodeInfo}>
                      <Text style={[styles.episodeTitle, p?.watched && { color: colors.textSecondary }]} numberOfLines={1}>
                        {ep.episode_number}. {ep.name}
                      </Text>
                      <Text style={styles.episodeMeta} numberOfLines={1}>
                        {saved.has(`${ep.season_number}:${ep.episode_number}`) ? <Text accessibilityLabel="On the server" style={{ color: colors.success, fontWeight: '700' }}><Ionicons name="server" size={11} color={colors.success} />{' Saved · '}</Text> : null}
                        {film ? <Text accessibilityLabel={film.state === 'ready' ? 'Downloaded' : downloadText(film)} style={{ color: film.state === 'ready' ? colors.success : film.state === 'failed' ? colors.danger : colors.brand }}><Ionicons name="arrow-down-circle" size={12} />{film.state === 'going' ? ` ${film.percent}% ` : ' '}</Text> : null}
                        {p?.watched ? <Text style={{ color: colors.success, fontWeight: '700' }}>Watched{ep.air_date || ep.runtime ? ' · ' : ''}</Text> : null}
                        {[ep.air_date ? `${aired ? '' : 'Airs '}${formatDate(ep.air_date)}` : null, ep.runtime ? `${ep.runtime}m` : null].filter(Boolean).join(' · ')}
                      </Text>
                      {ep.overview ? (
                        <Text style={styles.episodeOverview} numberOfLines={2}>
                          {ep.overview}
                        </Text>
                      ) : null}
                    </View>
                    {p?.watched ? <Ionicons name="checkmark-circle" size={20} color={colors.success} /> : null}
                    {/* Choose release / Mark watched for this episode - a long press does the same, but a mouse can't long-press. */}
                    <TouchableOpacity onPress={openMenu} hitSlop={10} style={{ paddingLeft: 6 }} accessibilityLabel="Episode options">
                      <Ionicons name="ellipsis-vertical" size={20} color={colors.textSecondary} />
                    </TouchableOpacity>
                  </HoldCard>
                );
              })
            )}
          </View>
        ) : null}

        {detail.overview ? (
          <View style={styles.overviewCard}>
            <Text style={styles.overviewTitle}>Overview</Text>
            <Text style={styles.overview}>{detail.overview}</Text>
          </View>
        ) : null}

        <View style={styles.detailsCard}>
          <Text style={styles.sectionTitle}>Details</Text>
          {mediaType === 'movie' ? (
            <>
              <ReleaseTriptych
                theatrical={formatDate(movieReleases?.theatrical) ?? undefined}
                digital={formatDate(movieReleases?.digital) ?? undefined}
                physical={formatDate(movieReleases?.physical) ?? undefined}
                tint={colors.brand}
              />
              <View style={styles.detailsDivider} />
              <InfoRow icon="film-outline" label="Studio" value={studio} />
              <InfoRow icon="information-circle-outline" label="Status" value={detail.status} />
              <InfoRow icon="globe-outline" label="Original Language" value={originalLanguage} />
              <InfoRow icon="flag-outline" label="Production Country" value={productionCountry} />
              <InfoRow icon="cash-outline" label="Budget" value={budget ?? undefined} />
              <InfoRow icon="ticket-outline" label="Box Office" value={boxOffice ?? undefined} />
            </>
          ) : (
            <>
              <InfoRow icon="tv-outline" label="Network" value={tvDetail?.networks?.[0]?.name} />
              <InfoRow icon="film-outline" label="Studio" value={studio} />
              <InfoRow icon="information-circle-outline" label="Status" value={tvDetail?.status} />
              <InfoRow icon="calendar-outline" label="First Aired" value={formatDate(tvDetail?.first_air_date) ?? undefined} />
              <InfoRow
                icon="calendar-outline"
                label={tvDetail?.in_production ? 'Latest Episode' : 'Last Aired'}
                value={formatDate(tvDetail?.last_air_date) ?? undefined}
              />
              <InfoRow icon="albums-outline" label="Seasons" value={tvDetail?.number_of_seasons} />
              <InfoRow icon="globe-outline" label="Original Language" value={originalLanguage} />
              <InfoRow icon="flag-outline" label="Production Country" value={productionCountry} />
            </>
          )}
          {scores?.mdblist ? <InfoRow icon="star-outline" label="Ratings" value="Data via MDBList" /> : null}
          <StreamingProviders
            providers={streamingProviders(watchProviders?.[region])}
            link={watchProviders?.[region]?.link}
            tint={colors.brand}
          />
        </View>

        <TagList tags={tags} tint={colors.brand} />

        {credits ? (
          <CastCrewSection
            cast={credits.cast}
            directors={extractCrewCredits(credits.crew, ['Director'])}
            writers={extractCrewCredits(credits.crew, ['Writer', 'Screenplay', 'Story', 'Teleplay'])}
            tint={colors.brand}
          />
        ) : null}

        {collection.f ? <CollectionBanner f={collection.f} watch={watch} /> : null}

        {grown ? <Reviews reviews={reviews} /> : null}

        <DiscoverRow
          title="More Like This"
          items={recommendationItems}
          onPressItem={(recId) => router.push(`/discover/${mediaType}/${recId}`)}
        />

        <View style={{ height: 32 }} />
      </ScrollView>

      {sheets}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
  emptyText: { color: colors.textSecondary, textAlign: 'center' },
  hero: { minHeight: 260, justifyContent: 'flex-end' },
  heroTopBar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 4 },
  circleButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBottom: { flexDirection: 'row', gap: 14, padding: 16 },
  poster: { width: 92, height: 138, borderRadius: 10, backgroundColor: colors.surfaceAlt },
  posterPlaceholder: {},
  heroInfo: { flex: 1, justifyContent: 'flex-end', gap: 4 },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: '800' },
  meta: { color: colors.textSecondary, fontSize: 13 },
  overviewCard: { backgroundColor: colors.surface, borderRadius: 14, padding: 16, margin: 16, marginTop: 14, gap: 8 },
  overviewTitle: { color: colors.textPrimary, fontWeight: '700', fontSize: 15, marginBottom: 4 },
  overview: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  addSection: { padding: 16, gap: 10 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(245,166,35,0.6)', backgroundColor: colors.accentMuted },
  noticeTitle: { color: colors.accent, fontSize: 15, fontWeight: '800', lineHeight: 21 },
  noticeText: { color: colors.textPrimary, fontSize: 13, lineHeight: 18 },
  sectionTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700', marginBottom: 6 },
  card: { backgroundColor: colors.surface, borderRadius: 14, paddingHorizontal: 16 },
  detailsCard: { backgroundColor: colors.surface, borderRadius: 14, padding: 16, margin: 16, marginBottom: 0, gap: 4 },
  detailsDivider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginTop: 12 },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  infoIcon: { marginRight: 10 },
  infoLabel: { color: colors.textSecondary, fontSize: 13, flex: 1 },
  infoValue: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  playRow: { flexDirection: 'row', gap: 8 },
  startOver: { backgroundColor: colors.surface, paddingHorizontal: 12 },
  startOverText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  playButton: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand, borderRadius: 12, padding: 15 },
  playText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  secondaryRow: { flexDirection: 'row', gap: 6 },
  progressTrack: { height: 4, borderRadius: 2, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  progressFill: { height: 4, backgroundColor: colors.brand },
  episodesSection: { paddingHorizontal: 16, gap: 10 },
  seasonChips: { gap: 8, paddingBottom: 4 },
  seasonChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.surface },
  seasonChipActive: { backgroundColor: colors.brand },
  seasonChipText: { color: colors.textSecondary, fontWeight: '700', fontSize: 13 },
  seasonChipTextActive: { color: '#fff' },
  stillPlay: { position: 'absolute', top: 0, left: 0, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  playDot: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  stillWatched: { position: 'absolute', top: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  episodeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: 12, padding: 10 },
  still: { width: 124, height: 70, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  stillProgress: { position: 'absolute', left: 6, right: 6, bottom: 5 },
  episodeInfo: { flex: 1, gap: 3 },
  episodeTitle: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  episodeMeta: { color: colors.textMuted, fontSize: 12 },
  episodeOverview: { color: colors.textSecondary, fontSize: 12, lineHeight: 16 },
});
