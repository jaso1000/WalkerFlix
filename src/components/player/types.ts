// What the server says about a file (/api/stream/.../probe) and about where its intro and credits are.
export interface ServerAudio {
  index: number;
  codec: string;
  channels?: number;
  language?: string;
  title?: string;
  default: boolean;
}
export interface ServerSub {
  index: number;
  codec: string;
  language?: string;
  title?: string;
  default: boolean;
  forced: boolean;
  image: boolean;
}
export interface Probe {
  duration: number;
  bitrate: number;
  video?: { codec: string; width?: number; height?: number; hdr?: boolean; profile?: number; dolbyOnly?: boolean };
  audio: ServerAudio[];
  subs: ServerSub[];
  chapters?: { start: number; end: number; title: string }[];
  gpu?: boolean;
}
export interface Cue {
  start: number;
  end: number;
  text: string;
}

/** Skip intro/recap and end credits (/api/segments, from community intro databases). */
export interface Segment {
  start: number;
  end: number | null;
}
export interface Segments {
  intro?: Segment;
  recap?: Segment;
  credits?: Segment;
  source?: string;
}

/** Which menu is open. */
export type MenuName = 'audio' | 'subtitles' | 'quality' | 'settings' | 'chapters';
/** 'original', or converted by the server to this height. Auto shrinks heavy files (server/src/streamRoutes.ts). */
export type Quality = 'auto' | 'original' | '1080' | '720';
/** How the sound goes: converted to stereo or Dolby Digital, or as it is in the file. */
export type SoundSent = 'aac' | 'ac3' | 'same';
