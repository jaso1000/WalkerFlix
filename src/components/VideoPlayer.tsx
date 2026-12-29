// WalkerFlix's own player, used on phones/tablets and the web (the TV keeps ExoPlayer's controls,
// which already work with a D-pad). expo-video does the decoding; everything on top is ours:
// title bar (with the poster while paused), centre play/pause with skip back 10 s / forward 30 s, a
// draggable timeline with time left, audio / subtitle / quality menus, stats for nerds, fullscreen +
// keyboard shortcuts on the web, double-tap left/right to skip (phones and phone browsers), resume
// a few seconds early, remembered audio/subtitle languages, and controls that fade while playing.
//
// On the web the server converts the audio to AAC on the fly (server/src/streamRoutes.ts) because
// browsers can't play TrueHD/DTS/Dolby Digital. That stream can't be seeked, so a jump asks the
// server for a new one starting there, and the position shown is `offset` + the stream's own time.
// The server also reports the file's audio and subtitle tracks, which a browser can't list. Text
// subtitles arrive as WebVTT from the same server stream and are drawn here; picture subtitles
// (Blu-ray PGS) are burned into the video by the server.
//
// Progress is saved every 10 s, when leaving, and at the end (then it goes back).
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEventListener } from 'expo';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AudioTrack, SubtitleTrack, useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as RN from 'react-native';
import { ActivityIndicator, BackHandler, GestureResponderEvent, Image, LayoutChangeEvent, Platform, Pressable, PressableStateCallbackType, ScrollView, StyleSheet, Text, View } from 'react-native';
import { tmdbApi, titleLogo } from '../api/tmdb';
import { useServers } from '../context/ServersContext';
import { apiFetch } from '../lib/backendApi';
import { enterFullscreen, exitFullscreen, isFullscreen, videoFullscreen, videoWords } from '../lib/fullscreen';
import { hevcBroke, playsHevc } from '../lib/webHevc';
import { AirAddress, airAddress, airPlayHere, carriesOn, endAir, onTv, setCarry, showTvs, watchTv } from '../lib/airplay';
import { castFilm, connectCast, loadCast, useCast } from '../lib/cast';
import { NextEpisode, nextEpisode } from '../lib/nextEpisode';
import { PlayClock } from '../lib/playClock';
import { mobileLimits, releaseToKeep } from '../lib/playbackPrefs';
import { PlayRequest, setPlayRequest } from '../lib/playSession';
import { serverAuthHeaders, serverUrl } from '../lib/serverMode';
import { getTrackPrefs, language, PREF_LABEL, sameLang, saveTrackPrefs, SUB_COLOR, SUB_SCALE, TrackPrefs, usePlayerPrefs } from '../lib/subtitlePrefs';
import { ensurePlayableAudio, getVideoInfo, hasPlayerExtras, matchFrameRate, NativeVideoInfo, restoreDisplayMode, setSubtitleStyle } from '../../modules/player-extras';
import { reportFailed, StreamReady } from '../lib/stream';
import { recordProgress, reportPlayback } from '../lib/watchState';
import { colors } from '../theme/colors';

const SAVE_EVERY_MS = 10_000;
const HIDE_AFTER_MS = 3500;

interface ServerAudio {
  index: number;
  codec: string;
  channels?: number;
  language?: string;
  title?: string;
  default: boolean;
}
interface ServerSub {
  index: number;
  codec: string;
  language?: string;
  title?: string;
  default: boolean;
  forced: boolean;
  image: boolean;
}
interface Probe {
  duration: number;
  bitrate: number;
  video?: { codec: string; width?: number; height?: number; hdr?: boolean };
  audio: ServerAudio[];
  subs: ServerSub[];
  chapters?: { start: number; end: number; title: string }[];
  gpu?: boolean;
}
interface Cue {
  start: number;
  end: number;
  text: string;
}

// WebVTT from the server -> cues. Handles partial input (the last block may still be arriving).
const vttTime = (t: string) => {
  const p = t.trim().split(':').map(Number);
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
};
function parseVtt(text: string): Cue[] {
  const out: Cue[] = [];
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const body = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').replace(/\{[^}]*\}/g, '').trim();
    if (body) out.push({ start: vttTime(a), end: vttTime(b.trim().split(' ')[0]), text: body });
  }
  return out;
}

// Your audio/subtitle language choices, remembered for next time (like Wholphin / Plex).
const loadPrefs = getTrackPrefs;
const savePrefs = (p: TrackPrefs) => void saveTrackPrefs(p);
const subLabel = (t: ServerSub) =>
  [language(t.language) || `Track ${t.index + 1}`, t.forced ? 'Forced' : '', t.title && !/forced/i.test(t.title) ? t.title : '', t.image ? 'image, burned in' : '']
    .filter(Boolean)
    .join(' · ');
const RESUME_BACK_S = 5;

// Player settings (gear menu), saved to the profile. Subtitle look applies to the browser's
// subtitles (drawn by us) and, through modules/player-extras, to ExoPlayer's on phones/TVs.
const LABEL = PREF_LABEL;
const cycle = <T,>(list: readonly T[], v: T): T => list[(list.indexOf(v) + 1) % list.length];
const signed = (s: number) => `${s > 0 ? '+' : s < 0 ? '−' : ''}${Math.abs(s).toFixed(2).replace(/\.?0+$/, '')} s`;

// Skip intro/recap and end credits, from the server (/api/segments - community intro databases).
interface Segment {
  start: number;
  end: number | null;
}
interface Segments {
  intro?: Segment;
  recap?: Segment;
  credits?: Segment;
  source?: string;
}
// Up next shows when the end credits start (or this long before the end if they're not known),
// counts down, then plays the next episode. After a few auto-played episodes in a row with nothing
// touched it asks "Are you still watching?" instead (so it doesn't play all night). Whether, how long
// and how many are in Settings > Playback & Quality.
const UP_NEXT_FALLBACK_S = 40;
let autoPlaysInARow = 0;

// The TV build's react-native (react-native-tvos) reports remote buttons through this hook; the
// phone build doesn't have it, and doesn't need it.
type TvKey = { eventType?: string; eventKeyAction?: number };
const useTVEventHandler: (handler: (e: TvKey) => void) => void =
  (RN as unknown as { useTVEventHandler?: (handler: (e: TvKey) => void) => void }).useTVEventHandler ?? (() => undefined);
// --- Web: feed the server's stream to the browser through Media Source Extensions ---
// A plain <video src> on an endless fragmented MP4 works on desktop browsers, but Android Chrome
// decoded a few frames and then sat on that picture with megabytes already downloaded. Appending the
// stream ourselves (what Jellyfin/Plex web players do) works everywhere MSE exists. We also keep the
// browser's buffer bounded: read up to ~90 s ahead, and drop what's more than 30 s behind, or a long
// film would hit the browser's buffer quota.
const MSE_TYPE = 'video/mp4; codecs="avc1.640028, mp4a.40.2"';
const AHEAD_S = 90;
const BEHIND_S = 30;
// Safari (so every iPad and iPhone) has much less room, and when it's short it throws away video that hasn't
// been watched yet, without a word: playback then stops at the hole and never gets past it. So it's given
// less, by size as well as time.
const SAFARI_AHEAD_S = 40;
const SAFARI_AHEAD_BYTES = 40_000_000;
const SAFARI_BEHIND_S = 12;
const isSafari = () => typeof window !== 'undefined' && 'GestureEvent' in window;
/** Not moving for this long, with more to show already here, is stuck. */
const STUCK_MS = 8000;
// iPhones only have Apple's own version of it, with less room. A plain <video src> never plays there: Safari
// wants to ask for any part of the file, and this is made as it goes.
const managedSource = () => (typeof window !== 'undefined' ? (window as unknown as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource : undefined);
const feedSource = () => (typeof MediaSource !== 'undefined' ? MediaSource : managedSource());
interface Feed {
  src: string;
  stop(): void;
}
function mseSupported(): boolean {
  return typeof window !== 'undefined' && !!feedSource()?.isTypeSupported(MSE_TYPE);
}
function startFeed(url: string, startAt: number, tell: (bytes: number) => Promise<unknown>, onFail: (message: string, cantShow?: boolean) => void, onStuck: () => void, onStart?: (at: number, subsAt: number, sent: string | null) => void): Feed {
  const Source = feedSource()!;
  const ms = new Source();
  const small = isSafari() || Source === managedSource();
  const most = small ? SAFARI_AHEAD_S : AHEAD_S;
  const mostBytes = small ? SAFARI_AHEAD_BYTES : Infinity;
  const src = URL.createObjectURL(ms);
  const abort = new AbortController();
  let stopped = false;
  // The server only sends so far past what we say we've used (server/src/hold.ts): Safari keeps
  // downloading while we're not reading, until the whole page is stuck. Said again if it didn't get there.
  let took = 0;
  let told = 0;
  let telling = false;
  const report = () => {
    if (stopped || telling || took === told) return;
    const now = took;
    telling = true;
    tell(now).then(() => (told = now)).catch(() => undefined).finally(() => (telling = false));
  };
  const reports = setInterval(report, 1000);
  const sleep = (ms2: number) => new Promise((r) => setTimeout(r, ms2));
  const video = () => (typeof document !== 'undefined' ? document.querySelector('video') : null);
  // How far the stream has been handed over, and how much that took. Not what `buffered` says is there:
  // it gets shorter when some is thrown away, and we'd go on filling it up.
  let given: { end: number; bytes: number }[] = [];
  const reach = () => given[given.length - 1]?.end ?? 0;
  // Playback that doesn't move with more already here won't start again by itself.
  let at = -1;
  let since = Date.now();
  const watch = setInterval(() => {
    const v = video();
    const now = Date.now();
    if (stopped || !v || v.src !== src) return;
    if (v.currentTime !== at || v.paused || v.ended || document.hidden) {
      at = v.currentTime;
      since = now;
      return;
    }
    if (now - since < 2000) return;
    // A small hole just ahead: over it.
    for (let i = 0; i < v.buffered.length; i++) {
      const gap = v.buffered.start(i) - v.currentTime;
      if (gap > 0 && gap < 1.5 && v.buffered.end(i) - v.buffered.start(i) > 0.5) {
        v.currentTime = v.buffered.start(i) + 0.05;
        since = now;
        return;
      }
    }
    if (now - since >= STUCK_MS && reach() - v.currentTime > 3) {
      since = now;
      onStuck();
    }
  }, 500);
  ms.addEventListener(
    'sourceopen',
    async () => {
      let sb: SourceBuffer;
      const settled = () => new Promise<void>((r) => (sb.updating ? sb.addEventListener('updateend', () => r(), { once: true }) : r()));
      const aheadNow = () => {
        const v = video();
        return v && given.length ? reach() - v.currentTime : 0;
      };
      const bytesAhead = () => {
        const t = video()?.currentTime ?? 0;
        while (given.length > 1 && given[1].end <= t) given.shift();
        return given.length ? took - given[0].bytes : 0;
      };
      // Always a little, however heavy it is, or it could wait for a picture that hasn't come yet.
      const enough = () => target <= 0 && (aheadNow() >= most || (bytesAhead() >= mostBytes && aheadNow() >= 12));
      let target = 0;
      const trim = async (keep = small ? SAFARI_BEHIND_S : BEHIND_S) => {
        const v = video();
        if (!v || !sb.buffered.length) return;
        const start = sb.buffered.start(0);
        if (v.currentTime - start > keep + 10) {
          sb.remove(start, v.currentTime - keep);
          await settled();
        }
      };
      try {
        const res = await fetch(url, { credentials: 'include', signal: abort.signal });
        if (!res.ok || !res.body) throw new Error(`The server said ${res.status}.`);
        if (stopped) return;
        try {
          sb = ms.addSourceBuffer(res.headers.get('X-Stream-Type') ?? MSE_TYPE);
        } catch (e) {
          abort.abort();
          return onFail(`This browser can't play the stream (${(e as Error).message}).`, true);
        }
        // Where the stream really begins (a copied video starts on the keyframe just before).
        const began = parseFloat(res.headers.get('X-Stream-Start') ?? '');
        const subsAt = parseFloat(res.headers.get('X-Subs-Start') ?? '');
        if (Number.isFinite(began)) onStart?.(began, Number.isFinite(subsAt) ? subsAt : began, res.headers.get('X-Stream-Quality'));
        // The stream starts a little before what was asked for (silence, and when copying the
        // keyframe before) - jump to the exact second once it's in.
        target = Number.isFinite(began) ? Math.max(0, startAt - began) : 0;
        const reader = res.body.getReader();
        while (!stopped) {
          const { done, value } = await reader.read();
          if (done || stopped) break;
          // Far enough ahead: wait for playback to catch up (the server pauses too - backpressure).
          while (!stopped && enough()) await sleep(1000);
          await trim();
          for (let tries = 0; ; tries++) {
            try {
              sb.appendBuffer(value);
              await settled();
              took += value.length;
              if (sb.buffered.length) {
                const end = sb.buffered.end(sb.buffered.length - 1);
                if (end > reach()) given.push({ end, bytes: took });
              }
              if (took - told > 8_000_000) report();
              const v = video();
              if (target > 0 && v && sb.buffered.length && sb.buffered.end(sb.buffered.length - 1) > target + 0.5) {
                v.currentTime = Math.max(target, sb.buffered.start(0));
                target = 0;
              }
              break;
            } catch (e) {
              // Full with plenty still to watch is fine for as long as it takes: it may be paused.
              if ((e as DOMException).name !== 'QuotaExceededError' || (tries > 20 && aheadNow() < 5) || stopped) throw e;
              await sleep(1000); // buffer full: let playback move on, then trim and retry
              await trim(5);
            }
          }
        }
        if (!stopped && ms.readyState === 'open') {
          await settled();
          ms.endOfStream();
        }
      } catch (e) {
        if (!stopped && (e as Error).name !== 'AbortError') onFail((e as Error).message || 'The stream stopped.');
      }
    },
    { once: true }
  );
  return {
    src,
    stop() {
      stopped = true;
      clearInterval(reports);
      clearInterval(watch);
      abort.abort();
      URL.revokeObjectURL(src);
    },
  };
}

const endsAt = (secondsLeft: number) => new Date(Date.now() + secondsLeft * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const CODEC_V: Record<string, string> = { h264: 'H.264', hevc: 'HEVC', av1: 'AV1', vp9: 'VP9', mpeg2video: 'MPEG-2' };
const CODEC: Record<string, string> = { truehd: 'TrueHD', eac3: 'DD+', ac3: 'Dolby Digital', dts: 'DTS', aac: 'AAC', flac: 'FLAC', opus: 'Opus', mp3: 'MP3' };
const CHANNELS: Record<number, string> = { 1: 'Mono', 2: 'Stereo', 6: '5.1', 7: '6.1', 8: '7.1' };
const serverAudioLabel = (a: ServerAudio) =>
  [language(a.language) || `Track ${a.index + 1}`, [CODEC[a.codec] ?? a.codec.toUpperCase(), a.channels ? CHANNELS[a.channels] ?? `${a.channels}ch` : ''].filter(Boolean).join(' '), a.title]
    .filter(Boolean)
    .join(' · ');
const trackLabel = (t: AudioTrack | SubtitleTrack) => [t.label || language(t.language) || 'Unknown', t.name && t.name !== t.label ? t.name : ''].filter(Boolean).join(' · ');

function clock(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

interface Stalls { n: number; ms: number; from: number; jump: number; played: boolean }
/** Lines about the browser itself. */
function webRows(s: Stalls): [string, string][] {
  if (typeof window === 'undefined') return [];
  const net = (navigator as { connection?: { type?: string; effectiveType?: string; downlink?: number } }).connection;
  const waited = (s.ms + (s.from ? Date.now() - s.from : 0)) / 1000;
  return [
    ['Stalls', s.n ? `${s.n}, ${waited.toFixed(1)} s in all` : 'None'],
    ['Screen', `${Math.round(window.screen.width * window.devicePixelRatio)}×${Math.round(window.screen.height * window.devicePixelRatio)}, player ${window.innerWidth}×${window.innerHeight}`],
    ...(net?.downlink ? ([['Connection', [net.type, net.effectiveType, `about ${net.downlink} Mbit/s`].filter(Boolean).join(' · ')]] as [string, string][]) : []),
  ];
}

export function VideoPlayer({ stream, request, showClose = true }: { stream: StreamReady; request: PlayRequest; showClose?: boolean }) {
  const tv = Platform.isTV;
  // Web in server mode: play the server's converted stream instead of InfiniDysk's file.
  const converted = Platform.OS === 'web' && !!stream.profileId;
  // Browser quality (server-side): auto shrinks heavy files; see server/src/streamRoutes.ts.
  const [quality, setQuality] = useState<Quality>('auto');
  // What the server says it's sending: 'original', or converted to this height.
  const [sent, setSent] = useState<Quality | null>(null);
  const qualityRef = useRef<Quality>('auto');
  // Web subtitles: the server track index (-1 off) and a fresh session id per stream request.
  const subRef = useRef(-1);
  const audioDelayRef = useRef(0);
  const sidRef = useRef('');
  const sourceFor = useCallback(
    (start: number, audio: number) => {
      if (!converted) return stream.url;
      sidRef.current = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      // Only Auto: a quality picked in the player is meant.
      const cell = qualityRef.current === 'auto' ? mobileLimits() : null;
      const fit = cell ? `${cell.maxHeight ? `&maxh=${cell.maxHeight}` : ''}${cell.maxMbps ? `&mbps=${cell.maxMbps}` : ''}` : '';
      return serverUrl(
        `/api/stream/${stream.profileId}/play?path=${encodeURIComponent(stream.path)}&start=${Math.floor(start)}&audio=${audio}&q=${qualityRef.current}${qualityRef.current === 'auto' && onFastNetwork() ? '&net=fast' : ''}${playsHevc() ? '&hevc=1' : ''}${fit}&sub=${subRef.current}&sid=${sidRef.current}&adelay=${Math.round(audioDelayRef.current * 1000)}`
      );
    },
    [converted, stream.profileId, stream.path, stream.url]
  );
  const title = request.episodeTitle ?? request.title;

  const player = useVideoPlayer(converted ? null : { uri: stream.url, metadata: { title } }, (p) => {
    p.timeUpdateEventInterval = 0.25;
    p.keepScreenOnWhilePlaying = true;
    if (!converted) p.play();
  });

  // Resuming starts a few seconds early so you catch the line you stopped on.
  const resumeAt = request.startAt && request.startAt > 30 ? request.startAt - RESUME_BACK_S : (request.startAt ?? 0);
  const [offset, setOffset] = useState(converted ? resumeAt : 0);
  const [subZero, setSubZero] = useState(converted ? resumeAt : 0); // film time the server's subtitle times count from
  const [time, setTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(0);
  const [probe, setProbe] = useState<Probe | null>(null);
  const [audioIndex, setAudioIndex] = useState(0);
  const [playing, setPlaying] = useState(Platform.OS !== 'web');
  // Phone browsers refuse to start video with sound unless you've just tapped something - and the
  // tap on Play was seconds ago (release search, stream set-up). When that happens the video sits
  // on its first frame, so offer a big "Tap to play" (a fresh tap is allowed to start it).
  const [blocked, setBlocked] = useState(false);
  const startedOnce = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [controls, setControls] = useState(true);
  const [menu, setMenu] = useState<'audio' | 'subtitles' | 'quality' | 'settings' | 'chapters' | null>(null);
  const [nativeAudio, setNativeAudio] = useState<AudioTrack[]>([]);
  const [nativeSubs, setNativeSubs] = useState<SubtitleTrack[]>([]);
  const [currentAudio, setCurrentAudio] = useState<AudioTrack | null>(null);
  const [currentSub, setCurrentSub] = useState<SubtitleTrack | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [skipFlash, setSkipFlash] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [subIndex, setSubIndex] = useState(-1);
  const [cues, setCues] = useState<Cue[]>([]);
  const [stats, setStats] = useState(false);
  const [prefs, updatePrefs] = usePlayerPrefs();
  const [audioDelay, setAudioDelay] = useState(0); // web: + = audio later

  const position = offset + time;
  const duration = (converted ? probe?.duration : playerDuration) || playerDuration || (request.runtimeMinutes ? request.runtimeMinutes * 60 : 0);
  const posRef = useRef({ position, duration });
  posRef.current = { position, duration };
  const seeked = useRef(false);
  const prefsApplied = useRef(false);
  const lastSaved = useRef(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // --- Web: ask the server what's in the file, then start on the default audio track. ---
  useEffect(() => {
    if (!converted) return;
    let cancelled = false;
    apiFetch<Probe>(`/api/stream/${stream.profileId}/probe?path=${encodeURIComponent(stream.path)}`)
      .catch(() => null)
      .then(async (p) => {
        const prefs = await loadPrefs();
        if (cancelled) return;
        setProbe(p);
        const byLang = prefs.audioLang ? (p?.audio.findIndex((a) => sameLang(a.language, prefs.audioLang)) ?? -1) : -1;
        const def = byLang >= 0 ? byLang : Math.max(0, p?.audio.findIndex((a) => a.default) ?? 0);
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
        if (airPlayHere() && stream.profileId) {
          const a = airAddress(stream.profileId, stream.path)
            .then((x) => {
              if (cancelled) endAir(stream.profileId!, x);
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
    const src = serverUrl(`${a.url}?audio=${audio}${sub >= 0 ? `&sub=${sub}` : ''}`);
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
  const loadConverted = (at: number, audio: number) => {
    if (airing.current) return loadAir(at, audio);
    feedRef.current?.stop();
    feedRef.current = null;
    const url = sourceFor(at, audio);
    const v = typeof document !== 'undefined' ? document.querySelector('video') : null;
    if (v && mseSupported()) {
      // Attach the MSE source to the <video> ourselves. Going through player.replace() also puts it
      // in expo-video's own `src` prop, and the re-render then sets the same address on the element a
      // second time - which reloads it, and a MediaSource can only be attached once ("Format error").
      const sid = sidRef.current;
      const used = (bytes: number) => apiFetch(`/api/stream/${stream.profileId}/used`, { method: 'POST', body: { sid, bytes } });
      const feed = startFeed(`${url}&hold=1`, at, used, (m, cantShow) => recoverRef.current(m, cantShow), () => stuckRef.current(), (began, subsAt, sent) => {
        setSent(sent as Quality | null);
        setOffset(began);
        setSubZero(subsAt);
      });
      feedRef.current = feed;
      setError(null);
      v.pause();
      if (feedSource() === managedSource()) v.disableRemotePlayback = true; // it won't open otherwise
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
      for (const t of [recovering, airTimer, skipTimer, adTimer, hideTimer, flashTimer, tapTimer]) if (t.current) clearTimeout(t.current);
      if (airRef.current && stream.profileId) endAir(stream.profileId, airRef.current);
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

  // Android: switch to an audio track this device can actually play (in your language if there is
  // one). A remux's first English track is often TrueHD/DTS, which most TVs can neither decode nor
  // pass through - picked blindly that's a silent film. Says so if no track at all is playable.
  const audioChecked = useRef(false);
  const checkAudio = useCallback(
    async (lang: string | null) => {
      const r = await ensurePlayableAudio(lang);
      if (!r || !r.tracks) return;
      audioChecked.current = true;
      if (!r.supported) {
        setNote(`This device can't play this file's audio (${r.selectedMime ?? 'unknown format'}). Try Choose release for another version.`);
        setTimeout(() => setNote(null), 9000);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEventListener(player, 'sourceLoad', () => {
    setPlayerDuration(player.duration || 0);
    setNativeAudio(player.availableAudioTracks ?? []);
    setNativeSubs(player.availableSubtitleTracks ?? []);
    setCurrentAudio(player.audioTrack ?? null);
    setCurrentSub(player.subtitleTrack ?? null);
    if (!converted && !seeked.current && resumeAt > 0) {
      seeked.current = true;
      player.currentTime = resumeAt;
    }
    // Phones/TV: switch to your remembered audio and subtitle languages.
    if (!converted && !prefsApplied.current) {
      prefsApplied.current = true;
      void loadPrefs().then((prefs) => {
        if (Platform.OS === 'android' && hasPlayerExtras) void checkAudio(prefs.audioLang ?? null);
        else {
          const audios = player.availableAudioTracks ?? [];
          const a = prefs.audioLang ? audios.find((t) => sameLang(t.language, prefs.audioLang)) : undefined;
          if (a) player.audioTrack = a;
        }
        const subs = player.availableSubtitleTracks ?? [];
        if (prefs.subLang === null) player.subtitleTrack = null;
        else if (prefs.subLang) {
          const t = subs.find((x) => sameLang(x.language, prefs.subLang) && !/forced/i.test(`${x.label ?? ''} ${x.name ?? ''}`)) ?? subs.find((x) => sameLang(x.language, prefs.subLang));
          if (t) player.subtitleTrack = t;
        }
      });
    }
  });
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    setTime(currentTime);
    playClock.tick(currentTime);
    if (!converted && player.duration && player.duration !== playerDuration) setPlayerDuration(player.duration);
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
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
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
  useEventListener(player, 'availableAudioTracksChange', ({ availableAudioTracks }) => {
    setNativeAudio(availableAudioTracks);
    // The tracks can arrive after sourceLoad; check them once they do.
    if (Platform.OS === 'android' && hasPlayerExtras && !audioChecked.current && availableAudioTracks.length) void loadPrefs().then((p) => checkAudio(p.audioLang ?? null));
  });
  useEventListener(player, 'availableSubtitleTracksChange', ({ availableSubtitleTracks }) => setNativeSubs(availableSubtitleTracks));
  useEventListener(player, 'audioTrackChange', ({ audioTrack }) => setCurrentAudio(audioTrack));
  useEventListener(player, 'subtitleTrackChange', ({ subtitleTrack }) => setCurrentSub(subtitleTrack));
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
  const [segs, setSegs] = useState<Segments>({});
  const [next, setNext] = useState<NextEpisode | null>(null);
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
  const isEpisode = request.type === 'tv' && request.season !== undefined && request.episode !== undefined;

  useEffect(() => {
    if (!stream.profileId) return;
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
  const [epInfo, setEpInfo] = useState<{ airDate?: string; runtime?: number }>({});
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
      if (!cancelled && me) setEpInfo({ airDate: me.air_date ?? undefined, runtime: me.runtime ?? undefined });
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
    if (leaving.current || !stream.profileId) return;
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
    if (!converted) return setError(message);
    if (airing.current) {
      setNote('AirPlay couldn’t play it. The TV has to be able to reach this address by itself.');
      setTimeout(() => setNote(null), 9000);
      return endAirRef.current();
    }
    if (recovering.current) return;
    const now = Date.now();
    breaks.current = [...breaks.current.filter((t) => now - t < 60_000), now];
    const n = breaks.current.length;
    if (n > 4) return setError(message);
    // A dropped connection just needs asking again; a picture the browser choked on needs more.
    const undecodable = cantShow || (typeof document !== 'undefined' && !!document.querySelector('video')?.error);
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
    if (old && stream.profileId) {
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
    if (!converted || recovering.current) return;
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
      if (converted && !airing.current) {
        restart(target, audioIndex);
      } else {
        player.currentTime = target;
      }
    },
    [converted, player, restart, audioIndex]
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
        converted ? 550 : 0
      );
      if (slim) quiet.current = Date.now() + 8000;
      else poke();
    },
    [seekTo, poke, converted]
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
    restart(posRef.current.position, i);
  };

  const pickServerSub = (i: number) => {
    subRef.current = i;
    setSubIndex(i);
    setMenu(null);
    const t = probe?.subs.find((x) => x.index === i);
    if (!t?.forced) savePrefs({ subLang: t ? (t.language ?? '') : null });
    restart(posRef.current.position, audioIndex);
  };

  // Web text subtitles: fetch what the server has extracted so far, every second and a half.
  const activeSub = probe?.subs.find((x) => x.index === subIndex);
  useEffect(() => {
    if (!converted || air || !activeSub || activeSub.image) return;
    let from = 0;
    let buf = '';
    let sid = sidRef.current;
    let asking = false; // one at a time: two at once would bring the same words twice
    let gone = false;
    const tick = async () => {
      if (asking) return;
      if (sid !== sidRef.current) {
        sid = sidRef.current;
        from = 0;
        buf = '';
      }
      asking = true;
      const r = await apiFetch<{ text: string; next: number; done: boolean }>(
        `/api/stream/${stream.profileId}/subs?sid=${sid}&from=${from}`
      ).catch(() => null);
      asking = false;
      if (gone || !r || sid !== sidRef.current || !r.text) return;
      from = r.next;
      buf += r.text;
      setCues(parseVtt(buf));
    };
    void tick();
    const id = setInterval(tick, 1500);
    return () => {
      gone = true;
      clearInterval(id);
    };
  }, [converted, air, activeSub, stream.profileId]);
  const [subDelay, setSubDelay] = useState(0); // web: + = subtitles later
  const cue = converted && activeSub && !activeSub.image ? cues.find((c) => position - subDelay - subZero >= c.start && position - subDelay - subZero < c.end) : undefined;

  // Apple's own full-screen player (iPad Home Screen app): it gets the subtitles as a real track.
  const [appleFull, setAppleFull] = useState(false);
  useEffect(() => {
    if (!appleFull) return;
    const at = subZero + subDelay - offset;
    videoWords(converted && activeSub && !activeSub.image ? cues.map((c) => ({ from: c.start + at, to: c.end + at, text: c.text })) : []);
    return () => videoWords(null);
  }, [appleFull, cues, activeSub, subZero, subDelay, offset, converted]);

  // Web: keyboard shortcuts and fullscreen.
  const fullscreen = () => {
    if (typeof document === 'undefined' || videoFullscreen(setAppleFull)) return;
    if (isFullscreen()) exitFullscreen();
    else enterFullscreen();
  };
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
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
  }, [toggle, skip, menu, player]);

  // A tap shows/hides the controls (with a mouse: play/pause). Double-tap the left or right third
  // to go back / forward 10 s - keep tapping to add more - in the apps and in phone browsers.
  const lastTap = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [width, setWidth] = useState(0);
  const [shortScreen, setShortScreen] = useState(false);
  const isTouch = Platform.OS !== 'web' || width < 900 || (typeof window !== 'undefined' && 'ontouchstart' in window);
  const lastTouch = useRef(0);
  const skipping = useRef({ side: 0, until: 0 });
  // Touch: raw touch-end with the screen position (the player fills the screen). A Pressable's
  // press arrives late in phone browsers and its locationX is measured from whatever element was
  // hit, which made double-taps miss.
  const touchFrom = useRef({ x: 0, y: 0 });
  const onSurfaceTouchStart = (e: GestureResponderEvent) => {
    touchFrom.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
  };
  const onSurfaceTouch = (e: GestureResponderEvent) => {
    lastTouch.current = Date.now();
    if (Math.abs(e.nativeEvent.pageX - touchFrom.current.x) > 20 || Math.abs(e.nativeEvent.pageY - touchFrom.current.y) > 20) return; // a drag
    handleTap(e.nativeEvent.pageX ?? e.nativeEvent.locationX);
  };
  const onSurfacePress = (e: GestureResponderEvent) => {
    if (Date.now() - lastTouch.current < 800) return; // the click a browser sends after a touch
    handleTap(e.nativeEvent.locationX);
  };
  const handleTap = (x: number, w = width) => {
    userActed();
    const side = x < w / 3 ? -1 : x > (w * 2) / 3 ? 1 : 0;
    const now = Date.now();
    const sk = skipping.current;
    // Double-tap a side: back 10 / forward 30 (like the buttons); while skipping, each further tap on
    // that side adds another.
    if (side && (now - lastTap.current < 400 || (sk.side === side && now < sk.until))) {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      tapTimer.current = null;
      lastTap.current = 0;
      skipping.current = { side, until: now + 700 };
      // With the controls hidden they stay hidden: just where you are, for a moment, as on a TV.
      if (!controls) showPeek();
      skip(side < 0 ? -10 : 30, !controls);
      return;
    }
    skipping.current = { side: 0, until: 0 };
    lastTap.current = now;
    if (tapTimer.current) clearTimeout(tapTimer.current);
    const single = () => {
      tapTimer.current = null;
      if (!isTouch) toggle();
      else if (controls) setControls(false);
      else poke();
    };
    if (!side && !isTouch) single();
    else tapTimer.current = setTimeout(single, 400);
  };
  // Web: React Native Web's touch-end events can arrive without a usable finger position (so every
  // tap looked like the middle and double-tap never skipped) - listen to the browser's own touch
  // events on the tap layer instead, and stop the delayed click/double-tap-zoom that follows.
  const tapLayer = useRef<View>(null);
  const handleTapRef = useRef(handleTap);
  handleTapRef.current = handleTap;
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = tapLayer.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    let from = { x: 0, y: 0, t: 0 };
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) from = { x: t.clientX, y: t.clientY, t: Date.now() };
    };
    const end = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      if (!t) return;
      lastTouch.current = Date.now();
      if (Math.abs(t.clientX - from.x) > 20 || Math.abs(t.clientY - from.y) > 20 || Date.now() - from.t > 600) return; // a drag or a hold
      e.preventDefault();
      const box = el.getBoundingClientRect();
      handleTapRef.current(t.clientX - box.left, box.width);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchend', end, { passive: false });
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchend', end);
    };
  }, []);

  // Timeline: tap to jump, drag to scrub (shows the time while dragging, jumps on release).
  const [barWidth, setBarWidth] = useState(1);
  const fraction = (x: number) => Math.max(0, Math.min(1, x / barWidth));
  const shown = scrub ?? position;
  const progress = duration ? Math.min(1, shown / duration) : 0;

  // --- Player settings, chapters, previews, frame rate ---
  // Phones/TVs: ExoPlayer's subtitles in the chosen look (re-applied when the track or video changes).
  useEffect(() => {
    if (converted || !hasPlayerExtras) return;
    void setSubtitleStyle({
      scale: SUB_SCALE[prefs.subSize],
      color: SUB_COLOR[prefs.subColor],
      background: prefs.subLook === 'box' ? '#B3000000' : '#00000000',
      edge: prefs.subLook === 'box' ? 'none' : prefs.subLook,
      bottom: prefs.subPos === 'raised' ? 0.2 : 0.08,
    });
  }, [converted, prefs, currentSub, playerDuration]);

  // Phones/TVs: the server's file info too (chapters, bit rate) - it only reads the file's header.
  useEffect(() => {
    if (converted || !stream.profileId) return;
    apiFetch<Probe>(`/api/stream/${stream.profileId}/probe?path=${encodeURIComponent(stream.path)}`)
      .then((p) => p && setProbe(p))
      .catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const chapters = probe?.chapters ?? [];
  const chapterIdx = chapters.findIndex((c) => (scrub ?? position) >= c.start && (scrub ?? position) < c.end);

  // TV: switch the display to a refresh rate that fits the film (23.976 fps -> 23.976 Hz), once
  // it's playing and the frame rate is known; back to normal when leaving (not between episodes).
  const [note, setNote] = useState<string | null>(null);
  const fpsDone = useRef(false);
  useEffect(() => {
    if (!tv || converted || !hasPlayerExtras) return;
    if (!prefs.fitFps) {
      if (fpsDone.current) void restoreDisplayMode();
      fpsDone.current = false;
      return;
    }
    if (!playing || fpsDone.current) return;
    const id = setTimeout(async () => {
      const r = await matchFrameRate();
      if (!r || r.reason === 'frame rate not known yet') return;
      fpsDone.current = true;
      if (r.switched && r.hz && r.fps) {
        setNote(`Display set to ${r.hz.toFixed(2)} Hz for ${r.fps.toFixed(3)} fps`);
        setTimeout(() => setNote(null), 4000);
      }
    }, 800);
    return () => clearTimeout(id);
  }, [tv, converted, prefs.fitFps, playing]);
  useEffect(
    () => () => {
      if (!leaving.current) void restoreDisplayMode();
    },
    []
  );

  // Seek previews: a thumbnail of where you're scrubbing to, from the server (~2-3 s for parts
  // InfiniDysk has to fetch); chapter starts are fetched ahead so those are instant.
  const [thumbAt, setThumbAt] = useState<number | null>(null);
  useEffect(() => {
    if (scrub === null || !stream.profileId) {
      setThumbAt(null);
      return;
    }
    const id = setTimeout(() => setThumbAt(Math.round(scrub / 10) * 10), 250);
    return () => clearTimeout(id);
  }, [scrub, stream.profileId]);
  const thumbUrl = (t: number) => serverUrl(`/api/stream/${stream.profileId}/thumb?path=${encodeURIComponent(stream.path)}&t=${t}`);
  const authHeaders = Platform.OS === 'web' ? undefined : (serverAuthHeaders() as Record<string, string>);
  const thumbSource = thumbAt !== null && stream.profileId ? { uri: thumbUrl(thumbAt), headers: authHeaders } : null;
  const scrubbing = useRef(false);
  scrubbing.current = scrub !== null;
  useEffect(() => {
    if (!stream.profileId || chapters.length < 2) return;
    let cancelled = false;
    void (async () => {
      for (const c of chapters) {
        if (cancelled) return;
        while (scrubbing.current && !cancelled) await new Promise((r) => setTimeout(r, 1000));
        await fetch(thumbUrl(Math.round(c.start / 10) * 10), { credentials: Platform.OS === 'web' ? 'include' : 'omit', headers: authHeaders }).catch(() => undefined);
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

  // --- TV remote (Plex/Wholphin style) ---
  // Controls hidden: left/right skip back 10 s / forward 30 s (hold to keep going) with a slim
  // progress bar, OK pauses/plays (or presses Skip intro / Play next when they're showing), up/down
  // brings the controls up. Controls showing: the D-pad moves between buttons; on the timeline
  // left/right skip. Play/pause, fast-forward and rewind buttons always work. Back closes a menu,
  // then hides the controls, then leaves.
  const [barFocused, setBarFocused] = useState(false);
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Taps still being added up count already.
  const peekAt = Math.max(0, Math.min(duration || Infinity, position + pendingSkip.current));
  const peekShare = duration ? (peekAt / duration) * 100 : 0;
  const showPeek = () => {
    setPeek(true);
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(false), 2500);
  };
  const now = useRef({ controls, menu, stats, barFocused, skipTarget, showUpNext, playing, scrub });
  now.current = { controls, menu, stats, barFocused, skipTarget, showUpNext, playing, scrub };
  const scrubKey = useRef({ at: 0, n: 0 });
  useTVEventHandler((e) => {
    // Android TV reports a button when it's released (eventKeyAction 1); key-down (0) only arrives if
    // key-down events are switched on, so act on the release and ignore downs - except long presses,
    // which come as their own "long..." event types.
    if (!tv || !e.eventType || (e.eventKeyAction === 0 && !e.eventType.startsWith('long'))) return;
    userActed();
    const t = e.eventType;
    const l = now.current;
    const back = t === 'left' || t === 'longLeft';
    const fwd = t === 'right' || t === 'longRight';
    if (t === 'playPause') return toggle();
    if (t === 'fastForward') return skip(30);
    if (t === 'rewind') return skip(-10);
    if (l.menu) return;
    if (!l.controls) {
      if (back || fwd) {
        skip(back ? -10 : 30);
        setControls(false);
        showPeek();
      } else if (t === 'select') {
        if (l.skipTarget) seekTo(l.skipTarget.to);
        else if (l.showUpNext) playNextRef.current(false);
        else toggle();
      } else if (t === 'up' || t === 'down') poke();
      return;
    }
    if (l.barFocused && (back || fwd)) {
      // Timeline: left/right move a preview point (faster the longer you hold), OK jumps there.
      const k = scrubKey.current;
      const t0 = Date.now();
      k.n = t0 - k.at < 450 ? k.n + 1 : 0;
      k.at = t0;
      const step = k.n < 6 ? 10 : k.n < 16 ? 30 : 60;
      const from = l.scrub ?? posRef.current.position;
      setScrub(Math.max(0, Math.min(posRef.current.duration - 2, from + (back ? -step : step))));
      poke();
    } else poke();
  });
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const l = now.current;
      if (l.scrub !== null) return setScrub(null), true;
      if (l.menu) return setMenu(null), true;
      if (l.stats) return setStats(false), true;
      if (l.showUpNext) return setUpNextHidden(true), true;
      if (tv && l.controls && l.playing) return setControls(false), true;
      return false;
    });
    return () => sub.remove();
  }, [tv]);

  // Stats for nerds: what's playing and how the delivery's going, refreshed every second.
  type Live = { size?: string; ahead?: number; dropped?: string };
  const [live, setLive] = useState<Live>({});
  /** What a browser's player says about itself right now. */
  const readWeb = (): Live | null => {
    const v = typeof document !== 'undefined' ? document.querySelector('video') : null;
    if (!v) return null;
    let end = v.currentTime;
    for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 0.5 && v.buffered.end(i) > end) end = v.buffered.end(i);
    const q = v.getVideoPlaybackQuality?.();
    return {
      size: v.videoWidth ? `${v.videoWidth}×${v.videoHeight}` : undefined,
      ahead: Math.max(0, end - v.currentTime),
      dropped: q ? `${q.droppedVideoFrames} / ${q.totalVideoFrames}` : undefined,
    };
  };
  const stalls = useRef<Stalls>({ n: 0, ms: 0, from: 0, jump: 0, played: false });
  const [nativeInfo, setNativeInfo] = useState<NativeVideoInfo | null>(null);
  useEffect(() => {
    if (!stats) return;
    const read = () => {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const l = readWeb();
        if (l) setLive(l);
      } else {
        if (hasPlayerExtras) void getVideoInfo().then(setNativeInfo);
        const vt = player.videoTrack;
        setLive({
          ahead: Math.max(0, (player.bufferedPosition ?? 0) - player.currentTime),
          size: vt?.size?.width ? `${vt.size.width}×${vt.size.height}${vt.mimeType ? ` · ${vt.mimeType.replace('video/', '')}` : ''}` : undefined,
        });
      }
    };
    read();
    const id = setInterval(read, 1000);
    return () => clearInterval(id);
  }, [stats, player]);
  const effectiveQuality: Quality | 'original' = sent
    ? sent
    : quality !== 'auto'
      ? quality
      : probe && ((!onFastNetwork() && probe.bitrate > 20_000_000) || (probe.video?.codec ?? 'h264') !== 'h264')
        ? '1080'
        : 'original';
  const rowsFor = (live: Live): [string, string][] => [
    ['File', stream.fileName],
    ['Size', stream.size ? `${(stream.size / 1e9).toFixed(1)} GB` : '?'],
    ['Coming from', stream.path.startsWith('disk:') ? 'The server’s drive' : 'Usenet (InfiniDysk)'],
    ...(tvOn ? ([['Playing on', 'AirPlay']] as [string, string][]) : []),
    ...(probe
      ? ([
          ['Video', [CODEC_V[probe.video?.codec ?? ''] ?? probe.video?.codec, probe.video?.width ? `${probe.video.width}×${probe.video.height}` : ''].filter(Boolean).join(' · ')],
          ['Bit rate', probe.bitrate ? `${(probe.bitrate / 1e6).toFixed(1)} Mbit/s` : '?'],
        ] as [string, string][])
      : []),
    [
      'Delivery',
      air
        ? 'AirPlay: converted by the server to H.264, up to 1080p'
        : converted
        ? effectiveQuality === 'original'
          ? 'Server: video copied, audio → AAC stereo'
          : `Server: re-encoded to ${effectiveQuality}p H.264 on the ${probe?.gpu && !activeSub?.image ? 'Intel GPU' : 'CPU'}${probe?.video?.hdr && probe?.gpu ? ', HDR tone-mapped to SDR' : ''}${activeSub?.image ? ' with subtitles burned in' : ''}, audio → AAC stereo`
        : 'Direct play (this device decodes the file)',
    ],
    ['Audio', converted ? (probe?.audio[audioIndex] ? serverAudioLabel(probe.audio[audioIndex]) : '?') : currentAudio ? trackLabel(currentAudio) : 'Default'],
    ['Subtitles', converted ? (activeSub ? subLabel(activeSub) : 'Off') : currentSub ? trackLabel(currentSub) : 'Off'],
    ...(live.size ? ([['Showing', live.size]] as [string, string][]) : []),
    ['Buffered ahead', live.ahead !== undefined ? `${live.ahead.toFixed(1)} s` : '…'],
    ...(live.dropped ? ([['Dropped frames', live.dropped]] as [string, string][]) : []),
    ...(nativeInfo
      ? ([
          [
            'Decoding',
            [nativeInfo.videoMime?.replace('video/', ''), nativeInfo.videoCodecs, nativeInfo.width ? `${nativeInfo.width}×${nativeInfo.height}` : '', nativeInfo.fps ? `${nativeInfo.fps.toFixed(3)} fps` : '', nativeInfo.hdr ?? 'SDR']
              .filter(Boolean)
              .join(' · '),
          ],
          ['Audio out', [nativeInfo.audioMime?.replace('audio/', ''), nativeInfo.channels ? `${nativeInfo.channels} ch` : '', nativeInfo.sampleRate ? `${nativeInfo.sampleRate / 1000} kHz` : ''].filter(Boolean).join(' · ')],
          ['Display', nativeInfo.displayHz ? `${nativeInfo.displayWidth}×${nativeInfo.displayHeight} @ ${nativeInfo.displayHz.toFixed(2)} Hz` : '?'],
        ] as [string, string][])
      : []),
    ...(chapters.length ? ([['Chapters', `${chapters.length}${chapterIdx >= 0 ? ` (in ${chapters[chapterIdx].title})` : ''}`]] as [string, string][]) : []),
    ['Position', `${clock(position)} / ${clock(duration)}${converted ? ` (stream from ${clock(offset)})` : ''}`],
    ['Skip intro', segs.intro ? `${clock(segs.intro.start)}–${segs.intro.end !== null ? clock(segs.intro.end) : 'end'} (${segs.source})` : 'not known for this one'],
    ['Release', stream.release.title],
    ...(Platform.OS === 'web' ? webRows(stalls.current) : []),
  ];
  const statRows = stats ? rowsFor(live) : [];

  // The same, told to the server for Watch Stats: every 15 s, or 3 while someone's looking there.
  const tell = useRef<(closed?: boolean) => Promise<number>>(async () => 15_000);
  tell.current = (closed) => {
    const v = document.querySelector('video');
    return reportPlayback({
      type: request.type, tmdbId: request.tmdbId, season: request.season, episode: request.episode,
      cast: air || undefined,
      state: closed ? 'closed' : !v || v.paused ? 'paused' : v.readyState < 3 ? 'loading' : 'playing',
      position, duration, rows: closed ? [] : rowsFor(readWeb() ?? {}),
    });
  };
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let stop = false;
    let id: ReturnType<typeof setTimeout>;
    const next = (ms: number) => (id = setTimeout(async () => {
      const again = await tell.current().catch(() => 30_000);
      if (!stop) next(again);
    }, ms));
    next(5000);
    // Time spent waiting for more video, but not for the start or after a jump.
    const w = stalls.current;
    const settle = () => {
      if (w.from) w.ms += Date.now() - w.from;
      w.from = 0;
    };
    const on = (e: Event) => {
      if (!(e.target instanceof HTMLVideoElement)) return;
      if (e.type === 'seeking' || e.type === 'loadstart') w.jump = Date.now();
      else if (e.type === 'waiting') {
        if (!w.from && w.played && Date.now() - w.jump > 5000) (w.n++, (w.from = Date.now()));
      } else {
        w.played = true;
        settle();
      }
    };
    const events = ['seeking', 'loadstart', 'waiting', 'playing'];
    for (const e of events) document.addEventListener(e, on, true);
    return () => {
      stop = true;
      clearTimeout(id);
      for (const e of events) document.removeEventListener(e, on, true);
      void tell.current(true).catch(() => undefined);
    };
  }, []);

  const audioItems = converted
    ? (probe?.audio ?? []).map((a) => ({ key: String(a.index), label: serverAudioLabel(a), on: a.index === audioIndex, pick: () => pickServerAudio(a.index) }))
    : nativeAudio.map((t, i) => ({
        key: t.id ?? String(i),
        label: trackLabel(t),
        on: currentAudio ? (currentAudio.id ?? currentAudio.label) === (t.id ?? t.label) : i === 0,
        pick: () => {
          player.audioTrack = t;
          setMenu(null);
        },
      }));
  const subItems = converted
    ? [
        { key: 'off', label: 'Off', on: subIndex < 0, pick: () => pickServerSub(-1) },
        ...(probe?.subs ?? []).filter((t) => !t.image).map((t) => ({ key: String(t.index), label: subLabel(t), on: t.index === subIndex, pick: () => pickServerSub(t.index) })),
      ]
    : [
    {
      key: 'off',
      label: 'Off',
      on: !currentSub,
      pick: () => {
        player.subtitleTrack = null;
        setMenu(null);
      },
    },
    ...nativeSubs.map((t, i) => ({
      key: t.id ?? String(i),
      label: trackLabel(t),
      on: !!currentSub && (currentSub.id ?? currentSub.label) === (t.id ?? t.label),
      pick: () => {
        player.subtitleTrack = t;
        savePrefs({ subLang: t.language ?? '' });
        setMenu(null);
      },
    })),
  ];
  const hasSubs = converted ? !!probe?.subs.some((t) => !t.image) : nativeSubs.length > 0;
  const subsOn = converted ? subIndex >= 0 : !!currentSub;

  const touch = !tv && (Platform.OS !== 'web' || width < 700);
  // Keep controls clear of Android's system navigation - the gesture area or the 3-button bar, at the
  // bottom or (landscape phones) the side: the system's insets where it reports them, and at least
  // 24 px extra at the bottom on touch screens (phone browsers don't report them).
  const insets = useSafeAreaInsets();
  // With button navigation the inset is the bar itself (bottom, or the side in landscape on phones) -
  // left/right insets are applied to the side padding below.
  const bottomGap = tv ? 0 : Math.max(insets.bottom + (insets.bottom ? 8 : 0), touch ? 24 : 0);
  // TV: a highlight on whatever the remote has focused, and everything a bit bigger.
  const fx = (st: PressableStateCallbackType) => (tv && (st as { focused?: boolean }).focused ? styles.tvFocus : null);
  // Android TV lays out at ~960x540 dp: desktop sizes already read well from the sofa.
  const ic = tv ? 0.9 : 1;
  const ticks = duration
    ? chapters.slice(1).map((c) => <View key={c.start} style={[styles.tick, { left: `${Math.min(100, (c.start / duration) * 100)}%` }]} pointerEvents="none" />)
    : null;
  const scrubTip =
    scrub !== null ? (
      <View style={[styles.scrubTip, thumbSource ? styles.scrubTipThumb : null, { left: `${progress * 100}%` }]} pointerEvents="none">
        {thumbSource ? <Image source={thumbSource} style={styles.thumb} resizeMode="cover" /> : null}
        <Text style={[styles.scrubText, tv && styles.tvSubtitle]} numberOfLines={1}>
          {clock(scrub)}
          {thumbSource && chapterIdx >= 0 ? `  ${chapters[chapterIdx].title}` : ''}
        </Text>
      </View>
    ) : null;
  type Item = { key: string; label: string; on: boolean; pick: () => void };
  const settingsItems: Item[] = [
    ...(converted ? [{ key: 'quality', label: `Quality: ${QUALITY_LABEL[quality]}`, on: false, pick: () => setMenu('quality') }] : []),
    { key: 'stats', label: `Stats for nerds: ${stats ? 'On' : 'Off'}`, on: false, pick: () => (setStats(!stats), setMenu(null)) },
    ...(isEpisode ? [{ key: 'autoplay', label: `Auto-play next episode: ${prefs.autoPlay ? 'On' : 'Off'}`, on: false, pick: () => updatePrefs({ autoPlay: !prefs.autoPlay }) }] : []),
    { key: 'size', label: `Subtitle size: ${LABEL[prefs.subSize]}`, on: false, pick: () => updatePrefs({ subSize: cycle(['xsmall', 'small', 'normal', 'large', 'huge'] as const, prefs.subSize) }) },
    { key: 'color', label: `Subtitle colour: ${LABEL[prefs.subColor]}`, on: false, pick: () => updatePrefs({ subColor: cycle(['white', 'yellow'] as const, prefs.subColor) }) },
    { key: 'look', label: `Subtitle style: ${LABEL[prefs.subLook]}`, on: false, pick: () => updatePrefs({ subLook: cycle(['outline', 'shadow', 'box'] as const, prefs.subLook) }) },
    { key: 'pos', label: `Subtitle position: ${LABEL[prefs.subPos]}`, on: false, pick: () => updatePrefs({ subPos: cycle(['bottom', 'raised'] as const, prefs.subPos) }) },
    ...(converted
      ? [
          { key: 'sd-', label: `Subtitles earlier (timing ${signed(subDelay)})`, on: false, pick: () => setSubDelay((d) => Math.round((d - 0.25) * 100) / 100) },
          { key: 'sd+', label: 'Subtitles later', on: false, pick: () => setSubDelay((d) => Math.round((d + 0.25) * 100) / 100) },
          { key: 'ad-', label: `Audio earlier (timing ${signed(audioDelay)})`, on: false, pick: () => changeAudioDelay(-0.1) },
          { key: 'ad+', label: 'Audio later', on: false, pick: () => changeAudioDelay(0.1) },
        ]
      : []),
    ...(tv && hasPlayerExtras
      ? [{ key: 'fps', label: `Match frame rate: ${prefs.fitFps ? 'On' : 'Off'}`, on: false, pick: () => updatePrefs({ fitFps: !prefs.fitFps }) }]
      : []),
  ];
  const chapterItems: Item[] = chapters.map((c, i) => ({
    key: String(i),
    label: `${clock(c.start)}   ${c.title}`,
    on: i === chapterIdx,
    pick: () => {
      setMenu(null);
      seekTo(c.start);
    },
  }));

  // --- Plex-style header ---
  const logoH = tv ? 64 : width < 700 ? 64 : 96;
  const longRuntime = (min: number) => {
    const h = Math.floor(min / 60);
    const m = Math.round(min % 60);
    return [h ? `${h} hour${h > 1 ? 's' : ''}` : '', m ? `${m} minute${m > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ');
  };
  const runtimeMin = epInfo.runtime ?? request.runtimeMinutes ?? (duration ? Math.round(duration / 60) : 0);
  const airDate = epInfo.airDate ? new Date(`${epInfo.airDate}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const metaLine = (
    isEpisode
      ? [`S${request.season}`, `E${request.episode}`, request.episodeTitle, airDate, runtimeMin ? `${runtimeMin} minutes` : '']
      : [request.year ? String(request.year) : '', runtimeMin ? longRuntime(runtimeMin) : '']
  )
    .filter(Boolean)
    .join(' • ');
  const resLabel = (w = 0, h = 0) => (h >= 2000 || w >= 3600 ? '4K' : h >= 1000 || w >= 1800 ? '1080p' : h >= 700 || w >= 1200 ? '720p' : h ? `${h}p` : '');
  const shownAudio = probe?.audio[converted ? audioIndex : 0];
  const formatChips = probe?.video
    ? [
        [resLabel(probe.video.width, probe.video.height), probe.video.hdr ? 'HDR' : '', CODEC_V[probe.video.codec] ?? probe.video.codec.toUpperCase()].filter(Boolean).join(' ') +
          (converted && effectiveQuality !== 'original' ? ` → ${effectiveQuality}p H.264` : ''),
        ...(shownAudio
          ? [
              [language(shownAudio.language), CODEC[shownAudio.codec] ?? shownAudio.codec.toUpperCase(), shownAudio.channels ? CHANNELS[shownAudio.channels] ?? `${shownAudio.channels}ch` : '']
                .filter(Boolean)
                .join(' ') + (converted ? ' → AAC Stereo' : ''),
            ]
          : []),
      ]
    : [];
  const formatNote = tvOn
    ? 'Playing over AirPlay'
    : converted
    ? effectiveQuality === 'original'
      ? 'Converting the audio because this browser can’t play it as it is.'
      : `Converting the video to ${effectiveQuality}p${probe?.gpu ? ' on the GPU' : ''} because this browser can’t play it as it is.`
    : '';
  // Casting: the film carries on there from the same spot, and this page becomes its remote (CastBar).
  const cast = useCast();
  const castThis = async () => {
    if (!stream.profileId) return;
    const was = player.playing;
    player.pause();
    if (!cast.connected && !(await connectCast())) return void (was && player.play());
    const at = posRef.current.position;
    save();
    leaving.current = true;
    const sound = probe?.audio[audioIndex];
    const words = probe?.subs.find((s) => s.index === subIndex);
    void castFilm(servers, stream, request, at, probe ? { audio: sound?.index, audioLang: sound?.language, sub: words && !words.image ? words.index : undefined, subLang: words ? (words.language ?? 'und') : null } : undefined);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const pipSupported = Platform.OS === 'web' && !tv && typeof document !== 'undefined' && !!(document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled;
  const pictureInPicture = () => {
    const v = document.querySelector('video') as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null;
    if ((document as Document & { pictureInPictureElement?: Element }).pictureInPictureElement) void (document as Document & { exitPictureInPicture: () => Promise<void> }).exitPictureInPicture();
    else void v?.requestPictureInPicture?.().catch(() => undefined);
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
      style={[styles.wrap, Platform.OS === 'web' ? (styles.webFixed as object) : null]}
      onLayout={(e: LayoutChangeEvent) => {
        setWidth(e.nativeEvent.layout.width);
        setShortScreen(e.nativeEvent.layout.height < 480);
      }}
      {...(Platform.OS === 'web' ? ({ onMouseMove: poke } as object) : {})}
    >
      <StatusBar hidden />
      {/* A <video> ignores left/right/top/bottom and draws at its own size, so it needs an explicit
          100% x 100% on web or it spills out of the player (the controls then sit in a corner). */}
      <VideoView style={styles.video} player={player} nativeControls={false} contentFit="contain" allowsPictureInPicture playsInline />
      {tv ? (
        // TV: with the controls hidden nothing else on screen can take focus, and Android only hands
        // remote buttons to the app through the focused view - so this invisible layer holds focus
        // then (the buttons themselves are handled in useTVEventHandler above).
        <Pressable style={StyleSheet.absoluteFill} focusable={!controls} hasTVPreferredFocus={!controls} onPress={() => undefined} accessibilityLabel="Player" />
      ) : Platform.OS === 'web' ? (
        <Pressable style={StyleSheet.absoluteFill} onPress={onSurfacePress}>
          <View ref={tapLayer} style={StyleSheet.absoluteFill} />
        </Pressable>
      ) : (
        <View style={StyleSheet.absoluteFill} onTouchStart={onSurfaceTouchStart} onTouchEnd={onSurfaceTouch} />
      )}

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

      {cue ? (
        <View style={[styles.cueWrap, { bottom: controls ? 130 : prefs.subPos === 'raised' ? 120 : peek ? 72 + bottomGap : 40 }]} pointerEvents="none">
          <Text
            style={[
              styles.cue,
              { fontSize: (width < 700 ? 17 : 24) * SUB_SCALE[prefs.subSize], lineHeight: (width < 700 ? 23 : 32) * SUB_SCALE[prefs.subSize], color: SUB_COLOR[prefs.subColor] },
              prefs.subLook === 'box' ? null : styles.cueNoBox,
              prefs.subLook === 'outline' ? styles.cueOutline : prefs.subLook === 'shadow' ? styles.cueShadow : null,
            ]}
          >
            {cue.text}
          </Text>
        </View>
      ) : null}

      {controls ? (
        <>
          <LinearGradient
            colors={['rgba(0,0,0,0.88)', 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0)']}
            locations={[0, 0.6, 1]}
            style={[styles.topShade, { paddingTop: 20 + insets.top, paddingLeft: 24 + insets.left, paddingRight: 24 + insets.right }]}
            pointerEvents="box-none"
          >
            {!logo && request.poster && (!playing || scrub !== null) ? (
              <Image source={{ uri: request.poster }} style={[styles.art, width < 700 && { width: 56, height: 84 }]} />
            ) : null}
            <View style={styles.header} pointerEvents="box-none">
              {logo ? (
                <Image
                  source={{ uri: logo.uri }}
                  style={{ height: logoH, width: Math.min(logoH * logo.aspect, width * 0.5) }}
                  resizeMode="contain"
                  accessibilityLabel={request.title}
                />
              ) : (
                <Text style={[styles.title, tv && styles.tvTitle]} numberOfLines={1}>
                  {request.title}
                </Text>
              )}
              {metaLine ? (
                <Text style={styles.meta} numberOfLines={width < 600 ? 2 : 1}>
                  {metaLine}
                </Text>
              ) : null}
              {formatChips.length && width >= 360 ? (
                <View style={styles.fmtRow}>
                  {formatChips.map((c) => (
                    <Text key={c} style={[styles.fmtChip, tv && styles.tvChip]} numberOfLines={1}>
                      {c}
                    </Text>
                  ))}
                </View>
              ) : null}
              {formatNote ? <Text style={[styles.fmtNote, tv && styles.tvSubtitle]}>{formatNote}</Text> : null}
            </View>
            <View style={styles.topRight}>
              {converted && airPlayHere() ? (
                <Pressable style={styles.topIcon} onPress={airPlay} hitSlop={8} accessibilityLabel="AirPlay">
                  <MaterialIcons name="airplay" size={26} color={tvOn ? colors.brand : '#fff'} />
                </Pressable>
              ) : null}
              {converted && cast.available ? (
                <Pressable style={styles.topIcon} onPress={() => void castThis()} hitSlop={8} accessibilityLabel="Cast to a TV">
                  <MaterialIcons name="cast" size={26} color="#fff" />
                </Pressable>
              ) : null}
              {pipSupported ? (
                <Pressable style={styles.topIcon} onPress={pictureInPicture} hitSlop={8} accessibilityLabel="Picture in picture">
                  <MaterialIcons name="picture-in-picture-alt" size={26} color="#fff" />
                </Pressable>
              ) : null}
              {showClose ? (
                <Pressable style={(st) => [styles.topIcon, fx(st)]} onPress={() => router.back()} hitSlop={8} accessibilityLabel="Close">
                  <Ionicons name="close" size={32 * ic} color="#fff" />
                </Pressable>
              ) : null}
            </View>
          </LinearGradient>

          {/* Centre: previous / play-pause / next, like Plex (the TV uses the bottom row instead). */}
          {!tv ? (
            <View style={styles.centre} pointerEvents="box-none">
              <View style={[styles.transport, width < 500 && { gap: 28 }]}>
                {isEpisode ? (
                  <Pressable style={styles.sideCircle} onPress={previous} hitSlop={8} accessibilityLabel={chapters.length ? 'Previous chapter' : 'Back to the start'}>
                    <Ionicons name="play-skip-back" size={26} color="#fff" />
                  </Pressable>
                ) : null}
                <Pressable style={styles.bigPlay} onPress={toggle} accessibilityLabel={playing ? 'Pause' : 'Play'}>
                  <Ionicons name={playing ? 'pause' : 'play'} size={40} color="#fff" style={playing ? undefined : { marginLeft: 5 }} />
                </Pressable>
                {isEpisode ? (
                  <Pressable
                    style={[styles.sideCircle, !next && !chapters.length && { opacity: 0.35 }]}
                    disabled={!next && !chapters.length}
                    onPress={() => (next ? playNext(false) : nextChapter())}
                    hitSlop={8}
                    accessibilityLabel={next ? 'Next episode' : 'Next chapter'}
                  >
                    <Ionicons name="play-skip-forward" size={26} color="#fff" />
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}

          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0.9)']}
            locations={[0, 0.4, 1]}
            style={[styles.bottomShade, { paddingBottom: 18 + bottomGap, paddingLeft: 24 + insets.left, paddingRight: 24 + insets.right }]}
            pointerEvents="box-none"
          >
            <View style={styles.bottomRow}>
              <Text style={[styles.clock, tv && styles.tvTime]}>
                {clock(shown)} / {duration ? clock(duration) : '--:--'}
              </Text>
              {duration && width >= 640 ? <Text style={styles.endsAt}>Ends {endsAt(duration - shown)}</Text> : null}
              {tv ? (
                <>
                  <Pressable style={(st) => [styles.barButton, fx(st)]} onPress={() => skip(-10)} accessibilityLabel="Back 10 seconds">
                    <Ionicons name="play-back" size={24 * ic} color="#fff" />
                  </Pressable>
                  <Pressable style={(st) => [styles.barButton, fx(st)]} onPress={toggle} accessibilityLabel={playing ? 'Pause' : 'Play'}>
                    <Ionicons name={playing ? 'pause' : 'play'} size={26 * ic} color="#fff" />
                  </Pressable>
                  <Pressable style={(st) => [styles.barButton, fx(st)]} onPress={() => skip(30)} accessibilityLabel="Forward 30 seconds">
                    <Ionicons name="play-forward" size={24 * ic} color="#fff" />
                  </Pressable>
                </>
              ) : null}
              <View style={{ flex: 1 }} />
              {tv && next ? (
                <Pressable style={(st) => [styles.barButton, styles.nextButton, fx(st)]} onPress={() => playNext(false)} accessibilityLabel="Next episode">
                  <Ionicons name="play-skip-forward" size={22 * ic} color="#fff" />
                  <Text style={[styles.nextText, tv && styles.tvSubtitle]}>Next episode</Text>
                </Pressable>
              ) : null}
              {chapters.length ? (
                <Pressable style={(st) => [styles.barButton, menu === 'chapters' && styles.iconOn, fx(st)]} onPress={() => setMenu(menu === 'chapters' ? null : 'chapters')} accessibilityLabel="Chapters">
                  <Ionicons name="list" size={28 * ic} color="#fff" />
                </Pressable>
              ) : null}
              {audioItems.length > 1 || converted ? (
                <Pressable style={(st) => [styles.barButton, menu === 'audio' && styles.iconOn, fx(st)]} accessibilityLabel="Audio" onPress={() => setMenu(menu === 'audio' ? null : 'audio')}>
                  <MaterialIcons name="audiotrack" size={26 * ic} color="#fff" />
                </Pressable>
              ) : null}
              {hasSubs ? (
                <Pressable style={(st) => [styles.barButton, menu === 'subtitles' && styles.iconOn, fx(st)]} accessibilityLabel="Subtitles" onPress={() => setMenu(menu === 'subtitles' ? null : 'subtitles')}>
                  <MaterialIcons name={subsOn ? 'subtitles' : 'subtitles-off'} size={27 * ic} color="#fff" />
                </Pressable>
              ) : null}
              {Platform.OS === 'web' ? (
                <Pressable style={styles.barButton} onPress={toggleMute} accessibilityLabel={muted ? 'Unmute' : 'Mute'}>
                  <Ionicons name={muted ? 'volume-mute' : 'volume-medium'} size={27} color="#fff" />
                </Pressable>
              ) : null}
              <Pressable style={(st) => [styles.barButton, (menu === 'settings' || menu === 'quality') && styles.iconOn, fx(st)]} onPress={() => setMenu(menu === 'settings' ? null : 'settings')} accessibilityLabel="Settings">
                <Ionicons name="settings-sharp" size={26 * ic} color="#fff" />
                {converted && quality !== 'auto' ? <Text style={styles.iconBadge}>{QUALITY_LABEL[quality]}</Text> : null}
              </Pressable>
              {Platform.OS === 'web' && !touch ? (
                <Pressable style={styles.barButton} onPress={fullscreen} accessibilityLabel="Full screen">
                  <Ionicons name="expand" size={25} color="#fff" />
                </Pressable>
              ) : null}
            </View>
            {tv ? (
              <Pressable
                style={styles.barHit}
                hasTVPreferredFocus
                onFocus={() => setBarFocused(true)}
                onBlur={() => {
                  setBarFocused(false);
                  setScrub(null);
                }}
                onPress={() => {
                  const sc = now.current.scrub;
                  if (sc !== null) {
                    setScrub(null);
                    seekTo(sc);
                  } else toggle();
                }}
                onLayout={(e) => setBarWidth(e.nativeEvent.layout.width || 1)}
              >
                <View style={[styles.barTrack, barFocused && styles.barTrackActive]}>
                  <View style={[styles.barFill, { width: `${progress * 100}%` }]} />
                  {ticks}
                </View>
                <View style={[styles.knob, { left: `${progress * 100}%` }, barFocused && styles.knobActive]} />
                {scrub !== null ? scrubTip : null}
              </Pressable>
            ) : (
              <View
                style={styles.barHit}
                onLayout={(e) => setBarWidth(e.nativeEvent.layout.width || 1)}
                onStartShouldSetResponder={() => true}
                onMoveShouldSetResponder={() => true}
                onResponderGrant={(e) => setScrub(fraction(e.nativeEvent.locationX) * duration)}
                onResponderMove={(e) => setScrub(fraction(e.nativeEvent.locationX) * duration)}
                onResponderRelease={(e) => {
                  const t = fraction(e.nativeEvent.locationX) * duration;
                  setScrub(null);
                  if (duration) seekTo(t);
                }}
                onResponderTerminate={() => setScrub(null)}
              >
                <View style={[styles.barTrack, scrub !== null && styles.barTrackActive]} pointerEvents="none">
                  <View style={[styles.barFill, { width: `${progress * 100}%` }]} />
                  {ticks}
                </View>
                <View style={[styles.knob, { left: `${progress * 100}%` }, scrub !== null && styles.knobActive]} pointerEvents="none" />
                {scrub !== null ? scrubTip : null}
              </View>
            )}
          </LinearGradient>
        </>
      ) : null}

      {note ? (
        <View style={styles.note} pointerEvents="none">
          <Text style={styles.noteText}>{note}</Text>
        </View>
      ) : null}

      {skipTarget && !showUpNext ? (
        <Pressable
          style={(st) => [styles.skipIntro, { bottom: (controls ? (tv ? 104 : 120) : peek ? 72 : 40) + bottomGap, right: 24 + insets.right }, fx(st)]}
          focusable={!tv || controls}
          onPress={() => {
            userActed();
            seekTo(skipTarget.to);
          }}
        >
          <Text style={[styles.skipIntroText, tv && styles.tvSubtitle]}>{skipTarget.label}</Text>
          <Ionicons name="play-skip-forward" size={16 * ic} color="#fff" />
        </Pressable>
      ) : null}

      {showUpNext && next && !asking ? (
        <View style={[styles.upNext, shortScreen && styles.upNextShort, { bottom: (controls ? (tv ? 104 : 120) : peek ? 72 : 40) + bottomGap, right: 24 + insets.right }]}>
          <Pressable style={shortScreen ? styles.upNextSide : styles.upNextImage} focusable={!tv} onPress={() => playNext(false)} accessibilityLabel="Play next episode">
            {next.image ? <Image source={{ uri: `https://image.tmdb.org/t/p/w780${next.image}` }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
          </Pressable>
          <View style={[styles.upNextBody, shortScreen && { flex: 1, padding: 0 }]}>
            <Text style={styles.upNextLabel}>UP NEXT</Text>
            <Text style={[styles.upNextTitle, shortScreen && { fontSize: 16 }]} numberOfLines={shortScreen ? 1 : 2}>
              {next.name || `Episode ${next.episode}`}
            </Text>
            <Text style={styles.upNextMeta}>
              S{next.season} E{next.episode}
              {next.runtime ? ` · ${next.runtime} min` : ''}
            </Text>
            <View style={styles.upNextRow}>
              <Pressable style={(st) => [styles.upNextPlay, fx(st)]} focusable={!tv || controls} onPress={() => playNext(false)}>
                <Ionicons name="play" size={16 * ic} color="#fff" />
                <Text style={styles.upNextPlayText}>{playing && prefs.autoPlay ? `Play now · ${Math.max(0, countdown)}` : 'Play now'}</Text>
              </Pressable>
              <Pressable style={(st) => [styles.upNextHide, fx(st)]} focusable={!tv || controls} onPress={() => setUpNextHidden(true)}>
                <Text style={styles.upNextHideText}>Hide</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {peek && !controls ? (
        <LinearGradient
          colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.8)']}
          style={[styles.peek, { paddingBottom: 24 + bottomGap, paddingLeft: 24 + insets.left, paddingRight: 24 + insets.right }]}
          pointerEvents="none"
        >
          <Text style={[styles.peekTime, tv && styles.tvTime]}>{clock(peekAt)}</Text>
          <View style={styles.peekBar} accessibilityLabel="Position">
            <View style={styles.barTrack}>
              <View style={[styles.barFill, { width: `${peekShare}%` }]} />
            </View>
            <View style={[styles.knob, { left: `${peekShare}%` }]} />
          </View>
          <Text style={[styles.peekTime, tv && styles.tvTime]}>{duration ? clock(duration) : '--:--'}</Text>
        </LinearGradient>
      ) : null}

      {stats ? (
        <View style={[styles.stats, { top: 70 + insets.top, right: 16 + insets.right }]}>
          <View style={styles.menuHeader}>
            <Text style={styles.statsTitle}>Stats for nerds</Text>
            <Pressable onPress={() => setStats(false)} hitSlop={10}>
              <Ionicons name="close" size={18} color={colors.textSecondary} />
            </Pressable>
          </View>
          {statRows.map(([k, v]) => (
            <View key={k} style={styles.statRow}>
              <Text style={styles.statKey}>{k}</Text>
              <Text style={styles.statVal} numberOfLines={2}>
                {v}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {menu ? (
        <View style={[styles.menu, { bottom: 100 + bottomGap, right: 16 + insets.right }]}>
          <View style={styles.menuHeader}>
            <Text style={styles.menuTitle}>{menu === 'audio' ? 'Audio' : menu === 'quality' ? 'Quality' : menu === 'settings' ? 'Player settings' : menu === 'chapters' ? 'Chapters' : 'Subtitles'}</Text>
            <Pressable onPress={() => setMenu(null)} hitSlop={10}>
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </Pressable>
          </View>
          {menu === 'audio' && converted ? <Text style={styles.menuHint}>Converted to stereo for the browser. The phone and TV apps play the original.</Text> : null}
          <ScrollView style={{ maxHeight: tv ? 280 : 300 }}>
            {menu === 'settings' ? <Text style={styles.menuHint}>Press a setting to change it. Saved to your profile.</Text> : null}
            {menu === 'quality' ? <Text style={styles.menuHint}>Lower it if the picture freezes or keeps loading.</Text> : null}
            {(menu === 'audio'
              ? audioItems
              : menu === 'quality'
                ? (['auto', 'original', '1080', '720'] as const).map((q) => ({ key: q, label: QUALITY_LONG[q], on: q === quality, pick: () => pickQuality(q) }))
                : menu === 'settings'
                  ? settingsItems
                  : menu === 'chapters'
                    ? chapterItems
                    : subItems
            ).map((item) => (
              <Pressable key={item.key} style={(st) => [styles.menuItem, item.on && styles.menuItemOn, fx(st)]} onPress={item.pick} hasTVPreferredFocus={tv && (item.on || ((menu === 'settings') && item.key === 'size'))}>
                <Text style={[styles.menuText, item.on && { color: '#fff', fontWeight: '700' }]} numberOfLines={2}>
                  {item.label}
                </Text>
                {item.on ? <Ionicons name="checkmark" size={18} color={colors.brand} /> : null}
              </Pressable>
            ))}
            {menu === 'audio' && !audioItems.length ? <Text style={styles.menuHint}>Only one audio track.</Text> : null}
          </ScrollView>
        </View>
      ) : null}

      {asking && next ? (
        <View style={[styles.errorPanel, { zIndex: 20 }]}>
          <Text style={styles.askLead}>Are you still watching</Text>
          <Text style={styles.askTitle}>{request.title}?</Text>
          <Text style={styles.errorHint}>
            Next: S{next.season} E{next.episode}
            {next.name ? ` · ${next.name}` : ''}
          </Text>
          <Pressable style={(st) => [styles.askYes, fx(st)]} onPress={() => playNext(false)}>
            <Ionicons name="play" size={18} color="#fff" />
            <Text style={styles.askYesText}>Continue watching</Text>
          </Pressable>
          <Pressable style={(st) => [styles.askNo, fx(st)]} onPress={() => router.back()}>
            <Text style={styles.upNextHideText}>I’m done</Text>
          </Pressable>
        </View>
      ) : null}
      {error ? <ErrorPanel error={error} fileName={stream.fileName} onAnother={stream.profileId ? tryAnother : undefined} /> : null}
    </View>
  );
}

type Quality = 'auto' | 'original' | '1080' | '720';
// Wi-Fi/Ethernet (browsers that say - Android Chrome does): Auto keeps the original file.
function onFastNetwork(): boolean {
  const c = typeof navigator !== 'undefined' ? (navigator as Navigator & { connection?: { type?: string } }).connection : undefined;
  return c?.type === 'wifi' || c?.type === 'ethernet';
}
const QUALITY_LABEL: Record<Quality, string> = { auto: 'Auto', original: 'Original', '1080': '1080p', '720': '720p' };
const QUALITY_LONG: Record<Quality, string> = {
  auto: onFastNetwork() ? 'Auto (original on Wi-Fi)' : 'Auto (shrinks big remuxes)',
  original: 'Original (full quality - needs a fast connection)',
  '1080': '1080p · 8 Mbit/s',
  '720': '720p · 4 Mbit/s',
};

function ErrorPanel({ error, fileName, onAnother }: { error: string; fileName: string; onAnother?: () => void }) {
  return (
    <View style={styles.errorPanel}>
      <Ionicons name="alert-circle-outline" size={40} color={colors.danger} />
      <Text style={styles.errorTitle}>Playback stopped</Text>
      <Text style={styles.errorText}>{error}</Text>
      <Text style={styles.errorHint}>{fileName}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }}>
        {onAnother ? (
          <Pressable style={styles.errorButton} onPress={onAnother}>
            <Text style={styles.errorButtonText}>Try another release</Text>
          </Pressable>
        ) : null}
        <Pressable style={[styles.errorButton, onAnother && { backgroundColor: colors.surface }]} onPress={() => router.back()}>
          <Text style={styles.errorButtonText}>Go back</Text>
        </Pressable>
      </View>
    </View>
  );
}

// Words straight over the picture: white, with a soft dark edge so a bright scene can't swallow them.
const OVER_PICTURE = { color: '#fff', textShadowColor: 'rgba(0,0,0,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 } as const;

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  // On web the player covers the whole window, above the app's navigation.
  webFixed: { position: 'fixed' as 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000 },
  video: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  centre: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  spinner: { backgroundColor: 'rgba(19,20,25,0.7)', borderRadius: 40, padding: 18 },
  topShade: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingHorizontal: 24, paddingTop: 20, paddingBottom: 56 },
  header: { flex: 1, gap: 6, alignItems: 'flex-start' },
  meta: { ...OVER_PICTURE, fontSize: 16, lineHeight: 21, fontWeight: '700' },
  fmtRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  fmtChip: { color: '#fff', fontSize: 13, fontWeight: '600', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', backgroundColor: 'rgba(0,0,0,0.55)', overflow: 'hidden' },
  tvChip: { fontSize: 11, paddingHorizontal: 8, paddingVertical: 3 },
  fmtNote: { ...OVER_PICTURE, fontSize: 14, marginTop: 2 },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 22 },
  topIcon: { padding: 6, borderRadius: 8 },
  sideCircle: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(19,20,25,0.62)', alignItems: 'center', justifyContent: 'center' },
  clock: { ...OVER_PICTURE, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'], marginRight: 8 },
  art: { width: 72, height: 108, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  cueWrap: { position: 'absolute', left: 24, right: 24, alignItems: 'center' },
  cue: { color: '#fff', fontSize: 24, fontWeight: '600', textAlign: 'center', backgroundColor: 'rgba(0,0,0,0.6)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, lineHeight: 32 },
  stats: { position: 'absolute', top: 70, right: 16, width: 360, maxWidth: '92%', backgroundColor: 'rgba(19,20,25,0.9)', borderRadius: 12, padding: 12, gap: 3, borderWidth: 1, borderColor: colors.border },
  statsTitle: { color: colors.brand, fontSize: 13, fontWeight: '800', letterSpacing: 0.5 },
  statRow: { flexDirection: 'row', gap: 10 },
  statKey: { color: colors.textMuted, fontSize: 12, width: 104, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined },
  statVal: { color: '#fff', fontSize: 12, flex: 1, fontFamily: Platform.OS === 'web' ? 'monospace' : undefined },
  tapToPlay: { width: 96, height: 96, borderRadius: 48, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  tapHint: { color: '#fff', fontSize: 15, fontWeight: '700', marginTop: 12 },
  tick: { position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: 'rgba(0,0,0,0.75)' },
  scrubTipThumb: { width: 176, marginLeft: -88, padding: 4, gap: 4, bottom: 32 },
  thumb: { width: 168, height: 94, borderRadius: 6, backgroundColor: '#000' },
  cueNoBox: { backgroundColor: 'transparent' },
  cueOutline: { textShadowColor: '#000', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 4 },
  cueShadow: { textShadowColor: 'rgba(0,0,0,0.9)', textShadowOffset: { width: 2, height: 2 }, textShadowRadius: 3 },
  note: { position: 'absolute', top: 24, alignSelf: 'center', backgroundColor: 'rgba(19,20,25,0.9)', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 10 },
  noteText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  tvFocus: { backgroundColor: 'rgba(255,255,255,0.18)', borderColor: colors.brand, borderWidth: 2, transform: [{ scale: 1.05 }] },
  tvTitle: { fontSize: 18 },
  tvSubtitle: { fontSize: 13 },
  tvTime: { fontSize: 13, minWidth: 52 },
  endsAt: { ...OVER_PICTURE, fontSize: 16, fontWeight: '700' },
  nextButton: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 },
  nextText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  skipIntro: { position: 'absolute', right: 24, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(19,20,25,0.85)', borderColor: 'rgba(255,255,255,0.7)', borderWidth: 1, borderRadius: 6, paddingHorizontal: 18, paddingVertical: 11 },
  skipIntroText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  upNext: { position: 'absolute', right: 24, width: 400, maxWidth: '90%', backgroundColor: 'rgba(19,20,25,0.94)', borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  // A phone on its side: the picture beside the words, not above them.
  upNextShort: { width: 460, flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12 },
  upNextImage: { width: '100%', aspectRatio: 16 / 9, backgroundColor: colors.surfaceAlt },
  upNextSide: { width: '42%', aspectRatio: 16 / 9, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  upNextBody: { padding: 16, gap: 6 },
  upNextLabel: { color: colors.brand, fontSize: 12, fontWeight: '900', letterSpacing: 1.2 },
  upNextTitle: { color: '#fff', fontSize: 19, fontWeight: '700' },
  upNextMeta: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  upNextRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  upNextPlay: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.brand, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 9 },
  upNextPlayText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  upNextHide: { borderRadius: 6, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: colors.surfaceAlt },
  upNextHideText: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
  peek: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 48, flexDirection: 'row', alignItems: 'center', gap: 16 },
  peekBar: { flex: 1, height: 22, justifyContent: 'center' },
  peekTime: { ...OVER_PICTURE, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  roundButton: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(29,31,39,0.75)', alignItems: 'center', justifyContent: 'center' },
  title: { ...OVER_PICTURE, fontSize: 20, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 14, marginTop: 3 },
  epTag: { color: colors.brand, fontWeight: '800' },
  transport: { flexDirection: 'row', alignItems: 'center', gap: 44 },
  bigPlay: { width: 84, height: 84, borderRadius: 42, backgroundColor: 'rgba(19,20,25,0.72)', alignItems: 'center', justifyContent: 'center' },
  skip: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center' },
  skipText: { position: 'absolute', color: '#fff', fontSize: 10, fontWeight: '800', top: 23 },
  flash: { backgroundColor: 'rgba(29,31,39,0.85)', borderRadius: 24, paddingHorizontal: 20, paddingVertical: 10 },
  flashText: { color: '#fff', fontSize: 20, fontWeight: '800' },
  bottomShade: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 24, paddingTop: 70, paddingBottom: 18, gap: 10 },
  timeline: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // Tall grab area (the bar itself is thin); on the web, touch-action none stops the browser
  // treating a drag along the bar as a page scroll and cancelling it - which left only taps.
  barHit: { height: 44, marginVertical: -8, justifyContent: 'center', ...(Platform.OS === 'web' ? ({ touchAction: 'none', cursor: 'pointer' } as object) : null) },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.28)', overflow: 'hidden' },
  barTrackActive: { height: 8, borderRadius: 4 },
  barFill: { height: '100%', backgroundColor: colors.brand },
  knob: { position: 'absolute', width: 22, height: 22, borderRadius: 11, marginLeft: -11, backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 4 },
  knobActive: { width: 28, height: 28, borderRadius: 14, marginLeft: -14 },
  scrubTip: { position: 'absolute', bottom: 28, marginLeft: -36, width: 72, alignItems: 'center', backgroundColor: colors.surface, borderRadius: 8, paddingVertical: 4 },
  scrubText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  time: { color: '#fff', fontSize: 13, fontWeight: '700', minWidth: 56, fontVariant: ['tabular-nums'] },
  timeDim: { color: colors.textSecondary, textAlign: 'right' },
  bottomRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  barButton: { padding: 8, borderRadius: 8 },
  iconOn: { opacity: 1, borderBottomWidth: 2, borderBottomColor: colors.brand },
  iconBadge: { position: 'absolute', right: 0, bottom: 2, color: colors.brand, fontSize: 9, fontWeight: '800' },
  menu: { position: 'absolute', right: 16, bottom: 100, width: 320, maxWidth: '90%', backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 4, borderWidth: 1, borderColor: colors.border },
  menuHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  menuTitle: { color: '#fff', fontSize: 16, fontWeight: '800' },
  menuHint: { color: colors.textMuted, fontSize: 12, marginBottom: 6, lineHeight: 17 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 10 },
  menuItemOn: { backgroundColor: colors.surfaceAlt },
  menuText: { color: colors.textSecondary, fontSize: 14, flex: 1 },
  errorPanel: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: 'rgba(19,20,25,0.92)', padding: 32 },
  askLead: { color: colors.textSecondary, fontSize: 17, fontWeight: '600' },
  askTitle: { color: '#fff', fontSize: 28, fontWeight: '800', textAlign: 'center' },
  askYes: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, width: 260, marginTop: 12, backgroundColor: colors.brand, borderRadius: 10, paddingVertical: 13 },
  askYesText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  askNo: { alignItems: 'center', width: 260, backgroundColor: colors.surfaceAlt, borderRadius: 10, paddingVertical: 13 },
  errorTitle: { color: '#fff', fontSize: 18, fontWeight: '800' },
  errorText: { color: colors.textPrimary, fontSize: 14, textAlign: 'center', maxWidth: 560, lineHeight: 20 },
  errorHint: { color: colors.textMuted, fontSize: 12, textAlign: 'center' },
  errorButton: { marginTop: 8, backgroundColor: colors.brand, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 10 },
  errorButtonText: { color: '#fff', fontWeight: '700' },
});
