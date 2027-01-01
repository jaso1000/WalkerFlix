// Stats for nerds: what's playing and how the delivery's going, refreshed every second. The same goes to the
// server for Watch Stats.
import Constants from 'expo-constants';
import { useEffect, useRef, useState } from 'react';
import type { PlayRequest } from '../../lib/playSession';
import type { StreamReady } from '../../lib/stream';
import { reportPlayback } from '../../lib/watchState';
import { tvKind } from '../../tv/tv';
import type { Probe, Quality, Segments, ServerAudio, ServerSub, SoundSent } from './types';
import { clock, CODEC_V, endsAt, serverAudioLabel, subLabel } from './words';

interface Stalls { n: number; ms: number; from: number; jump: number; played: boolean; opened: number; start: number }
/** Lines about the browser itself. */
function webRows(s: Stalls): [string, string][] {
  if (typeof window === 'undefined') return [];
  const net = (navigator as { connection?: { type?: string; effectiveType?: string; downlink?: number } }).connection;
  const waited = (s.ms + (s.from ? Date.now() - s.from : 0)) / 1000;
  return [
    ...(s.start ? ([['Started in', `${(s.start / 1000).toFixed(1)} s`]] as [string, string][]) : []),
    ['Stalls', s.n ? `${s.n}, ${waited.toFixed(1)} s in all` : 'None'],
    ['Screen', `${Math.round(window.screen.width * window.devicePixelRatio)}×${Math.round(window.screen.height * window.devicePixelRatio)}, player ${window.innerWidth}×${window.innerHeight}`],
    ['App', `${Constants.expoConfig?.version ?? '?'} on ${{ samsung: 'a Samsung TV', lg: 'an LG TV' }[tvKind as string] ?? 'the web'}`],
    ...(net?.downlink ? ([['Connection', [net.type, net.effectiveType, `about ${net.downlink} Mbit/s`].filter(Boolean).join(' · ')]] as [string, string][]) : []),
  ];
}

type Live = { size?: string; ahead?: number; dropped?: string; speed?: number; fps?: number };
/** Frames shown when last asked, to work out the frame rate. */
let counted = { at: 0, frames: 0 };
/** What a browser's player says about itself right now. */
const readWeb = (): Live | null => {
  const v = typeof document !== 'undefined' ? document.querySelector('video') : null;
  if (!v) return null;
  let end = v.currentTime;
  for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 0.5 && v.buffered.end(i) > end) end = v.buffered.end(i);
  const q = v.getVideoPlaybackQuality?.();
  const now = performance.now();
  const frames = q?.totalVideoFrames ?? 0;
  const over = (now - counted.at) / 1000;
  const fps = counted.at && over > 0.5 && over < 30 && frames > counted.frames && !v.paused ? (frames - counted.frames) / over : undefined;
  if (over > 0.5) counted = { at: now, frames };
  return {
    fps,
    speed: v.playbackRate,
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
  sound: SoundSent;
  /** In the TV's own player. */
  own: boolean;
  air: boolean;
  tvOn: boolean;
  segs: Segments;
}

/** The panel's rows, while it's open. */
export function useStats({ showing, stream, request, position, duration, offset, probe, audio, sub, sending, sound, own, air, tvOn, segs }: Playing): [string, string][] {
  const [live, setLive] = useState<Live>({});
  const stalls = useRef<Stalls>({ n: 0, ms: 0, from: 0, jump: 0, played: false, opened: Date.now(), start: 0 });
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
  const soundSent = { same: 'audio as it is', ac3: 'audio → Dolby Digital 5.1', aac: 'audio → AAC stereo' }[sound];
  // A web page can't see past the TV: what's known is whether it was given the Dolby sound undecoded.
  const dolby = sound === 'ac3' ? 'Dolby Digital' : sound === 'same' && /^e?ac3$/.test(audio?.codec ?? '') ? (audio?.codec === 'ac3' ? 'Dolby Digital' : 'Dolby Digital+') : undefined;
  const passthrough = dolby ? `Yes, ${dolby} handed to the TV` : `No, ${sound === 'aac' ? 'converted to AAC' : 'decoded here'}`;
  const rowsFor = (live: Live): [string, string][] => [
    ['File', stream.fileName],
    ...(/\.(\w{2,4})$/.test(stream.fileName) ? ([['Container', stream.fileName.split('.').pop()!.toUpperCase()]] as [string, string][]) : []),
    ['Size', stream.size ? `${(stream.size / 1e9).toFixed(1)} GB` : '?'],
    ['Coming from', stream.path.startsWith('disk:') ? 'The server’s drive' : 'Usenet (InfiniDysk)'],
    ...(tvOn ? ([['Playing on', 'AirPlay']] as [string, string][]) : []),
    ...(probe
      ? ([
          ['Video', [CODEC_V[probe.video?.codec ?? ''] ?? probe.video?.codec, probe.video?.width ? `${probe.video.width}×${probe.video.height}` : '', probe.video?.hdr ? 'HDR' : ''].filter(Boolean).join(' · ')],
          ['Bit rate', probe.bitrate ? `${(probe.bitrate / 1e6).toFixed(1)} Mbit/s` : '?'],
          ['Tracks', `${probe.audio.length} audio · ${probe.subs.length} subtitles`],
        ] as [string, string][])
      : []),
    [
      'Delivery',
      air
        ? 'AirPlay: converted by the server to H.264, up to 1080p'
        : own
          ? 'The file as it is, in the TV’s own player'
          : sending === 'original'
          ? `Server: video copied, ${soundSent}`
          : `Server: re-encoded to ${sending}p H.264 on the ${probe?.gpu && !sub?.image ? 'Intel GPU' : 'CPU'}${probe?.video?.hdr && probe?.gpu ? ', HDR tone-mapped to SDR' : ''}${sub?.image ? ' with subtitles burned in' : ''}, ${soundSent}`,
    ],
    ['Audio', audio ? serverAudioLabel(audio) : '?'],
    ...(audio && !air ? ([['Passthrough', passthrough]] as [string, string][]) : []),
    ['Subtitles', sub ? subLabel(sub) : 'Off'],
    ...(live.size ? ([['Showing', [live.size, live.fps ? `${live.fps.toFixed(0)} fps` : ''].filter(Boolean).join(' · ')]] as [string, string][]) : []),
    ['Buffered ahead', live.ahead !== undefined ? `${live.ahead.toFixed(1)} s` : '…'],
    ...(live.dropped ? ([['Dropped frames', live.dropped]] as [string, string][]) : []),
    ...(chapters.length ? ([['Chapters', `${chapters.length}${chapter ? ` (in ${chapter.title})` : ''}`]] as [string, string][]) : []),
    ['Position', `${clock(position)} / ${clock(duration)} (stream from ${clock(offset)})`],
    ...(duration > position ? ([['Ends at', endsAt(duration - position)]] as [string, string][]) : []),
    ...(live.speed && live.speed !== 1 ? ([['Speed', `${live.speed}×`]] as [string, string][]) : []),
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
        if (!w.played) w.start = Date.now() - w.opened;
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
