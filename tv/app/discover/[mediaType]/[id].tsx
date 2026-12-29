// A title on the TV: backdrop, title, overview, then Play (the best release for this TV) / Resume,
// Choose release and My List. Shows get a season row and the season's episodes as tiles (OK plays,
// holding OK offers Choose release / Mark watched). Then Cast & Crew and More Like This, as on
// the phone.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import {
  extractCrewCredits,
  normalizeAggregateCredits,
  tmdbApi,
  tmdbImageUrl,
  TmdbEpisode,
  TmdbMovie,
  TmdbMovieDetail,
  TmdbTv,
  TmdbTvDetail,
} from '../../../../src/api/tmdb';
import { streamingProviders } from '../../../../src/components/StreamingProviders';
import { useProfiles } from '../../../../src/context/ProfilesContext';
import { alert } from '../../../../src/lib/alert';
import { MediaKind } from '../../../../src/lib/discoverCategories';
import { nextUp } from '../../../../src/lib/nextUp';
import { PlayRequest, setPlayRequest } from '../../../../src/lib/playSession';
import { getDefaultRegion } from '../../../../src/lib/preferences';
import { formatRemaining, inList, markWatched, progressKey, toggleList, useWatchState } from '../../../../src/lib/watchState';
import { colors } from '../../../../src/theme/colors';
import { EpisodeTile, PosterTile } from '../../../components/Cards';
import { ActionButton, Backdrop, ButtonRow, detailStyles, TitleBlock } from '../../../components/Detail';
import { DiscoverPosterRow } from '../../../components/DiscoverRows';
import { FocusCard } from '../../../components/FocusCard';
import { Row } from '../../../components/Row';
import { TV_LIST } from '../../../components/ui';
import { useEnabledServers } from '../../../lib/useEnabledServers';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const backdrop = (path?: string) => (path ? `https://image.tmdb.org/t/p/w1280${path}` : undefined);

export default function TvDiscoverDetail() {
  const { mediaType, id } = useLocalSearchParams<{ mediaType: string; id: string }>();
  const kind: MediaKind = mediaType === 'tv' ? 'tv' : 'movie';
  const tmdbId = Number(id);
  const { servers, ready } = useEnabledServers();
  const { activeProfileId } = useProfiles();
  const watch = useWatchState(activeProfileId);
  const [detail, setDetail] = useState<TmdbMovieDetail | TmdbTvDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recommendations, setRecommendations] = useState<(TmdbMovie | TmdbTv)[]>([]);
  const [streaming, setStreaming] = useState<string[]>([]);
  const [ids, setIds] = useState<{ tvdb?: number; imdb?: string }>({});
  const [season, setSeason] = useState<number | null>(null);
  const [episodes, setEpisodes] = useState<TmdbEpisode[] | null>(null);

  useEffect(() => {
    if (!ready || !servers.tmdb) return;
    (kind === 'movie' ? tmdbApi.movieDetail(servers.tmdb, tmdbId) : tmdbApi.tvDetail(servers.tmdb, tmdbId))
      .then(setDetail)
      .catch((e) => setError(errText(e)));
    if (kind === 'tv') {
      tmdbApi
        .tvExternalIds(servers.tmdb, tmdbId)
        .then((x) => setIds({ tvdb: x.tvdb_id ?? undefined, imdb: x.imdb_id ?? undefined }))
        .catch(() => {});
    }
    (kind === 'movie' ? tmdbApi.movieRecommendations(servers.tmdb, tmdbId) : tmdbApi.tvRecommendations(servers.tmdb, tmdbId))
      .then((r) => setRecommendations(r.results))
      .catch(() => setRecommendations([]));
    Promise.all([kind === 'movie' ? tmdbApi.movieWatchProviders(servers.tmdb, tmdbId) : tmdbApi.tvWatchProviders(servers.tmdb, tmdbId), getDefaultRegion()])
      .then(([all, region]) => setStreaming(streamingProviders(all[region]).map((p) => p.provider_name)))
      .catch(() => setStreaming([]));
  }, [ready, servers.tmdb, kind, tmdbId]);

  const tvSeasons = kind === 'tv' ? (detail as TmdbTvDetail | null)?.seasons : undefined;
  const upNext = kind === 'tv' && detail ? nextUp(tmdbId, tvSeasons, watch.progress) : null;
  const upNextSeason = upNext?.season;
  useEffect(() => {
    if (season === null && upNextSeason !== undefined) setSeason(upNextSeason);
  }, [season, upNextSeason]);
  useEffect(() => {
    if (kind !== 'tv' || !servers.tmdb || season === null) return;
    setEpisodes(null);
    tmdbApi
      .tvSeason(servers.tmdb, tmdbId, season)
      .then((s) => setEpisodes(s.episodes))
      .catch(() => setEpisodes([]));
  }, [kind, servers.tmdb, tmdbId, season]);

  if (ready && !servers.tmdb) return <Text style={detailStyles.error}>TMDB is not set up in this profile.</Text>;
  if (error) return <Text style={detailStyles.error}>{error}</Text>;
  if (!detail) {
    return (
      <View style={detailStyles.loading}>
        <ActivityIndicator color={colors.sectionGreen} size="large" />
      </View>
    );
  }

  const isMovie = kind === 'movie';
  const movie = detail as TmdbMovieDetail;
  const tv = detail as TmdbTvDetail;
  const title = isMovie ? movie.title : tv.name;
  const date = isMovie ? movie.release_date : tv.first_air_date;
  const year = date ? date.slice(0, 4) : undefined;
  const runtime = isMovie ? movie.runtime : tv.episode_run_time?.[0];
  const poster = tmdbImageUrl(detail.poster_path, 'w780');
  const credits = isMovie ? (movie.credits ?? { cast: [], crew: [] }) : normalizeAggregateCredits(tv.aggregate_credits);
  const people = [
    ...extractCrewCredits(credits.crew, ['Director']).map((c) => ({ ...c, role: 'Director' })),
    ...extractCrewCredits(credits.crew, ['Writer', 'Screenplay', 'Story', 'Teleplay']).map((c) => ({ ...c, role: 'Writer' })),
    ...credits.cast.slice(0, 20).map((c) => ({ id: c.id, name: c.name, profile_path: c.profile_path, role: c.character ?? '' })),
  ];

  const base: PlayRequest = {
    type: kind,
    tmdbId,
    title,
    poster,
    year: year ? Number(year) : undefined,
    imdbId: isMovie ? movie.imdb_id ?? undefined : ids.imdb,
    tvdbId: ids.tvdb,
    runtimeMinutes: runtime ?? undefined,
  };
  const go = (req: PlayRequest, choose = false) => {
    setPlayRequest(req);
    router.push((choose ? '/releases' : '/player') as never);
  };
  const episodeRequest = (s: number, e: number, ep?: TmdbEpisode): PlayRequest => {
    const p = watch.progress[progressKey('tv', tmdbId, s, e)];
    const resuming = !!p && !p.watched;
    return {
      ...base,
      season: s,
      episode: e,
      episodeTitle: ep?.name,
      runtimeMinutes: ep?.runtime ?? base.runtimeMinutes,
      startAt: resuming ? p.position : 0,
      release: resuming ? p.release : undefined,
    };
  };
  const movieProgress = isMovie ? watch.progress[progressKey('movie', tmdbId)] : undefined;
  const movieResuming = !!movieProgress && !movieProgress.watched;
  const listed = inList(kind, tmdbId);
  const playLabel = isMovie
    ? movieResuming
      ? `Resume · ${formatRemaining(movieProgress!)}`
      : 'Play'
    : upNext
      ? `${upNext.label} S${upNext.season} E${upNext.episode}`
      : 'Play';
  const findEp = (s: number, e: number) => episodes?.find((x) => x.season_number === s && x.episode_number === e);
  const playMain = () =>
    isMovie
      ? go({ ...base, ...(movieResuming ? { startAt: movieProgress!.position, release: movieProgress!.release } : {}) })
      : upNext
        ? go(episodeRequest(upNext.season, upNext.episode, findEp(upNext.season, upNext.episode)))
        : undefined;
  const chooseMain = () =>
    isMovie ? go(base, true) : upNext ? go(episodeRequest(upNext.season, upNext.episode, findEp(upNext.season, upNext.episode)), true) : undefined;
  const realSeasons = (tvSeasons ?? []).filter((s) => s.episode_count > 0).sort((a, b) => (a.season_number || 999) - (b.season_number || 999));
  const today = new Date().toISOString().slice(0, 10);

  return (
    <View style={detailStyles.screen}>
      <Backdrop uri={backdrop(detail.backdrop_path)} />
      <ScrollView {...TV_LIST} contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <View style={[detailStyles.content, { paddingBottom: 20 }]}>
          <TitleBlock
            title={title}
            meta={[
              year,
              isMovie
                ? movie.runtime
                  ? `${Math.floor(movie.runtime / 60) ? `${Math.floor(movie.runtime / 60)}h ` : ''}${movie.runtime % 60}m`
                  : undefined
                : tv.number_of_seasons
                  ? `${tv.number_of_seasons} season${tv.number_of_seasons === 1 ? '' : 's'}`
                  : undefined,
              isMovie ? undefined : tv.networks?.[0]?.name,
              detail.vote_average ? `★ ${detail.vote_average.toFixed(1)}` : undefined,
              isMovie ? 'Movie' : 'TV Show',
            ]}
            genres={detail.genres?.map((g) => g.name)}
            overview={detail.overview}
          />
          <ButtonRow>
            <ActionButton icon="play" label={playLabel} tint={colors.brand} primary preferredFocus onPress={playMain} />
            <ActionButton icon="list" label="Choose release" tint={colors.brand} onPress={chooseMain} />
            <ActionButton
              icon={listed ? 'checkmark' : 'add'}
              label={listed ? 'In My List' : 'My List'}
              tint={colors.brand}
              onPress={() => {
                toggleList({ tmdbId, type: kind, title, poster, year });
              }}
            />
            {isMovie ? (
              <ActionButton
                icon={movieProgress?.watched ? 'eye' : 'eye-outline'}
                label={movieProgress?.watched ? 'Watched' : 'Mark watched'}
                tint={colors.brand}
                onPress={() => markWatched({ tmdbId, type: 'movie', title, poster }, !movieProgress?.watched)}
              />
            ) : null}
          </ButtonRow>
          {streaming.length > 0 ? (
            <Text style={{ color: colors.textSecondary, fontSize: 14, marginTop: 16 }}>
              Also streaming on <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{streaming.slice(0, 6).join(', ')}</Text>
            </Text>
          ) : null}
        </View>

        {!isMovie && realSeasons.length ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 40, paddingVertical: 8 }}>
              {realSeasons.map((s) => {
                const on = season === s.season_number;
                return (
                  <FocusCard
                    key={s.id}
                    radius={18}
                    scale={1.05}
                    style={{ paddingHorizontal: 18, paddingVertical: 7, backgroundColor: on ? colors.brand : colors.surfaceAlt }}
                    onPress={() => setSeason(s.season_number)}
                  >
                    <Text style={{ color: on ? '#fff' : colors.textPrimary, fontSize: 14, fontWeight: '700' }}>
                      {s.season_number === 0 ? 'Specials' : `Season ${s.season_number}`}
                    </Text>
                  </FocusCard>
                );
              })}
            </ScrollView>
            <Row title="Episodes" accent={colors.brand} empty={episodes && !episodes.length ? 'No episodes listed.' : undefined}>
              {(episodes ?? []).map((ep) => {
                const p = watch.progress[progressKey('tv', tmdbId, ep.season_number, ep.episode_number)];
                const aired = !ep.air_date || ep.air_date <= today;
                return (
                  <EpisodeTile
                    key={ep.id}
                    title={`${ep.episode_number}. ${ep.name}`}
                    subtitle={p?.watched ? 'Watched' : p && p.position > 0 ? formatRemaining(p) : aired ? (ep.runtime ? `${ep.runtime}m` : undefined) : `Airs ${ep.air_date}`}
                    still={tmdbImageUrl(ep.still_path ?? undefined, 'w342')}
                    recyclingKey={`ep-${ep.id}`}
                    badge={p?.watched ? { icon: 'checkmark', color: colors.success } : undefined}
                    progress={!p?.watched && p?.duration ? p.position / p.duration : undefined}
                    dim={!aired}
                    onPress={aired ? () => go(episodeRequest(ep.season_number, ep.episode_number, ep)) : () => alert(ep.name, `Airs ${ep.air_date}.`)}
                    onLongPress={() =>
                      alert(`S${ep.season_number} E${ep.episode_number} · ${ep.name}`, ep.overview || undefined, [
                        { text: 'Choose release', onPress: () => go(episodeRequest(ep.season_number, ep.episode_number, ep), true) },
                        {
                          text: p?.watched ? 'Mark unwatched' : 'Mark watched',
                          onPress: () =>
                            markWatched(
                              { tmdbId, type: 'tv', title, poster, season: ep.season_number, episode: ep.episode_number, episodeTitle: ep.name },
                              !p?.watched
                            ),
                        },
                        { text: 'Cancel', style: 'cancel' },
                      ])
                    }
                  />
                );
              })}
            </Row>
          </>
        ) : null}

        {people.length > 0 ? (
          <Row title="Cast & Crew" accent={colors.sectionGreen}>
            {people.map((c, i) => (
              <PosterTile
                key={`${c.id}-${c.role}-${i}`}
                title={c.name}
                subtitle={c.role || undefined}
                poster={tmdbImageUrl(c.profile_path, 'w185')}
                recyclingKey={`person-${c.id}`}
                onPress={() => router.push(`/discover/person/${c.id}` as never)}
              />
            ))}
          </Row>
        ) : null}
        <DiscoverPosterRow
          title="More Like This"
          items={recommendations.map((r) => ({
            id: r.id,
            title: isMovie ? (r as TmdbMovie).title : (r as TmdbTv).name,
            posterUrl: tmdbImageUrl(r.poster_path),
            rating: r.vote_average,
          }))}
          onPressItem={(item) => router.push(`/discover/${kind}/${item.id}` as never)}
        />
      </ScrollView>
    </View>
  );
}
