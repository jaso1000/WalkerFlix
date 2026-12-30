// Stats for nerds: what's playing and how the delivery's going, refreshed every second. The same goes to the
// server for Watch Stats.
import { useEffect, useRef, useState } from 'react';
import type { PlayRequest } from '../../lib/playSession';
import type { StreamReady } from '../../lib/stream';
import { reportPlayback } from '../../lib/watchState';
import type { Probe, Quality, Segments, ServerAudio, ServerSub } from './types';
import { clock, CODEC_V, serverAudioLabel, subLabel } from './words';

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

type Live = { size?: string; ahead?: number; dropped?: string };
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

interface Playing {
  /** The panel's open. */
  showing: boolean;
  stream: StreamReady;
  request: PlayRequest;
  position: number;
  duration: number;
  offset: number;
  probe: Probe | null;
  audio?: ServerAudio;
  sub?: ServerSub;
  sending: Quality;
  air: boolean;
  tvOn: boolean;
  segs: Segments;
}

/** The panel's rows, while it's open. */
export function useStats({ showing, stream, request, position, duration, offset, probe, audio, sub, sending, air, tvOn, segs }: Playing): [string, string][] {
  const [live, setLive] = useState<Live>({});
  const stalls = useRef<Stalls>({ n: 0, ms: 0, from: 0, jump: 0, played: false });
  useEffect(() => {
    if (!showing) return;
    const read = () => {
      const l = readWeb();
      if (l) setLive(l);
    };
    read();
    const id = setInterval(read, 1000);
    return () => clearInterval(id);
  }, [showing]);
  const chapters = probe?.chapters ?? [];
  const chapter = chapters.find((c) => position >= c.start && position < c.end);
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
        : sending === 'original'
          ? 'Server: video copied, audio → AAC stereo'
          : `Server: re-encoded to ${sending}p H.264 on the ${probe?.gpu && !sub?.image ? 'Intel GPU' : 'CPU'}${probe?.video?.hdr && probe?.gpu ? ', HDR tone-mapped to SDR' : ''}${sub?.image ? ' with subtitles burned in' : ''}, audio → AAC stereo`,
    ],
    ['Audio', audio ? serverAudioLabel(audio) : '?'],
    ['Subtitles', sub ? subLabel(sub) : 'Off'],
    ...(live.size ? ([['Showing', live.size]] as [string, string][]) : []),
    ['Buffered ahead', live.ahead !== undefined ? `${live.ahead.toFixed(1)} s` : '…'],
    ...(live.dropped ? ([['Dropped frames', live.dropped]] as [string, string][]) : []),
    ...(chapters.length ? ([['Chapters', `${chapters.length}${chapter ? ` (in ${chapter.title})` : ''}`]] as [string, string][]) : []),
    ['Position', `${clock(position)} / ${clock(duration)} (stream from ${clock(offset)})`],
    ['Skip intro', segs.intro ? `${clock(segs.intro.start)}–${segs.intro.end !== null ? clock(segs.intro.end) : 'end'} (${segs.source})` : 'not known for this one'],
    ['Release', stream.release.title],
    ...webRows(stalls.current),
  ];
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

  return showing ? rowsFor(live) : [];
}
