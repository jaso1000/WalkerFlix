// The DeviceCaps shape from src/lib/deviceCaps.ts - what a client sends with a play request so the
// server can rank releases for that screen (see services/playFlow.ts). Validated, never trusted further.
export interface DeviceCaps {
  maxHeight: number;
  hevc: boolean;
  av1: boolean;
  dolbyVision: boolean;
  hdr10: boolean;
  hdr10Plus: boolean;
  audio: { trueHd: boolean; dts: boolean; eac3: boolean; ac3: boolean };
  isTV: boolean;
  source: 'device' | 'estimate';
}

const bool = (v: unknown) => v === true;
export function parseCaps(raw: unknown): DeviceCaps {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const a = (c.audio && typeof c.audio === 'object' ? c.audio : {}) as Record<string, unknown>;
  const h = typeof c.maxHeight === 'number' && c.maxHeight > 0 && c.maxHeight <= 4320 ? Math.round(c.maxHeight) : 1080;
  return {
    maxHeight: h,
    hevc: bool(c.hevc),
    av1: bool(c.av1),
    dolbyVision: bool(c.dolbyVision),
    hdr10: bool(c.hdr10),
    hdr10Plus: bool(c.hdr10Plus),
    audio: { trueHd: bool(a.trueHd), dts: bool(a.dts), eac3: a.eac3 !== false, ac3: a.ac3 !== false },
    isTV: bool(c.isTV),
    source: 'device',
  };
}
