// What this Android device can show and play, read from the hardware - see
// DeviceCapsModule.kt. src/lib/deviceCaps.ts is the only caller and falls back
// to an estimate when this returns null (web, iOS, or a build without it).
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface NativeDeviceCaps {
  maxHeight: number;
  hevc: boolean;
  av1: boolean;
  dolbyVision: boolean;
  hdr10: boolean;
  hdr10Plus: boolean;
  audio: { trueHd: boolean; dts: boolean; eac3: boolean; ac3: boolean };
  isTV: boolean;
}

const Native = requireOptionalNativeModule<{ getDeviceCaps(): NativeDeviceCaps | null }>('DeviceCaps');

export function getDeviceCaps(): NativeDeviceCaps | null {
  try {
    return Native?.getDeviceCaps() ?? null;
  } catch {
    return null;
  }
}
