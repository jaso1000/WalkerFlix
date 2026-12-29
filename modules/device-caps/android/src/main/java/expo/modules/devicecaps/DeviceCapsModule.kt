package expo.modules.devicecaps

import android.app.UiModeManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.hardware.display.DisplayManager
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.MediaCodecList
import android.os.Build
import android.view.Display
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// What this device can actually show and play, so "just hit Play" picks a
// release that suits it (a 1080p TV never gets a 4K remux; a box without a
// Dolby Vision decoder never gets a DV-only WEB-DL):
//  - the display's real modes (tallest one) and its HDR types
//  - the hardware/software video decoders (HEVC, AV1, Dolby Vision)
//  - audio it can play one way or another: a decoder on the device, or
//    passthrough over HDMI to a TV/receiver (TrueHD/DTS usually only the
//    latter - ExoPlayer has no software decoder for them)
// Phones and tablets are capped at 1080p: a 4K remux on a 6" screen is
// wasted bandwidth. src/lib/deviceCaps.ts does the same in its fallback.
class DeviceCapsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DeviceCaps")

    Function("getDeviceCaps") {
      val context = appContext.reactContext ?: return@Function null
      read(context)
    }
  }

  private fun read(context: Context): Map<String, Any> {
    val isTV = isTelevision(context)
    val display = (context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager).getDisplay(Display.DEFAULT_DISPLAY)

    var tallest = 0
    if (display != null) {
      for (mode in display.supportedModes) tallest = maxOf(tallest, minOf(mode.physicalWidth, mode.physicalHeight))
    }
    var maxHeight = snap(tallest)
    if (!isTV) maxHeight = minOf(maxHeight, 1080)

    val hdrTypes = hdrTypes(display)
    val decoders = decoderTypes()
    val passthrough = hdmiEncodings(context)

    val hasDvDecoder = "video/dolby-vision" in decoders
    return mapOf(
      "maxHeight" to maxHeight,
      "hevc" to ("video/hevc" in decoders),
      "av1" to ("video/av01" in decoders),
      // DV needs both halves: a decoder and a display that takes it.
      "dolbyVision" to (hasDvDecoder && Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION in hdrTypes),
      "hdr10" to (Display.HdrCapabilities.HDR_TYPE_HDR10 in hdrTypes),
      "hdr10Plus" to (Build.VERSION.SDK_INT >= 29 && Display.HdrCapabilities.HDR_TYPE_HDR10_PLUS in hdrTypes),
      "audio" to mapOf(
        "trueHd" to (AudioFormat.ENCODING_DOLBY_TRUEHD in passthrough || "audio/true-hd" in decoders),
        "dts" to (AudioFormat.ENCODING_DTS in passthrough || AudioFormat.ENCODING_DTS_HD in passthrough || "audio/vnd.dts" in decoders),
        "eac3" to (AudioFormat.ENCODING_E_AC3 in passthrough || "audio/eac3" in decoders),
        "ac3" to (AudioFormat.ENCODING_AC3 in passthrough || "audio/ac3" in decoders),
      ),
      "isTV" to isTV,
    )
  }

  private fun isTelevision(context: Context): Boolean {
    val ui = context.getSystemService(Context.UI_MODE_SERVICE) as UiModeManager
    return ui.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
      context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
  }

  // Standard video heights; 1440 and up shows 4K detail.
  private fun snap(px: Int): Int = when {
    px >= 1440 -> 2160
    px >= 1000 -> 1080
    px >= 700 -> 720
    px > 0 -> 480
    else -> 1080
  }

  @Suppress("DEPRECATION")
  private fun hdrTypes(display: Display?): Set<Int> {
    if (display == null) return emptySet()
    val types = mutableSetOf<Int>()
    display.hdrCapabilities?.supportedHdrTypes?.forEach { types.add(it) }
    if (Build.VERSION.SDK_INT >= 34) {
      display.supportedModes.forEach { mode -> mode.supportedHdrTypes.forEach { types.add(it) } }
    }
    return types
  }

  private fun decoderTypes(): Set<String> {
    val out = mutableSetOf<String>()
    for (info in MediaCodecList(MediaCodecList.ALL_CODECS).codecInfos) {
      if (info.isEncoder) continue
      info.supportedTypes.forEach { out.add(it.lowercase()) }
    }
    return out
  }

  // What the HDMI output says the TV/receiver on the other end accepts. Two
  // sources, as ExoPlayer itself uses: the sticky HDMI plug broadcast, and
  // the HDMI/ARC output devices' encodings.
  private fun hdmiEncodings(context: Context): Set<Int> {
    val out = mutableSetOf<Int>()
    try {
      val plug: Intent? = if (Build.VERSION.SDK_INT >= 33) {
        context.registerReceiver(null, IntentFilter(AudioManager.ACTION_HDMI_AUDIO_PLUG), Context.RECEIVER_NOT_EXPORTED)
      } else {
        context.registerReceiver(null, IntentFilter(AudioManager.ACTION_HDMI_AUDIO_PLUG))
      }
      if (plug != null && plug.getIntExtra(AudioManager.EXTRA_AUDIO_PLUG_STATE, 0) == 1) {
        plug.getIntArrayExtra(AudioManager.EXTRA_ENCODINGS)?.forEach { out.add(it) }
      }
    } catch (_: Exception) {
    }
    val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val hdmiTypes = mutableSetOf(AudioDeviceInfo.TYPE_HDMI, AudioDeviceInfo.TYPE_HDMI_ARC)
    if (Build.VERSION.SDK_INT >= 31) hdmiTypes.add(AudioDeviceInfo.TYPE_HDMI_EARC)
    for (device in audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
      if (device.type in hdmiTypes) device.encodings.forEach { out.add(it) }
    }
    return out
  }
}
