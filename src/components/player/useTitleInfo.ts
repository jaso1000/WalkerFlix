// What the player shows about a title besides the file: its logo, this episode, the next one, and its intro and credits.
import { useEffect, useState } from 'react';
import { titleLogo, tmdbApi } from '../../api/tmdb';
import { useServers } from '../../context/ServersContext';
import { apiFetch } from '../../lib/backendApi';
import { NextEpisode, nextEpisode } from '../../lib/nextEpisode';
import type { PlayRequest } from '../../lib/playSession';
import type { Segments } from './types';

export interface TitleInfo {
  segs: Segments;
  next: NextEpisode | null;
  logo: { uri: string; aspect: number } | null;
  airDate?: string;
  runtime?: number;
}

export function useTitleInfo(request: PlayRequest, isEpisode: boolean): TitleInfo {
  const { servers } = useServers();
  const [segs, setSegs] = useState<Segments>({});
  const [next, setNext] = useState<NextEpisode | null>(null);

  useEffect(() => {
    const q = new URLSearchParams({ tmdb: String(request.tmdbId) });
    if (request.imdbId) q.set('imdb', request.imdbId);
    if (request.tvdbId) q.set('tvdb', String(request.tvdbId));
    if (isEpisode) {
      q.set('season', String(request.season));
      q.set('episode', String(request.episode));
    }
    apiFetch<Segments>(`/api/segments?${q}`)
      .then((x) => setSegs(x ?? {}))
      .catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Plex-style header: the title's logo, and this episode's air date/length.
  const [episode, setEpisode] = useState<{ airDate?: string; runtime?: number }>({});
  const [logo, setLogo] = useState<{ uri: string; aspect: number } | null>(null);
  useEffect(() => {
    const tmdb = servers.tmdb;
    if (!tmdb) return;
    let cancelled = false;
    titleLogo(tmdb, request.type, request.tmdbId)
      .then((l) => !cancelled && l && setLogo(l))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [servers.tmdb]); // eslint-disable-line react-hooks/exhaustive-deps

  // The next aired episode (this season, else the first of the next one).
  useEffect(() => {
    const tmdb = servers.tmdb;
    if (!isEpisode || !tmdb) return;
    let cancelled = false;
    void (async () => {
      const { current: me, next: found } = await nextEpisode(tmdb, request.tmdbId, request.season!, request.episode!);
      if (!cancelled && me) setEpisode({ airDate: me.air_date ?? undefined, runtime: me.runtime ?? undefined });
      if (cancelled || !found) return;
      setNext(found);
      if (found.image) return;
      const show = await tmdbApi.tvDetail(tmdb, request.tmdbId).catch(() => null);
      if (!cancelled && show?.backdrop_path) setNext({ ...found, image: show.backdrop_path });
    })();
    return () => {
      cancelled = true;
    };
  }, [servers.tmdb]); // eslint-disable-line react-hooks/exhaustive-deps

  return { segs, next, logo, ...episode };
}
