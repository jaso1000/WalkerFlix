// One episode: the whole description, its rating, who made it and who guest-stars, with Play and
// Mark watched. Opened from a show's episode list as /discover/episode/<show>?s=1&e=2; laid out like
// the native apps' EpisodeScreen.
import { Ionicons } from '@expo/vector-icons';
import { ImageBackground } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { omdbApi } from '../../../src/api/omdb';
import { ActionSheet, ActionSheetOption } from '../../../src/components/ActionSheet';
import { DownloadButton } from '../../../src/components/DownloadButton';
import { HoldCard } from '../../../src/components/HoldCard';
import { KeepMenu } from '../../../src/components/KeepMenu';
import { ServerNote } from '../../../src/components/ServerNote';
import { PageButton } from '../../../src/components/PageButton';
import { extractCrewCredits, tmdbApi, TmdbEpisode, tmdbImageUrl, TmdbTvDetail } from '../../../src/api/tmdb';
import { CastCrewSection } from '../../../src/components/CastCrewSection';
import { useProfiles } from '../../../src/context/ProfilesContext';
import { useServers } from '../../../src/context/ServersContext';
import { alert } from '../../../src/lib/alert';
import { contentRating } from '../../../src/lib/cinema';
import { formatDate } from '../../../src/lib/format';
import { enterFullscreen } from '../../../src/lib/fullscreen';
import { serverNote, useKeep } from '../../../src/lib/keep';
import { PlayRequest, setPlayRequest } from '../../../src/lib/playSession';
import { getDefaultRegion } from '../../../src/lib/preferences';
import { useTabBarClearance } from '../../../src/lib/tabBarClearance';
import { TitleScores } from '../../../src/components/TitleScores';
import { formatRemaining, markWatched, progressKey, useWatchState } from '../../../src/lib/watchState';
import { useDownloads } from '../../../src/lib/webDownloads';
import { colors } from '../../../src/theme/colors';
import { isTv } from '../../../src/tv/tv';
import { TvButton } from '../../../src/tv/TvParts';
import { TvActions, TvPage, TvPeople, TvStory } from '../../../src/tv/TvTitle';

export default function EpisodeScreen() {
  const params = useLocalSearchParams<{ id: string; s: string; e: string }>();
  const show = Number(params.id);
  const season = Number(params.s);
  const number = Number(params.e);
  const clearance = useTabBarClearance();
  const { width } = useWindowDimensions();
  const { servers } = useServers();
  const { activeProfile, activeProfileId } = useProfiles();
  const watch = useWatchState(activeProfileId);
  const tmdb = servers.tmdb;
  const [detail, setDetail] = useState<TmdbTvDetail | null>(null);
  const [ids, setIds] = useState<{ imdb_id?: string | null; tvdb_id?: number | null } | null>(null);
  const [episodes, setEpisodes] = useState<TmdbEpisode[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [menu, setMenu] = useState<{ title: string; options: ActionSheetOption[] } | null>(null);
  const [keepOpen, setKeepOpen] = useState(false);
  const [failure, setFailure] = useState('');
  const keep = useKeep(show ? `tv:${show}` : null);
  const films = useDownloads('tv', show, activeProfileId);

  useEffect(() => {
    if (!tmdb || !show) return;
    let live = true;
    setFailed(false);
    Promise.all([tmdbApi.tvDetail(tmdb, show), tmdbApi.tvSeason(tmdb, show, season)]).then(
      ([d, s]) => {
        if (!live) return;
        setDetail(d);
        setEpisodes(s.episodes);
      },
      (e) => {
        if (!live) return;
        setFailed(true);
        setFailure(e instanceof Error ? e.message : '');
      }
    );
    tmdbApi.tvExternalIds(tmdb, show).then((x) => live && setIds(x), () => live && setIds({}));
    return () => {
      live = false;
    };
  }, [tmdb, show, season]);

  // Its own content rating and IMDb score; null until they've been looked for.
  const omdb = servers.omdb;
  const [own, setOwn] = useState<{ rated?: string; imdb?: number } | null>(null);
  const [region, setRegion] = useState('US');
  useEffect(() => {
    getDefaultRegion().then(setRegion, () => {});
  }, []);
  useEffect(() => {
    setOwn(omdb ? null : {});
    if (!omdb || !ids) return;
    if (!ids.imdb_id) return setOwn({});
    let live = true;
    omdbApi.episode(omdb, ids.imdb_id, season, number).then((x) => live && setOwn(x), () => live && setOwn({}));
    return () => {
      live = false;
    };
  }, [omdb, ids, season, number]);

  const back = () => (router.canGoBack() ? router.back() : router.replace(`/discover/tv/${show}`));
  const ep = episodes?.find((x) => x.episode_number === number);
  if (!detail || !ep) {
    return (
      <SafeAreaView style={styles.center}>
        {failed || (detail && episodes) ? (
          <>
            <Text style={styles.story}>{failed ? failure || 'Couldn’t load this episode.' : 'No details for this episode yet.'}</Text>
            <TouchableOpacity style={styles.button} onPress={back}>
              <Text style={styles.buttonText}>Back</Text>
            </TouchableOpacity>
          </>
        ) : (
          <ActivityIndicator color={colors.brand} />
        )}
      </SafeAreaView>
    );
  }

  const p = watch.progress[progressKey('tv', show, season, number)];
  const watched = !!p?.watched;
  const begun = p && !watched && p.position > 0 ? p : null;
  const aired = !ep.air_date || ep.air_date <= new Date().toISOString().slice(0, 10);
  const poster = tmdbImageUrl(detail.poster_path, 'w780');
  const picture = tmdbImageUrl(ep.still_path ?? detail.backdrop_path, 'w780');
  const crew = ep.crew ?? [];
  const guests = (ep.guest_stars ?? []).filter((g, i, all) => all.findIndex((x) => x.id === g.id) === i);
  const year = detail.first_air_date?.slice(0, 4);
  const request: PlayRequest = {
    type: 'tv',
    tmdbId: show,
    title: detail.name,
    poster,
    year: year ? Number(year) : undefined,
    imdbId: ids?.imdb_id ?? undefined,
    tvdbId: ids?.tvdb_id ?? undefined,
    runtimeMinutes: ep.runtime ?? detail.episode_run_time?.[0],
    season,
    episode: number,
    episodeTitle: ep.name,
    startAt: begun?.position ?? 0,
    release: begun?.release,
  };
  const play = (choose: boolean, over = false) => {
    setPlayRequest(over ? { ...request, startAt: 0 } : request);
    if (!choose) enterFullscreen();
    router.push(choose ? '/releases' : '/player');
  };
  const at = episodes!.indexOf(ep);
  const turn = (x: TmdbEpisode) => router.replace(`/discover/episode/${show}?s=${x.season_number}&e=${x.episode_number}`);
  const before = episodes![at - 1];
  const after = episodes![at + 1];
  const button = [styles.button, styles.grow, width < 480 && styles.stacked];
  const code = `S${season} E${number}`;
  const seasonName = season === 0 ? 'Specials' : `Season ${season}`;
  const openSeason = () => router.push(`/discover/tv/${show}?season=${season}`);
  const kept = keep.info?.title?.items.find((i) => i.season === season && i.episode === number);
  const canKeep = !!keep.info?.canChange && !activeProfile.kids;
  const film = films.get(`${season}:${number}`);
  // My List is for whole shows, so it’s on the show’s page, which the season button opens.
  const openKeep = () =>
    keep.info?.driveReady === false
      ? alert('No media folder yet', 'The server can’t write to your media folder. Add it to docker-compose.yml first: the README says how, under Keeping things on the server.')
      : setKeepOpen(true);

  const scores = (
          <TitleScores
            config={tmdb!}
            type="tv"
            tmdbId={show}
            imdbId={ids?.imdb_id ?? undefined}
            title={detail.name}
            age={own ? (own.rated ?? contentRating(detail, region)) : undefined}
            region={region}
            scores={own?.imdb ? { imdb: own.imdb } : null}
            tmdb={own ? ep.vote_average || undefined : undefined}
            kids={!!activeProfile.kids}
            episode={{ season, number }}
            before={ep.air_date ? `${aired ? '' : 'Airs '}${formatDate(ep.air_date)}` : null}
            between={ep.runtime ? `${ep.runtime}m` : null}
            after={watched ? 'Watched' : begun ? formatRemaining(begun) : null}
          />
  );
  const sheets = (
    <>
      <ActionSheet visible={!!menu} title={menu?.title ?? ''} options={menu?.options ?? []} onClose={() => setMenu(null)} />
      {canKeep ? <KeepMenu open={keepOpen} onClose={() => setKeepOpen(false)} info={keep.info!} titleKey={`tv:${show}`} title={detail.name} year={Number(year) || undefined} poster={detail.poster_path ?? undefined} season={season} episode={number} onChange={() => void keep.load()} /> : null}
    </>
  );
  const mark = () => markWatched({ tmdbId: show, type: 'tv', title: detail.name, poster, season, episode: number, episodeTitle: ep.name }, !watched);

  if (isTv)
    return (
      <>
        <TvPage
          art={ep.still_path ?? detail.backdrop_path}
          top={48}
          below={
            <View style={{ marginTop: 26 }}>
              <TvPeople title={guests.length ? 'Guest Stars & Crew' : 'Crew'} cast={guests} directors={extractCrewCredits(crew, ['Director'])} writers={extractCrewCredits(crew, ['Writer', 'Screenplay', 'Story', 'Teleplay'])} />
            </View>
          }
        >
          <View style={{ maxWidth: 560 }}>
            <Text style={[styles.show, { fontSize: 15 }]}>{detail.name}</Text>
            <Text style={[styles.title, { fontSize: 30, lineHeight: 34 }]}>{ep.name}</Text>
            <Text style={[styles.where, { fontSize: 14, marginBottom: 6 }]}>{`${seasonName}  ·  Episode ${number}`}</Text>
            {scores}
            <TvStory title={ep.name} text={ep.overview} lines={4} />
            {begun?.duration ? (
              <View style={[styles.track, { maxWidth: 420 }]}>
                <View style={[styles.fill, { width: `${Math.min(100, (begun.position / begun.duration) * 100)}%` }]} />
              </View>
            ) : null}
            {kept && !activeProfile.kids ? (
              <View style={{ marginTop: 14, maxWidth: 420 }}>
                <ServerNote note={serverNote(keep.info?.title, kept)} onPress={canKeep ? openKeep : undefined} />
              </View>
            ) : null}
          </View>
          <TvActions>
            {aired ? <TvButton primary icon="play" label={begun ? 'Resume' : 'Play'} onPress={() => play(false)} onHold={() => setMenu({ title: `${code} · ${ep.name}`, options: [{ label: 'Choose release', icon: 'list', onPress: () => play(true) }] })} /> : null}
            {begun?.position ? <TvButton icon="refresh" label="Start over" onPress={() => play(false, true)} /> : null}
            {aired && !activeProfile.kids ? <TvButton icon="list" label="Choose release" onPress={() => play(true)} /> : null}
            <TvButton icon="albums-outline" label={`Go to ${seasonName}`} onPress={openSeason} />
            <TvButton icon={watched ? 'eye' : 'eye-outline'} tint={watched ? colors.success : undefined} label={watched ? 'Watched' : 'Mark watched'} onPress={mark} />
            {before ? <TvButton icon="chevron-back" label="Previous" onPress={() => turn(before)} /> : null}
            {after ? <TvButton icon="chevron-forward" label="Next" onPress={() => turn(after)} /> : null}
            {canKeep ? <TvButton icon="server-outline" tint={kept?.state === 'ready' ? colors.success : undefined} label={kept ? 'Kept on the server' : 'Keep on server'} onPress={openKeep} /> : null}
          </TvActions>
        </TvPage>
        {sheets}
      </>
    );

  return (
    <ScrollView style={styles.screen} bounces={false} contentContainerStyle={{ paddingBottom: clearance + 16 }}>
      <ImageBackground source={picture ? { uri: picture } : undefined} style={styles.picture} contentFit="cover">
        <LinearGradient colors={['transparent', colors.background]} locations={[0.55, 1]} style={StyleSheet.absoluteFill} />
        <SafeAreaView edges={['top']}>
          <TouchableOpacity style={styles.back} onPress={back} accessibilityLabel="Back">
            <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
        </SafeAreaView>
      </ImageBackground>
      {sheets}
      <View style={styles.body}>
        <Text style={styles.show}>{detail.name}</Text>
        <Text style={styles.title}>{ep.name}</Text>
        <Text style={styles.where}>{`${seasonName}  ·  Episode ${number}`}</Text>
        <View style={styles.facts}>
          {scores}
        </View>
        {begun?.duration ? (
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.min(100, (begun.position / begun.duration) * 100)}%` }]} />
          </View>
        ) : null}
        {kept && !activeProfile.kids ? (
          <View style={{ marginTop: 14 }}>
            <ServerNote note={serverNote(keep.info?.title, kept)} onPress={canKeep ? openKeep : undefined} />
          </View>
        ) : null}
        {aired ? (
          <View style={styles.playRow}>
            <HoldCard style={[styles.play, { flex: 1 }]} onPress={() => play(false)} onHold={() => setMenu({ title: `${code} · ${ep.name}`, options: [{ label: 'Choose release', icon: 'list', onPress: () => play(true) }] })}>
              <Ionicons name="play" size={20} color="#fff" />
              <Text style={styles.playText}>{begun ? 'Resume' : 'Play'}</Text>
            </HoldCard>
            {begun?.position ? (
              <TouchableOpacity style={[styles.play, styles.startOver]} onPress={() => play(false, true)}>
                <Text style={styles.startOverText}>Start over</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
        <View style={styles.buttons}>
          {aired && !activeProfile.kids ? <PageButton label="Releases" full="Choose release" icon="list" onPress={() => play(true)} /> : null}
          <PageButton
            label="Watched"
            full={watched ? 'Watched' : 'Mark watched'}
            icon={watched ? 'eye' : 'eye-outline'}
            tint={watched ? colors.success : undefined}
            onPress={mark}
          />
          {aired || film ? <DownloadButton films={new Map(film ? [[`${season}:${number}`, film]] : [])} name={code} one={{ request: { ...request, release: undefined, startAt: undefined }, image: tmdbImageUrl(ep.still_path ?? undefined, 'w342') ?? poster, airDate: ep.air_date }} /> : null}
          {canKeep ? <PageButton label={kept ? 'Kept' : 'Keep'} full={kept ? 'Kept on the server' : 'Keep on server'} icon="server-outline" tint={kept?.state === 'ready' ? colors.success : undefined} onPress={openKeep} /> : null}
        </View>
        <TouchableOpacity style={styles.season} onPress={openSeason} accessibilityRole="button">
          <Ionicons name="albums-outline" size={18} color={colors.textPrimary} />
          <Text style={styles.seasonText}>{`Go to ${seasonName}`}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.overviewCard}>
        <Text style={styles.overviewTitle}>Overview</Text>
        <Text style={styles.overview}>{ep.overview?.trim() || 'No description yet.'}</Text>
      </View>
      <CastCrewSection
        title={guests.length ? 'Guest Stars & Crew' : 'Crew'}
        cast={guests}
        tint={colors.brand}
        directors={extractCrewCredits(crew, ['Director'])}
        writers={extractCrewCredits(crew, ['Writer', 'Screenplay', 'Story', 'Teleplay'])}
      />
      {before || after ? (
        <View style={[styles.row, { padding: 16 }]}>
          {before ? (
            <TouchableOpacity style={button} onPress={() => turn(before)}>
              <Ionicons name="chevron-back" size={17} color={colors.textPrimary} />
              <Text style={styles.buttonText}>Previous episode</Text>
            </TouchableOpacity>
          ) : null}
          {after ? (
            <TouchableOpacity style={button} onPress={() => turn(after)}>
              <Ionicons name="chevron-forward" size={17} color={colors.textPrimary} />
              <Text style={styles.buttonText}>Next episode</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
  picture: { width: '100%', aspectRatio: 16 / 9, maxHeight: 420, backgroundColor: colors.surfaceAlt },
  back: { width: 38, height: 38, borderRadius: 19, marginLeft: 12, marginTop: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.4)' },
  body: { paddingHorizontal: 16, paddingTop: 6 },
  show: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  title: { color: colors.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '800', marginTop: 4 },
  where: { color: colors.brand, fontSize: 13, fontWeight: '700', marginTop: 6 },
  season: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderRadius: 10, paddingVertical: 13, marginTop: 8 },
  seasonText: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  buttons: { flexDirection: 'row', gap: 6, marginTop: 10 },
  facts: { marginTop: 4 },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.surfaceAlt, overflow: 'hidden', marginTop: 12 },
  fill: { height: 4, backgroundColor: colors.brand },
  playRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  startOver: { backgroundColor: colors.surface, paddingHorizontal: 12 },
  startOverText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  play: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand, borderRadius: 12, padding: 15 },
  playText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  row: { flexDirection: 'row', gap: 8, marginTop: 10 },
  grow: { flex: 1 },
  button: { flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderRadius: 10, paddingVertical: 11, paddingHorizontal: 12 },
  stacked: { flexDirection: 'column', gap: 5, paddingVertical: 9, paddingHorizontal: 4 },
  buttonText: { color: colors.textPrimary, fontWeight: '600', fontSize: 13 },
  // The same box as the movie and show pages.
  overviewCard: { backgroundColor: colors.surface, borderRadius: 14, padding: 16, margin: 16, marginTop: 14, gap: 8 },
  overviewTitle: { color: colors.textPrimary, fontWeight: '700', fontSize: 15, marginBottom: 4 },
  overview: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  story: { color: colors.textSecondary, fontSize: 15, lineHeight: 22, marginTop: 16 },
});
