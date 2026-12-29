package com.walkerflix.app.data

import android.app.UiModeManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Point
import android.hardware.display.DisplayManager
import android.media.MediaCodecList
import android.os.Build
import android.view.Display
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import kotlinx.serialization.Serializable

/**
 * What this device can show and play - sent with Play so the server picks a release that suits it
 * (the Expo app's modules/device-caps). DTS and TrueHD always count as playable: the FFmpeg decoder
 * handles them when there's no hardware decoder or HDMI passthrough. `AppState.caps` takes DTS out when this
 * device is set to avoid it.
 */
@Serializable
data class Audio(val trueHd: Boolean, val dts: Boolean, val eac3: Boolean, val ac3: Boolean)

@Serializable
data class DeviceCaps(
    val maxHeight: Int,
    val hevc: Boolean,
    val av1: Boolean,
    val dolbyVision: Boolean,
    val hdr10: Boolean,
    val hdr10Plus: Boolean,
    val audio: Audio,
    val isTV: Boolean,
    val source: String = "device",
) {
    companion object {
        fun isTelevision(ctx: Context): Boolean {
            val ui = ctx.getSystemService(Context.UI_MODE_SERVICE) as UiModeManager
            return ui.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION || ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
        }

        /**
         * The screen's real size. TVs often run their menus at 1080p and say that's the display, even on
         * a 4K panel that shows video in full: Sony's never list a 4K mode at all. Media3 knows where
         * each kind of TV says so.
         */
        @OptIn(UnstableApi::class)
        fun screen(ctx: Context, display: Display): Point = Util.getCurrentDisplayModeSize(ctx, display)

        fun read(ctx: Context): DeviceCaps {
            val tv = isTelevision(ctx)
            val display = (ctx.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager).getDisplay(Display.DEFAULT_DISPLAY)
            var tallest = 0
            display?.supportedModes?.forEach { tallest = maxOf(tallest, minOf(it.physicalWidth, it.physicalHeight)) }
            display?.let { d -> runCatching { screen(ctx, d) }.getOrNull()?.let { tallest = maxOf(tallest, minOf(it.x, it.y)) } }
            var h = when {
                tallest >= 1440 -> 2160
                tallest >= 1000 -> 1080
                tallest >= 700 -> 720
                tallest > 0 -> 480
                else -> 1080
            }
            if (!tv) h = minOf(h, 1080)
            val hdr = mutableSetOf<Int>()
            @Suppress("DEPRECATION")
            display?.hdrCapabilities?.supportedHdrTypes?.forEach { hdr.add(it) }
            if (Build.VERSION.SDK_INT >= 34) display?.supportedModes?.forEach { m -> m.supportedHdrTypes.forEach { hdr.add(it) } }
            val dec = mutableSetOf<String>()
            for (info in MediaCodecList(MediaCodecList.ALL_CODECS).codecInfos) if (!info.isEncoder) info.supportedTypes.forEach { dec.add(it.lowercase()) }
            return DeviceCaps(
                maxHeight = h,
                hevc = "video/hevc" in dec,
                av1 = "video/av01" in dec,
                dolbyVision = "video/dolby-vision" in dec && Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION in hdr,
                hdr10 = Display.HdrCapabilities.HDR_TYPE_HDR10 in hdr,
                hdr10Plus = Build.VERSION.SDK_INT >= 29 && Display.HdrCapabilities.HDR_TYPE_HDR10_PLUS in hdr,
                audio = Audio(trueHd = true, dts = true, eac3 = true, ac3 = true),
                isTV = tv,
            )
        }
    }
}
