package expo.modules.playerextras

import android.graphics.Color
import androidx.annotation.OptIn
import android.os.Build
import android.view.Display
import android.view.View
import android.view.ViewGroup
import androidx.media3.common.C
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.Util
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.abs
import kotlin.math.roundToInt

// Extras for WalkerFlix's player that expo-video doesn't expose. expo-video draws video with Media3's
// PlayerView, so this finds the PlayerView(s) on screen and works with them directly:
//  - subtitle look: size, colour, background/outline, height above the bottom
//  - frame-rate matching: switch the TV's display mode to one whose refresh rate fits the film
//    (23.976 fps -> 23.976/47.95 Hz) so motion doesn't judder, and switch back afterwards
//  - what's actually being decoded (codec, fps, HDR, audio format) for Stats for nerds
// Everything runs on the main thread (views and the player live there).
@OptIn(UnstableApi::class)
class PlayerExtrasModule : Module() {
  private var originalModeId: Int? = null

  override fun definition() = ModuleDefinition {
    Name("PlayerExtras")

    // Android TV search (SearchBus / TitleSearchProvider).
    Events("onTvSearch")
    OnCreate { SearchBus.listener = { sendEvent("onTvSearch", it) } }
    OnDestroy { SearchBus.listener = null }
    Function("takePendingTvSearch") {
      val p = SearchBus.pending
      SearchBus.pending = null
      p
    }
    AsyncFunction("setSearchIndex") { json: String ->
      val ctx = appContext.reactContext ?: return@AsyncFunction false
      ctx.getSharedPreferences(TitleSearchProvider.PREFS, 0).edit().putString(TitleSearchProvider.KEY, json).apply()
      true
    }

    AsyncFunction("setSubtitleStyle") { style: Map<String, Any?> ->
      val views = playerViews()
      for (pv in views) applyStyle(pv.subtitleView ?: continue, style)
      views.size
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getVideoInfo") {
      val player = player() ?: return@AsyncFunction null
      val v = player.videoFormat
      val a = player.audioFormat
      val transfer = v?.colorInfo?.colorTransfer
      mapOf(
        "videoMime" to v?.sampleMimeType,
        "videoCodecs" to v?.codecs,
        "width" to v?.width,
        "height" to v?.height,
        "fps" to v?.frameRate?.takeIf { it > 0 },
        "videoBitrate" to v?.bitrate?.takeIf { it > 0 },
        "hdr" to when (transfer) {
          C.COLOR_TRANSFER_ST2084 -> "HDR10 / PQ"
          C.COLOR_TRANSFER_HLG -> "HLG"
          else -> null
        },
        "audioMime" to a?.sampleMimeType,
        "audioCodecs" to a?.codecs,
        "channels" to a?.channelCount?.takeIf { it > 0 },
        "sampleRate" to a?.sampleRate?.takeIf { it > 0 },
        "displayHz" to display()?.mode?.refreshRate,
        "displayWidth" to display()?.mode?.physicalWidth,
        "displayHeight" to display()?.mode?.physicalHeight,
      )
    }.runOnQueue(Queues.MAIN)

    // Makes sure the audio playing is a track this device can play (decode or pass through),
    // preferring `lang`. ExoPlayer's own choice skips unplayable tracks, but a language preference
    // applied blindly can land on TrueHD/DTS and play silence. Returns what it found.
    AsyncFunction("ensurePlayableAudio") { lang: String? ->
      val player = player() ?: return@AsyncFunction null
      val all = player.currentTracks.groups
        .filter { it.type == C.TRACK_TYPE_AUDIO }
        .flatMap { g -> (0 until g.length).map { g to it } }
      val ok = { t: Pair<Tracks.Group, Int> -> t.first.isTrackSupported(t.second) }
      val langOf = { t: Pair<Tracks.Group, Int> -> t.first.getTrackFormat(t.second).language?.let { Util.normalizeLanguageCode(it) }?.substringBefore('-') }
      val want = lang?.let { Util.normalizeLanguageCode(it) }?.substringBefore('-')
      val playable = all.filter(ok)
      val selected = all.firstOrNull { it.first.isTrackSelected(it.second) }
      val selectedGood = selected != null && ok(selected) && (want == null || langOf(selected) == want || playable.none { langOf(it) == want })
      var pick: Pair<Tracks.Group, Int>? = null
      if (!selectedGood && playable.isNotEmpty()) {
        pick = playable.firstOrNull { want != null && langOf(it) == want } ?: (if (selected != null && ok(selected)) null else playable.first())
        if (pick != null) {
          player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setOverrideForType(TrackSelectionOverride(pick.first.mediaTrackGroup, pick.second))
            .build()
        }
      }
      val now = pick ?: selected
      mapOf(
        "tracks" to all.size,
        "supported" to playable.size,
        "changed" to (pick != null),
        "selectedMime" to now?.let { it.first.getTrackFormat(it.second).sampleMimeType },
      )
    }.runOnQueue(Queues.MAIN)

    // Picks the display mode at the current resolution whose refresh rate is a whole multiple of
    // the video's frame rate (lowest such), and asks the window for it. Returns what happened.
    AsyncFunction("matchFrameRate") {
      val fps = player()?.videoFormat?.frameRate ?: -1f
      val activity = appContext.currentActivity ?: return@AsyncFunction mapOf("switched" to false, "reason" to "no activity")
      val display = display() ?: return@AsyncFunction mapOf("switched" to false, "reason" to "no display")
      if (fps <= 0f) return@AsyncFunction mapOf("switched" to false, "reason" to "frame rate not known yet")
      val current = display.mode
      val fits = display.supportedModes
        .filter { it.physicalWidth == current.physicalWidth && it.physicalHeight == current.physicalHeight }
        .filter {
          val ratio = it.refreshRate / fps
          ratio >= 0.99f && abs(ratio - ratio.roundToInt()) < 0.01f
        }
        .minByOrNull { it.refreshRate }
        ?: return@AsyncFunction mapOf("switched" to false, "fps" to fps, "hz" to current.refreshRate, "reason" to "no matching mode")
      if (fits.modeId == current.modeId) return@AsyncFunction mapOf("switched" to false, "fps" to fps, "hz" to current.refreshRate, "reason" to "already matching")
      val window = activity.window
      val params = window.attributes
      if (originalModeId == null) originalModeId = params.preferredDisplayModeId
      params.preferredDisplayModeId = fits.modeId
      window.attributes = params
      mapOf("switched" to true, "fps" to fps, "hz" to fits.refreshRate)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("restoreDisplayMode") {
      val saved = originalModeId ?: return@AsyncFunction false
      val window = appContext.currentActivity?.window ?: return@AsyncFunction false
      val params = window.attributes
      params.preferredDisplayModeId = saved
      window.attributes = params
      originalModeId = null
      true
    }.runOnQueue(Queues.MAIN)
  }

  private fun display(): Display? {
    val activity = appContext.currentActivity ?: return null
    @Suppress("DEPRECATION")
    return if (Build.VERSION.SDK_INT >= 30) activity.display else activity.windowManager.defaultDisplay
  }

  private fun playerViews(): List<PlayerView> {
    val root = appContext.currentActivity?.window?.decorView ?: return emptyList()
    val out = mutableListOf<PlayerView>()
    fun walk(v: View) {
      if (v is PlayerView) out.add(v)
      if (v is ViewGroup) for (i in 0 until v.childCount) walk(v.getChildAt(i))
    }
    walk(root)
    return out
  }

  private fun player(): ExoPlayer? = playerViews().firstNotNullOfOrNull { it.player as? ExoPlayer }

  private fun color(value: Any?, fallback: Int): Int =
    (value as? String)?.let { runCatching { Color.parseColor(it) }.getOrNull() } ?: fallback

  private fun applyStyle(view: SubtitleView, style: Map<String, Any?>) {
    val edge = when (style["edge"] as? String) {
      "outline" -> CaptionStyleCompat.EDGE_TYPE_OUTLINE
      "shadow" -> CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW
      else -> CaptionStyleCompat.EDGE_TYPE_NONE
    }
    view.setApplyEmbeddedStyles(false)
    view.setApplyEmbeddedFontSizes(false)
    view.setStyle(
      CaptionStyleCompat(
        color(style["color"], Color.WHITE),
        color(style["background"], Color.TRANSPARENT),
        Color.TRANSPARENT,
        edge,
        Color.BLACK,
        null
      )
    )
    val scale = (style["scale"] as? Number)?.toFloat() ?: 1f
    view.setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * scale)
    val bottom = (style["bottom"] as? Number)?.toFloat() ?: SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION
    view.setBottomPaddingFraction(bottom)
  }
}
