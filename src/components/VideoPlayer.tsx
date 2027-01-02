// WalkerFlix's own player in the browser. expo-video puts the <video> on the page; everything on top is ours,
// and the parts of that are in player/: the bars along the top and bottom, menus, stats for nerds, up next,
// taps, and feeding the stream to the browser. This is what they all go by: what's playing, from where, jumps,
// changing track or quality, and carrying on when the stream breaks.
//
// The server converts the audio to AAC on the fly (server/src/streamRoutes.ts) because browsers can't play
// TrueHD/DTS/Dolby Digital. That stream can't be seeked, so a jump asks the server for a new one starting
// there, and the position shown is `offset` + the stream's own time. The server also reports the file's audio
// and subtitle tracks, which a browser can't list. Text subtitles arrive as WebVTT from the same server
// stream and are drawn here; picture subtitles (Blu-ray PGS) are burned into the video by the server.
//
// Progress is saved every 10 s, when leaving, and at the end (then it goes back).
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEventListener } from 'expo';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { useServers } from '../context/ServersContext';
import { apiFetch } from '../lib/backendApi';
import { enterFullscreen, exitFullscreen, isFullscreen, videoFullscreen, videoWords } from '../lib/fullscreen';
import { hevcBroke, playsHevc } from '../lib/webHevc';
import { AirAddress, airAddress, airPlayHere, carriesOn, endAir, onTv, setCarry, showTvs, watchTv } from '../lib/airplay';
import { castFilm, connectCast, loadCast, useCast } from '../lib/cast';
import type { NextEpisode } from '../lib/nextEpisode';
import { PlayClock } from '../lib/playClock';
import { mobileLimits, releaseToKeep } from '../lib/playbackPrefs';
import { PlayRequest, setPlayRequest } from '../lib/playSession';
import { getTrackPrefs, sameLang, saveTrackPrefs, TrackPrefs, usePlayerPrefs } from '../lib/subtitlePrefs';
import { reportFailed, StreamReady } from '../lib/stream';
import { recordProgress } from '../lib/watchState';
import { colors } from '../theme/colors';
import { isTv, onTimeline, tvShows4k, tvShowsHdr, tvTakesDolby, useRemote } from '../tv/tv';
import { betterTrack, directAddress, directWords, endDirect, pickTrack, playsDirect } from '../tv/direct';
import { BottomBar } from './player/BottomBar';
import { CentreButtons } from './player/CentreButtons';
import { ErrorPanel } from './player/ErrorPanel';
import { Feed, mseSupported, onlyManaged, startFeed } from './player/feed';
import { PeekBar } from './player/PeekBar';
import { MenuItem, PlayerMenu, settingsItems } from './player/PlayerMenu';
import { StatsPanel } from './player/StatsPanel';
import { StillWatching } from './player/StillWatching';
import { styles } from './player/styles';
import { SubtitleText } from './player/SubtitleText';
import { TopBar } from './player/TopBar';
import type { Cue, MenuName, Probe, Quality, Segment, SoundSent } from './player/types';
import { UpNextCard } from './player/UpNextCard';
import { useStats } from './player/useStats';
import { useSubtitleWords } from './player/useSubtitleWords';
import { useTaps } from './player/useTaps';
import { useTitleInfo } from './player/useTitleInfo';
import { clock, onFastNetwork, QUALITY_LONG, serverAudioLabel, subLabel } from './player/words';

const SAVE_EVERY_MS = 10_000;
const HIDE_AFTER_MS = isTv ? 5000 : 3500;
/** What a TV can take that a browser elsewhere can't be trusted to. */
const TV_TAKES = isTv ? `${tvShows4k() ? '&tall=1' : ''}${tvShowsHdr() ? '&hdr=1' : ''}${tvTakesDolby() ? `&sound=${tvTakesDolby()}` : ''}` : '';

// Your audio/subtitle language choices, remembered for next time (like Wholphin / Plex).
const savePrefs = (p: TrackPrefs) => void saveTrackPrefs(p);
const RESUME_BACK_S = 5;

// Up next shows when the end credits start (or this long before the end if they're not known),
// counts down, then plays the next episode. After a few auto-played episodes in a row with nothing
// touched it asks "Are you still watching?" instead (so it doesn't play all night). Whether, how long
// and how many are in Settings > Playback & Quality.
const UP_NEXT_FALLBACK_S = 40;
let autoPlaysInARow = 0;

/** Back to where it was opened from, if there is one. */
const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

export function VideoPlayer({ stream, request, showClose = true }: { stream: StreamReady; request: PlayRequest; showClose?: boolean }) {
  // Browser quality (server-side): auto shrinks heavy files; see server/src/streamRoutes.ts.
  const [quality, setQuality] = useState<Quality>('auto');
  // What the server says it's sending: 'original', or converted to this height.
  const [sent, setSent] = useState<Quality | null>(null);
  const [sound, setSound] = useState<SoundSent>('aac');
  // The TV's own player has the file as it is (src/tv/direct.ts). `off`: it was given this one, and couldn't.
  const direct = useRef<{ on: boolean; off: boolean; not: Set<number>; v?: HTMLVideoElement; token?: string; url?: string; timer?: ReturnType<typeof setTimeout> }>({ on: false, off: false, not: new Set() });
  const [own, setOwn] = useState(false);
  const qualityRef = useRef<Quality>('auto');
  // Web subtitles: the server track index (-1 off) and a fresh session id per stream request.
  const subRef = useRef(-1);
  const audioDelayRef = useRef(0);
  const sidRef = useRef('');
  // The TV said it takes Dolby sound, and then couldn't play it.
  const noDolby = useRef(false);
  const dolbyNow = useRef(false);
  const sourceFor = useCallback(
    (start: number, audio: number) => {
      sidRef.current = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      // Only Auto: a quality picked in the player is meant.
      const cell = qualityRef.current === 'auto' ? mobileLimits() : null;
      const fit = cell ? `${cell.maxHeight ? `&maxh=${cell.maxHeight}` : ''}${cell.maxMbps ? `&mbps=${cell.maxMbps}` : ''}` : '';
      return `/api/stream/${stream.profileId}/play?path=${encodeURIComponent(stream.path)}&start=${Math.floor(start)}&audio=${audio}&q=${qualityRef.current}${qualityRef.current === 'auto' && onFastNetwork() ? '&net=fast' : ''}${playsHevc() ? '&hevc=1' : ''}${noDolby.current ? TV_TAKES.replace(/&sound=\w+/, '') : TV_TAKES}${fit}&sub=${subRef.current}&sid=${sidRef.current}&adelay=${Math.round(audioDelayRef.current * 1000)}`;
    },
    [stream.profileId, stream.path, stream.url]
  );
  const title = request.episodeTitle ?? request.title;

  const player = useVideoPlayer(null, (p) => {
    p.timeUpdateEventInterval = 0.25;
    p.keepScreenOnWhilePlaying = true;
  });

  // Resuming starts a few seconds early so you catch the line you stopped on.
  const resumeAt = request.startAt && request.startAt > 30 ? request.startAt - RESUME_BACK_S : (request.startAt ?? 0);
  const [offset, setOffset] = useState(resumeAt);
  const [subZero, setSubZero] = useState(resumeAt); // film time the server's subtitle times count from
  const [time, setTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(0);
  const [probe, setProbe] = useState<Probe | null>(null);
  const probeRef = useRef<Probe | null>(null);
  const [audioIndex, setAudioIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  // Phone browsers refuse to start video with sound unless you've just tapped something - and the
  // tap on Play was seconds ago (release search, stream set-up). When that happens the video sits
  // on its first frame, so offer a big "Tap to play" (a fresh tap is allowed to start it).
  const [blocked, setBlocked] = useState(false);
  const startedOnce = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [controls, setControls] = useState(true);
  const [menu, setMenu] = useState<MenuName | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [skipFlash, setSkipFlash] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [subIndex, setSubIndex] = useState(-1);
  const [cues, setCues] = useState<Cue[]>([]);
  const [stats, setStats] = useState(false);
  const [prefs, updatePrefs] = usePlayerPrefs();
  const [audioDelay, setAudioDelay] = useState(0); // web: + = audio later

  const position = offset + time;
  const duration = (probe?.duration) || playerDuration || (request.runtimeMinutes ? request.runtimeMinutes * 60 : 0);
  const posRef = useRef({ position, duration });
  posRef.current = { position, duration };
  const lastSaved = useRef(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // --- Web: ask the server what's in the file, then start on the default audio track. ---
  useEffect(() => {
    let cancelled = false;
    apiFetch<Probe>(`/api/stream/${stream.profileId}/probe?path=${encodeURIComponent(stream.path)}`)
      .catch(() => null)
      .then(async (p) => {
        const prefs = await getTrackPrefs();
        if (cancelled) return;
        setProbe(p);
        probeRef.current = p;
        const byLang = prefs.audioLang ? (p?.audio.findIndex((a) => sameLang(a.language, prefs.audioLang)) ?? -1) : -1;
        const def = betterTrack(p?.audio ?? [], byLang >= 0 ? byLang : Math.max(0, p?.audio.findIndex((a) => a.default) ?? 0));
        setAudioIndex(def);
        // Subtitles: your last choice of language (text tracks first), else a forced track in the
        // audio's language (the foreign-dialogue-only kind), else off.
        // Picture subtitles (Blu-ray PGS) would need burning in, which this CPU can't do in real time.
        const subs = (p?.subs ?? []).filter((x) => !x.image);
        const audioLang = p?.audio[def]?.language;
        const wanted =
          prefs.subLang === null
            ? undefined
            : prefs.subLang
              ? (subs.find((x) => sameLang(x.language, prefs.subLang) && !x.forced && !x.image) ?? subs.find((x) => sameLang(x.language, prefs.subLang) && !x.forced))
              : subs.find((x) => x.forced && x.language === audioLang && !x.image);
        subRef.current = wanted?.index ?? -1;
        setSubIndex(subRef.current);
        if (airPlayHere()) {
          const a = airAddress(stream.profileId, stream.path)
            .then((x) => {
              if (cancelled) endAir(stream.profileId, x);
              else airRef.current = x;
            })
            .catch(() => undefined);
          if (carriesOn()) {
            await a;
            if (cancelled) return;
            if (airRef.current) return startAir(resumeAt, def, 12_000);
          }
        }
        loadConverted(resumeAt, def);
      });
    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const playClock = useRef(new PlayClock()).current;
  const record = useCallback(
    (p: number, d: number) =>
      recordProgress(
        {
          tmdbId: request.tmdbId,
          type: request.type,
          title: request.title,
          poster: request.poster,
          season: request.season,
          episode: request.episode,
          episodeTitle: request.episodeTitle,
          imdbId: request.imdbId,
          tvdbId: request.tvdbId,
          year: request.year,
          runtimeMinutes: request.runtimeMinutes,
          release: releaseToKeep(request, stream.release),
          position: p,
          duration: d,
        },
        playClock.read()
      ),
    [request, stream.release]
  );
  const leaving = useRef(false);
  const gone = useRef(false);
  // Web: start the server stream at `at` (through MSE where the browser has it).
  const feedRef = useRef<Feed | null>(null);
  // Set further down (it needs restart()): carries on after the stream breaks.
  const recoverRef = useRef<(message: string, cantShow?: boolean) => void>((m) => setError(m));
  const stuckRef = useRef<() => void>(() => undefined);
  const stuckAt = useRef<number | null>(null);
  const recovering = useRef<ReturnType<typeof setTimeout> | null>(null);
  const breaks = useRef<number[]>([]);
  // AirPlay (see lib/airplay.ts). `airing`: playing the TV's address, whether or not a TV has been picked yet.
  const airRef = useRef<AirAddress | null>(null);
  const airing = useRef(false);
  const airTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [air, setAir] = useState(false);
  const [tvOn, setTvOn] = useState(false);
  const loadAir = (at: number, audio: number) => {
    const v = document.querySelector('video');
    const a = airRef.current;
    if (!v || !a) return;
    feedRef.current?.stop();
    feedRef.current = null;
    if (recovering.current) clearTimeout(recovering.current);
    recovering.current = null;
    setSent(null);
    setError(null);
    setCues([]);
    v.disableRemotePlayback = false;
    const sub = subRef.current;
    const src = `${a.url}?audio=${audio}${sub >= 0 ? `&sub=${sub}` : ''}`;
    v.addEventListener(
      'loadedmetadata',
      () => {
        if (!airing.current || !v.src.endsWith(src)) return;
        if (at > 0) v.currentTime = at;
        // From here on the video's own time is the film's.
        setOffset(0);
        setSubZero(0);
        setTime(at);
        for (const t of Array.from(v.textTracks ?? [])) t.mode = 'showing';
      },
      { once: true }
    );
    v.src = src;
    v.load();
    void v.play().catch(() => undefined);
  };
  /** Changes to the TV's address. Without a TV after `wait`, changes back. */
  const startAir = (at: number, audio: number, wait: number) => {
    airing.current = true;
    setAir(true);
    setOffset(at);
    setTime(0);
    loadAir(at, audio);
    if (airTimer.current) clearTimeout(airTimer.current);
    airTimer.current = setTimeout(() => !onTv(document.querySelector('video')) && endAirRef.current(), wait);
  };
  const endAirRef = useRef<() => void>(() => undefined);
  /** The TV's own player shows no subtitles: fetched from `at`, and drawn here. */
  const wordsFrom = (at: number) => {
    const sid = (sidRef.current = Math.random().toString(36).slice(2, 12) + Date.now().toString(36));
    setCues([]);
    if (subRef.current < 0) return;
    void directWords(stream.profileId, stream.path, subRef.current, sid, Math.max(0, at - 10))
      .then((r) => sid === sidRef.current && direct.current.on && setSubZero(r.from))
      .catch(() => undefined);
  };
  const loadDirect = async (at: number, audio: number) => {
    const d = direct.current;
    const v = document.querySelector('video');
    if (!v) return;
    d.on = true;
    d.v = v;
    /** `all`: nothing in this file will, not only this track. */
    const usual = (all = true) => {
      if (!d.on || leaving.current) return;
      d.on = false;
      if (all) d.off = true;
      else d.not.add(audio);
      loadConverted(Math.max(at, posRef.current.position), audio);
    };
    try {
      if (!d.url) {
        const a = await directAddress(stream.profileId, stream.path);
        if (gone.current) return endDirect(stream.profileId, a.token);
        Object.assign(d, a);
      }
    } catch {
      return usual(); // not one this account gets untouched
    }
    if (!d.on || gone.current) return;
    setError(null);
    setSent('original');
    setSound('same');
    setOwn(true);
    const src = d.url!;
    v.addEventListener(
      'loadedmetadata',
      () => {
        if (!d.on || !v.src.endsWith(src)) return;
        if (!pickTrack(v, audio, probeRef.current?.audio ?? [])) return usual(false);
        if (at > 0) v.currentTime = at;
        // From here on the video's own time is the film's.
        setOffset(0);
        setTime(at);
      },
      { once: true }
    );
    v.src = src;
    v.load();
    void v.play().catch(() => undefined);
    wordsFrom(at);
    d.timer = setTimeout(() => v.readyState < 3 && v.currentTime <= at + 0.5 && usual(), 30_000);
  };
  const loadConverted = (at: number, audio: number) => {
    if (airing.current) return loadAir(at, audio);
    feedRef.current?.stop();
    feedRef.current = null;
    const d = direct.current;
    clearTimeout(d.timer);
    const asItIs = qualityRef.current === 'auto' || qualityRef.current === 'original';
    if (!d.off && !d.not.has(audio) && asItIs && !audioDelayRef.current && playsDirect(stream.fileName, probeRef.current, audio)) return void loadDirect(at, audio);
    d.on = false;
    setOwn(false);
    const url = sourceFor(at, audio);
    const v = typeof document !== 'undefined' ? document.querySelector('video') : null;
    if (v && mseSupported()) {
      // Attach the MSE source to the <video> ourselves. Going through player.replace() also puts it
      // in expo-video's own `src` prop, and the re-render then sets the same address on the element a
      // second time - which reloads it, and a MediaSource can only be attached once ("Format error").
      const sid = sidRef.current;
      const used = (bytes: number) => apiFetch(`/api/stream/${stream.profileId}/used`, { method: 'POST', body: { sid, bytes } });
      const feed = startFeed(`${url}&hold=1`, at, used, (m, cantShow) => recoverRef.current(m, cantShow), () => stuckRef.current(), (began, subsAt, sent, sound) => {
        setSent(sent as Quality | null);
        setSound((sound as SoundSent | null) ?? 'aac');
        dolbyNow.current = !!sound && sound !== 'aac';
        setOffset(began);
        setSubZero(subsAt);
      });
      feedRef.current = feed;
      setError(null);
      v.pause();
      if (onlyManaged()) v.disableRemotePlayback = true; // it won't open otherwise
      v.src = feed.src;
      v.load();
      void v.play().catch(() => undefined);
      return;
    }
    player.replace({ uri: url, metadata: { title } });
    player.play();
  };
  useEffect(
    () => () => {
      feedRef.current?.stop();
      // A jump still to come would otherwise start this film again in the next one's player.
      for (const t of [recovering, airTimer, skipTimer, adTimer, hideTimer, flashTimer]) if (t.current) clearTimeout(t.current);
      if (airRef.current) endAir(stream.profileId, airRef.current);
      gone.current = true;
      clearTimeout(direct.current.timer);
      // A TV has one decoder, and keeps it busy until the film's taken away.
      if (direct.current.on) direct.current.v?.removeAttribute('src');
      if (direct.current.on) direct.current.v?.load();
      if (direct.current.token) endDirect(stream.profileId, direct.current.token);
    },
    []
  );
  useEffect(() => {
    const v = airPlayHere() ? document.querySelector('video') : null;
    if (!v) return;
    return watchTv(v, (on) => {
      setTvOn(on);
      setCarry(on);
      if (!airing.current) return;
      if (on && airTimer.current) clearTimeout(airTimer.current);
      // Changing the film can say it stopped, just for a moment.
      if (!on) airTimer.current = setTimeout(() => !onTv(v) && endAirRef.current(), 2000);
    });
  }, []);

  const save = useCallback(() => {
    const { position: p, duration: d } = posRef.current;
    if (!d || !Number.isFinite(d) || leaving.current) return;
    record(p, d);
  }, [record]);

  useEventListener(player, 'sourceLoad', () => {
    setPlayerDuration(player.duration || 0);
  });
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    setTime(currentTime);
    playClock.tick(currentTime);
    if (Date.now() - lastSaved.current > SAVE_EVERY_MS) {
      lastSaved.current = Date.now();
      save();
    }
  });
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    setPlaying(isPlaying);
    if (isPlaying) {
      startedOnce.current = true;
      setBlocked(false);
    }
  });
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const id = setInterval(() => {
      if (startedOnce.current) return clearInterval(id);
      const v = document.querySelector('video');
      if (v && v.paused && v.readyState >= 2) setBlocked(true);
    }, 1000);
    return () => clearInterval(id);
  }, []);
  const tapToPlay = () => {
    const v = typeof document !== 'undefined' ? document.querySelector('video') : null;
    if (v) void v.play().catch(() => undefined);
    else player.play();
    setBlocked(false);
  };
  useEventListener(player, 'statusChange', ({ status, error: err }) => {
    setLoading(status === 'loading' || status === 'idle');
    if (status === 'error') recoverRef.current(err?.message ?? 'The video couldn’t be played.');
  });
  useEventListener(player, 'playToEnd', () => {
    if (nextRef.current && autoNextRef.current) {
      playNextRef.current(true);
      return;
    }
    save();
    router.back();
  });
  useEffect(() => () => save(), []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(loadCast, []);

  // --- Skip intro / up next ---
  const { servers } = useServers();
  const isEpisode = request.type === 'tv' && request.season !== undefined && request.episode !== undefined;
  const info = useTitleInfo(request, isEpisode);
  const { segs, next } = info;
  const nextRef = useRef<NextEpisode | null>(null);
  nextRef.current = next;
  // "Are you still watching?" is up, and playback is paused.
  const [asking, setAsking] = useState(false);
  const askingRef = useRef(false);
  askingRef.current = asking;
  const [upNextHidden, setUpNextHidden] = useState(false);
  const [countdown, setCountdown] = useState(prefs.nextAfter);
  const autoNextRef = useRef(true);
  autoNextRef.current = prefs.autoPlay && !upNextHidden;

  // Any button press means someone's awake: reset the auto-play count.
  const userActed = useCallback(() => {
    autoPlaysInARow = 0;
  }, []);

  const playNext = useCallback(
    (auto: boolean) => {
      const n = nextRef.current;
      if (!n || leaving.current) return;
      if (auto && prefs.stillAfter > 0 && autoPlaysInARow >= prefs.stillAfter) {
        setAsking(true);
        setMenu(null);
        player.pause();
        save();
        return;
      }
      const d = posRef.current.duration;
      if (d) record(d, d); // finished this one
      leaving.current = true;
      autoPlaysInARow = auto ? autoPlaysInARow + 1 : 0;
      setPlayRequest({
        type: 'tv',
        tmdbId: request.tmdbId,
        title: request.title,
        poster: request.poster,
        year: request.year,
        imdbId: request.imdbId,
        tvdbId: request.tvdbId,
        season: n.season,
        episode: n.episode,
        episodeTitle: n.name,
        runtimeMinutes: n.runtime ?? request.runtimeMinutes,
      });
      router.replace({ pathname: '/player', params: { ep: `${n.season}x${n.episode}` } } as never);
    },
    [record, request, prefs.stillAfter, player, save]
  );
  // Marks this release as no good and lets Play find the next one, from the same spot.
  const tryAnother = useCallback(async () => {
    if (leaving.current) return;
    const at = posRef.current.position;
    save();
    leaving.current = true;
    await reportFailed(stream.profileId, stream.release, at > 60 ? `Stopped playing at ${clock(at)}` : 'Wouldn’t play');
    setPlayRequest({ ...request, release: undefined, chosen: undefined, startAt: at > 5 ? at : request.startAt });
    router.replace({ pathname: '/player', params: { again: String(Date.now()) } } as never);
  }, [request, stream, save]);
  const playNextRef = useRef(playNext);
  playNextRef.current = playNext;

  const inSeg = (g?: Segment) => !!g && g.end !== null && position >= g.start && position < g.end - 1;
  const skipTarget = inSeg(segs.intro) ? { label: 'Skip intro', to: segs.intro!.end! } : inSeg(segs.recap) ? { label: 'Skip recap', to: segs.recap!.end! } : null;
  const creditsAt = segs.credits && duration && segs.credits.start > duration * 0.6 ? segs.credits.start : duration - UP_NEXT_FALLBACK_S;
  const showUpNext = !!next && duration > 300 && position >= creditsAt && position < duration && !upNextHidden && !error;
  useEffect(() => {
    if (!showUpNext) {
      setCountdown(prefs.nextAfter);
      return;
    }
    if (!prefs.autoPlay || !playing) return;
    const id = setInterval(() => setCountdown((c) => c - 1), 1000);
    return () => clearInterval(id);
  }, [showUpNext, prefs.autoPlay, prefs.nextAfter, playing]);
  useEffect(() => {
    if (showUpNext && prefs.autoPlay && countdown <= 0 && !askingRef.current) playNext(true);
  }, [countdown, showUpNext, prefs.autoPlay, playNext]);

  // --- Controls ---
  // Until when a skip keeps the controls down: only the slim bar shows, even while the new spot loads.
  const quiet = useRef(0);
  const poke = useCallback(() => {
    quiet.current = 0;
    setControls(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControls(false), HIDE_AFTER_MS);
  }, []);
  useEffect(() => {
    const left = quiet.current - Date.now();
    if (left > 0 && !menu && scrub === null && !tvOn) {
      if (playing) return;
      const t = setTimeout(() => setControls(true), left);
      return () => clearTimeout(t);
    }
    if (!playing || menu || scrub !== null || tvOn) {
      setControls(true);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    } else poke();
  }, [playing, menu, scrub, tvOn, poke]);

  // Web: a new server stream from `at` (jumps, audio/subtitle/quality changes).
  const restart = useCallback(
    (at: number, audio: number) => {
      setOffset(at);
      setSubZero(at);
      setTime(0);
      setCues([]);
      loadConverted(at, audio);
    },
    [player, sourceFor, title] // eslint-disable-line react-hooks/exhaustive-deps
  );
  // The browser stops for good at a frame it can't decode, or when the connection drops. Pick up from
  // the same spot instead - for a bad frame, with the server converting the video (its decoder copes
  // with damage), then a little further on each time. Only a stream that keeps breaking shows the error.
  recoverRef.current = (message, cantShow) => {
    if (airing.current) {
      setNote('AirPlay couldn’t play it. The TV has to be able to reach this address by itself.');
      setTimeout(() => setNote(null), 9000);
      return endAirRef.current();
    }
    // Its own player wouldn't have it: the usual way, from the same spot.
    if (direct.current.on) {
      direct.current.on = false;
      direct.current.off = true;
      setLoading(true);
      return restart(posRef.current.position, audioIndex);
    }
    if (recovering.current) return;
    const now = Date.now();
    breaks.current = [...breaks.current.filter((t) => now - t < 60_000), now];
    const n = breaks.current.length;
    if (n > 4) return setError(message);
    // A dropped connection just needs asking again; a picture the browser choked on needs more.
    const undecodable = cantShow || (typeof document !== 'undefined' && !!document.querySelector('video')?.error);
    // The sound first: plain stereo, before giving up on the picture.
    if (undecodable && dolbyNow.current && !noDolby.current) {
      noDolby.current = true;
      breaks.current = [];
      setLoading(true);
      return restart(posRef.current.position, audioIndex);
    }
    const at = posRef.current.position + (undecodable ? (n - 1) * 5 : 0);
    feedRef.current?.stop();
    setLoading(true);
    recovering.current = setTimeout(() => {
      recovering.current = null;
      if (undecodable && (qualityRef.current === 'auto' || qualityRef.current === 'original')) {
        if (probe?.video?.codec === 'hevc') hevcBroke();
        qualityRef.current = '1080';
        setQuality('1080');
      }
      restart(at, audioIndex);
    }, n * 1000);
  };
  // Back to playing it here, with a new address ready for next time.
  endAirRef.current = () => {
    if (!airing.current || leaving.current) return;
    airing.current = false;
    setCarry(false);
    setAir(false);
    if (airTimer.current) clearTimeout(airTimer.current);
    const old = airRef.current;
    airRef.current = null;
    if (old) {
      endAir(stream.profileId, old);
      void airAddress(stream.profileId, stream.path).then((x) => (airRef.current = x)).catch(() => undefined);
    }
    restart(posRef.current.position, audioIndex);
  };
  const airPlay = () => {
    const v = document.querySelector('video');
    if (!v) return;
    if (!airing.current) {
      if (!airRef.current) return;
      save();
      startAir(posRef.current.position, audioIndex, 60_000);
    }
    showTvs(v);
    poke();
  };
  // Loaded, but it won't move: the same spot again. Stuck there twice, the server converts it instead.
  stuckRef.current = () => {
    if (recovering.current) return;
    const { position: here } = posRef.current;
    const again = stuckAt.current !== null && Math.abs(here - stuckAt.current) < 30;
    stuckAt.current = here;
    if (again && (qualityRef.current === 'auto' || qualityRef.current === 'original')) {
      qualityRef.current = '1080';
      setQuality('1080');
    }
    setLoading(true);
    restart(here, audioIndex);
  };
  const seekTo = useCallback(
    (t: number) => {
      const d = posRef.current.duration;
      const target = Math.max(0, d ? Math.min(t, d - 2) : t);
      if (direct.current.on) {
        const v = document.querySelector('video');
        if (v) v.currentTime = target;
        setTime(target);
        if (subRef.current >= 0) wordsFrom(target);
      } else if (!airing.current) {
        restart(target, audioIndex);
      } else {
        player.currentTime = target;
      }
    },
    [player, restart, audioIndex]
  );
  // Skips add up while you keep tapping (double-tap, tap-tap-tap = 30 s), then jump once - on the
  // web every jump is a new server stream, so this avoids starting one per tap.
  const pendingSkip = useRef(0);
  const skipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skip = useCallback(
    (by: number, slim = false) => {
      pendingSkip.current += by;
      const total = pendingSkip.current;
      setSkipFlash(total > 0 ? `+${total}s` : `${total}s`);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setSkipFlash(null), 900);
      if (skipTimer.current) clearTimeout(skipTimer.current);
      skipTimer.current = setTimeout(
        () => {
          const amount = pendingSkip.current;
          pendingSkip.current = 0;
          seekTo(posRef.current.position + amount);
        },
        550
      );
      if (slim) quiet.current = Date.now() + 8000;
      else poke();
    },
    [seekTo, poke]
  );
  const toggle = useCallback(() => {
    if (player.playing) player.pause();
    else player.play();
    poke();
  }, [player, poke]);

  const pickQuality = (q: Quality) => {
    setQuality(q);
    qualityRef.current = q;
    setMenu(null);
    restart(posRef.current.position, audioIndex);
  };

  const pickServerAudio = (i: number) => {
    setAudioIndex(i);
    setMenu(null);
    savePrefs({ audioLang: probe?.audio[i]?.language });
    if (direct.current.on && direct.current.v && playsDirect(stream.fileName, probe, i) && pickTrack(direct.current.v, i, probe?.audio ?? [])) return;
    restart(posRef.current.position, i);
  };

  const pickServerSub = (i: number) => {
    subRef.current = i;
    setSubIndex(i);
    setMenu(null);
    const t = probe?.subs.find((x) => x.index === i);
    if (!t?.forced) savePrefs({ subLang: t ? (t.language ?? '') : null });
    if (direct.current.on) return wordsFrom(posRef.current.position);
    restart(posRef.current.position, audioIndex);
  };

  const activeSub = probe?.subs.find((x) => x.index === subIndex);
  useSubtitleWords(stream.profileId, sidRef, air || activeSub?.image ? undefined : activeSub, setCues);
  const [subDelay, setSubDelay] = useState(0); // web: + = subtitles later
  const cue = activeSub && !activeSub.image ? cues.find((c) => position - subDelay - subZero >= c.start && position - subDelay - subZero < c.end) : undefined;

  // Apple's own full-screen player (iPad Home Screen app): it gets the subtitles as a real track.
  const [appleFull, setAppleFull] = useState(false);
  useEffect(() => {
    if (!appleFull) return;
    const at = subZero + subDelay - offset;
    videoWords(activeSub && !activeSub.image ? cues.map((c) => ({ from: c.start + at, to: c.end + at, text: c.text })) : []);
    return () => videoWords(null);
  }, [appleFull, cues, activeSub, subZero, subDelay, offset]);

  // Web: keyboard shortcuts and fullscreen.
  const fullscreen = () => {
    if (typeof document === 'undefined' || videoFullscreen(setAppleFull)) return;
    if (isFullscreen()) exitFullscreen();
    else enterFullscreen();
  };
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (isTv) {
        // The remote is below. Back in a menu comes here as Escape.
        if (e.key !== 'Escape') return;
        if (menu) setMenu(null);
        else if (askingRef.current || error) router.back();
        return;
      }
      if (askingRef.current) return; // its buttons take the keys
      userActed();
      if (e.key === ' ' || e.key === 'k') toggle();
      else if (e.key === 'ArrowLeft' || e.key === 'j') skip(-10);
      else if (e.key === 'ArrowRight' || e.key === 'l') skip(30);
      else if (e.key === 'f') fullscreen();
      else if (e.key === 'm') {
        player.muted = !player.muted;
        setMuted(player.muted);
      }
      else if (e.key === 'Escape' && menu) setMenu(null);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle, skip, menu, player, error]);

  // --- The slim bar shown while skipping with the controls hidden ---
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showPeek = () => {
    setPeek(true);
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(false), 2500);
  };
  // Taps still being added up count already.
  const peekAt = Math.max(0, Math.min(duration || Infinity, position + pendingSkip.current));

  const [width, setWidth] = useState(0);
  const [shortScreen, setShortScreen] = useState(false);
  const { tapLayer, onSurfacePress } = useTaps({ width, controls, hideControls: () => setControls(false), poke, toggle, skip, showPeek, userActed });

  // A TV's remote. With the controls down, left and right skip with just the slim bar, like the Android TV app.
  useRemote((a, repeat) => {
    userActed();
    const jump = (by: number) => {
      if (!controls) showPeek();
      skip(by, !controls);
    };
    if (a === 'toggle') toggle();
    else if (a === 'play') player.play();
    else if (a === 'pause') player.pause();
    else if (a === 'stop') leave();
    else if (a === 'forward') jump(30);
    else if (a === 'rewind') jump(-10);
    else if (a === 'next') isEpisode && next && !repeat ? playNext(false) : jump(30);
    else if (a === 'previous') previous();
    else if (a === 'back') {
      if (repeat) return true;
      if (controls && playing) setControls(false);
      else leave();
    } else if (!controls) {
      if (a === 'left' || a === 'right') {
        if (showUpNext) return false; // between its buttons
        jump(a === 'left' ? -10 : 30);
      } else if (a === 'ok') {
        if (showUpNext || skipTarget) return false;
        if (!repeat) toggle();
      } else poke();
    } else {
      poke();
      if (!onTimeline()) return false;
      if (a === 'left' || a === 'right') jump(a === 'left' ? -10 : 30);
      else if (a === 'ok') !repeat && toggle();
      else return false;
    }
    return true;
  });

  // --- Chapters and previews ---
  const chapters = probe?.chapters ?? [];
  const chapterIdx = chapters.findIndex((c) => (scrub ?? position) >= c.start && (scrub ?? position) < c.end);

  const [note, setNote] = useState<string | null>(null);

  // Seek previews: a thumbnail of where you're scrubbing to, from the server (~2-3 s for parts
  // InfiniDysk has to fetch); chapter starts are fetched ahead so those are instant.
  const [thumbAt, setThumbAt] = useState<number | null>(null);
  useEffect(() => {
    if (scrub === null) {
      setThumbAt(null);
      return;
    }
    const id = setTimeout(() => setThumbAt(Math.round(scrub / 10) * 10), 250);
    return () => clearTimeout(id);
  }, [scrub, stream.profileId]);
  const thumbUrl = (t: number) => `/api/stream/${stream.profileId}/thumb?path=${encodeURIComponent(stream.path)}&t=${t}`;
  const scrubbing = useRef(false);
  scrubbing.current = scrub !== null;
  useEffect(() => {
    if (chapters.length < 2) return;
    let cancelled = false;
    void (async () => {
      for (const c of chapters) {
        if (cancelled) return;
        while (scrubbing.current && !cancelled) await new Promise((r) => setTimeout(r, 1000));
        await fetch(thumbUrl(Math.round(c.start / 10) * 10), { credentials: 'include' }).catch(() => undefined);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chapters.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Web: audio timing - the server shifts the audio, so a change restarts the stream (after a pause
  // in the button presses).
  const adTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changeAudioDelay = (by: number) => {
    audioDelayRef.current = Math.max(-10, Math.min(10, Math.round((audioDelayRef.current + by) * 10) / 10));
    setAudioDelay(audioDelayRef.current);
    if (adTimer.current) clearTimeout(adTimer.current);
    adTimer.current = setTimeout(() => restart(posRef.current.position, audioIndex), 900);
  };

  const effectiveQuality: Quality = sent
    ? sent
    : quality !== 'auto'
      ? quality
      : probe && ((!onFastNetwork() && probe.bitrate > 20_000_000) || (probe.video?.codec ?? 'h264') !== 'h264')
        ? '1080'
        : 'original';
  const statRows = useStats({ showing: stats, stream, request, position, duration, offset, probe, audio: probe?.audio[audioIndex], sub: activeSub, sending: effectiveQuality, sound, own, air, tvOn, segs });

  const touch = width < 700;
  // Keep controls clear of Android's system navigation - the gesture area or the 3-button bar, at the
  // bottom or (landscape phones) the side: the system's insets where it reports them, and at least
  // 24 px extra at the bottom on touch screens (phone browsers don't report them).
  const insets = useSafeAreaInsets();
  // With button navigation the inset is the bar itself (bottom, or the side in landscape on phones) -
  // left/right insets are applied to the side padding below.
  const bottomGap = Math.max(insets.bottom + (insets.bottom ? 8 : 0), touch ? 24 : 0);

  const menuItems: Record<MenuName, () => MenuItem[]> = {
    audio: () => (probe?.audio ?? []).map((a) => ({ key: String(a.index), label: serverAudioLabel(a), on: a.index === audioIndex, pick: () => pickServerAudio(a.index) })),
    subtitles: () => [
      { key: 'off', label: 'Off', on: subIndex < 0, pick: () => pickServerSub(-1) },
      ...(probe?.subs ?? []).filter((t) => !t.image).map((t) => ({ key: String(t.index), label: subLabel(t), on: t.index === subIndex, pick: () => pickServerSub(t.index) })),
    ],
    quality: () => (['auto', 'original', '1080', '720'] as const).map((q) => ({ key: q, label: QUALITY_LONG[q], on: q === quality, pick: () => pickQuality(q) })),
    settings: () => settingsItems({ prefs, updatePrefs, quality, stats, setStats, isEpisode, subDelay, setSubDelay, audioDelay, changeAudioDelay, setMenu }),
    chapters: () =>
      chapters.map((c, i) => ({
        key: String(i),
        label: `${clock(c.start)}   ${c.title}`,
        on: i === chapterIdx,
        pick: () => {
          setMenu(null);
          seekTo(c.start);
        },
      })),
  };

  // Casting: the film carries on there from the same spot, and this page becomes its remote (CastBar).
  const cast = useCast();
  const castThis = async () => {
    const was = player.playing;
    player.pause();
    if (!cast.connected && !(await connectCast())) return void (was && player.play());
    const at = posRef.current.position;
    save();
    leaving.current = true;
    const sound = probe?.audio[audioIndex];
    const words = probe?.subs.find((s) => s.index === subIndex);
    void castFilm(servers, stream, request, at, probe ? { audio: sound?.index, audioLang: sound?.language, sub: words && !words.image ? words.index : undefined, subLang: words ? (words.language ?? 'und') : null } : undefined);
    leave();
  };
  // Previous: start of this chapter (or the one before if you're just into it), else the start.
  const previous = () => {
    userActed();
    const i = chapters.findIndex((c) => position >= c.start && position < c.end);
    if (i < 0) return seekTo(0);
    seekTo(position - chapters[i].start > 3 || i === 0 ? chapters[i].start : chapters[i - 1].start);
  };
  const nextChapter = () => {
    userActed();
    const c = chapters.find((x) => x.start > position + 1);
    if (c) seekTo(c.start);
  };

  const toggleMute = () => {
    player.muted = !player.muted;
    setMuted(player.muted);
  };

  return (
    <View
      style={styles.wrap}
      onLayout={(e: LayoutChangeEvent) => {
        setWidth(e.nativeEvent.layout.width);
        setShortScreen(e.nativeEvent.layout.height < 480);
      }}
      {...({ onMouseMove: poke } as object)}
    >
      <StatusBar hidden />
      {/* A <video> ignores left/right/top/bottom and draws at its own size, so it needs an explicit
          100% x 100% on web or it spills out of the player (the controls then sit in a corner). */}
      <VideoView style={styles.video} player={player} nativeControls={false} contentFit="contain" allowsPictureInPicture playsInline />
      <Pressable style={StyleSheet.absoluteFill} onPress={onSurfacePress} tabIndex={isTv ? -1 : 0}>
        <View ref={tapLayer} style={StyleSheet.absoluteFill} />
      </Pressable>

      {loading && !error ? (
        <View style={styles.centre} pointerEvents="none">
          <View style={styles.spinner}>
            <ActivityIndicator size="large" color={colors.brand} />
          </View>
        </View>
      ) : null}
      {blocked && !error ? (
        <View style={[styles.centre, { zIndex: 5 }]}>
          <Pressable style={styles.tapToPlay} onPress={tapToPlay} accessibilityLabel="Play">
            <Ionicons name="play" size={44} color="#fff" style={{ marginLeft: 5 }} />
          </Pressable>
          <Text style={styles.tapHint}>Tap to play</Text>
        </View>
      ) : null}
      {skipFlash ? (
        // On the side that was tapped (like YouTube), clear of the play/pause buttons in the middle.
        <View
          style={[styles.centre, { alignItems: skipFlash.startsWith('-') ? 'flex-start' : 'flex-end', paddingHorizontal: Math.max(16, width / 6 - 50) }]}
          pointerEvents="none"
        >
          <View style={styles.flash}>
            <Text style={styles.flashText}>{skipFlash}</Text>
          </View>
        </View>
      ) : null}

      {cue ? <SubtitleText text={cue.text} prefs={prefs} small={width < 700} bottom={controls ? 130 : prefs.subPos === 'raised' ? 120 : peek ? 72 + bottomGap : 40} /> : null}

      {controls ? (
        <>
          <TopBar
            request={request}
            isEpisode={isEpisode}
            title={info}
            probe={probe}
            audio={probe?.audio[audioIndex]}
            sending={effectiveQuality}
            sound={sound}
            minutes={info.runtime ?? request.runtimeMinutes ?? (duration ? Math.round(duration / 60) : 0)}
            width={width}
            art={!playing || scrub !== null}
            onTv={tvOn}
            insets={insets}
            onAirPlay={airPlayHere() ? airPlay : undefined}
            onCast={cast.available ? () => void castThis() : undefined}
            onClose={showClose ? () => router.back() : undefined}
          />

          {isTv ? null : (
            <CentreButtons
              playing={playing}
              small={width < 500}
              onToggle={toggle}
              onPrevious={isEpisode ? previous : undefined}
              onNext={!isEpisode ? undefined : next ? () => playNext(false) : chapters.length ? nextChapter : null}
              previousLabel={chapters.length ? 'Previous chapter' : 'Back to the start'}
              nextLabel={next ? 'Next episode' : 'Next chapter'}
            />
          )}

          <BottomBar
            position={position}
            duration={duration}
            chapters={chapters}
            scrub={scrub}
            setScrub={setScrub}
            seekTo={seekTo}
            thumb={thumbAt !== null ? thumbUrl(thumbAt) : null}
            menu={menu}
            setMenu={setMenu}
            hasSubs={!!probe?.subs.some((t) => !t.image)}
            subsOn={subIndex >= 0}
            muted={muted}
            onMute={toggleMute}
            quality={quality}
            width={width}
            onFullscreen={touch || isTv ? undefined : fullscreen}
            tv={isTv ? { playing, oneTrack: (probe?.audio.length ?? 0) < 2, onToggle: toggle, onSkip: skip, onNext: isEpisode && next ? () => playNext(false) : undefined } : undefined}
            bottomGap={bottomGap}
            insets={insets}
          />
        </>
      ) : null}

      {note ? (
        <View style={styles.note} pointerEvents="none">
          <Text style={styles.noteText}>{note}</Text>
        </View>
      ) : null}

      {skipTarget && !showUpNext ? (
        <Pressable
          style={[styles.skipIntro, { bottom: (controls ? 120 : peek ? 72 : 40) + bottomGap, right: 24 + insets.right }]}
          onPress={() => {
            userActed();
            seekTo(skipTarget.to);
          }}
        >
          <Text style={styles.skipIntroText}>{skipTarget.label}</Text>
          <Ionicons name="play-skip-forward" size={16} color="#fff" />
        </Pressable>
      ) : null}

      {showUpNext && next && !asking ? (
        <UpNextCard
          next={next}
          short={shortScreen}
          playText={playing && prefs.autoPlay ? `Play now · ${Math.max(0, countdown)}` : 'Play now'}
          bottom={(controls ? 120 : peek ? 72 : 40) + bottomGap}
          insets={insets}
          onPlay={() => playNext(false)}
          onHide={() => setUpNextHidden(true)}
        />
      ) : null}

      {peek && !controls ? <PeekBar at={peekAt} duration={duration} bottomGap={bottomGap} insets={insets} /> : null}

      {stats ? <StatsPanel rows={statRows} insets={insets} onClose={() => setStats(false)} /> : null}

      {menu ? <PlayerMenu menu={menu} items={menuItems[menu]()} bottom={100 + bottomGap} insets={insets} onClose={() => setMenu(null)} /> : null}

      {asking && next ? <StillWatching title={request.title} next={next} onYes={() => playNext(false)} /> : null}
      {error ? <ErrorPanel error={error} fileName={stream.fileName} onAnother={tryAnother} /> : null}
    </View>
  );
}
