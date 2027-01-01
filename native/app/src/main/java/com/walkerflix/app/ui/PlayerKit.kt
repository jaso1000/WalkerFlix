package com.walkerflix.app.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.media.MediaFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Display
import androidx.annotation.OptIn
import androidx.media3.common.C as MC
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.DataSource
import androidx.media3.decoder.DecoderInputBuffer
import androidx.media3.exoplayer.DecoderReuseEvaluation
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlaybackException
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.FormatHolder
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import androidx.media3.exoplayer.mediacodec.MediaCodecDecoderException
import androidx.media3.exoplayer.mediacodec.MediaCodecInfo
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.text.TextOutput
import androidx.media3.exoplayer.text.TextRenderer
import androidx.media3.exoplayer.video.MediaCodecVideoRenderer
import androidx.media3.exoplayer.video.VideoRendererEventListener
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView
import com.walkerflix.app.data.PlayerPrefs
import com.walkerflix.app.data.languageName
import com.walkerflix.app.data.sameLang
import kotlinx.serialization.Serializable
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs
import kotlin.math.roundToInt

@Serializable data class Seg(val start: Double, val end: Double? = null)
@Serializable data class Segments(val intro: Seg? = null, val recap: Seg? = null, val credits: Seg? = null, val source: String? = null)

/** What the server reads from the file's header. */
@Serializable data class ProbeVideo(val codec: String = "", val width: Int = 0, val height: Int = 0, val hdr: Boolean = false)
@Serializable data class ProbeAudio(val codec: String = "", val language: String? = null, val channels: Int? = null, val index: Int = -1)
@Serializable data class ProbeSub(val index: Int = -1, val language: String? = null, val forced: Boolean = false, val image: Boolean = false)
@Serializable data class Chapter(val start: Double, val end: Double, val title: String = "")
@Serializable data class Probe(val duration: Double? = null, val bitrate: Double? = null, val video: ProbeVideo? = null, val audio: List<ProbeAudio> = emptyList(), val chapters: List<Chapter> = emptyList(), val subs: List<ProbeSub> = emptyList())

fun Context.activity(): Activity? { var c: Context? = this; while (c is ContextWrapper) { if (c is Activity) return c; c = c.baseContext }; return null }

fun clock(seconds: Double): String {
    val s = if (seconds.isFinite()) seconds.toLong().coerceAtLeast(0) else 0
    return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}

private val VIDEO = mapOf("hevc" to "HEVC", "h264" to "H.264", "av1" to "AV1", "vp9" to "VP9", "mpeg2video" to "MPEG-2", "vc1" to "VC-1")
private val AUDIO = mapOf("truehd" to "TrueHD", "eac3" to "Dolby Digital+", "ac3" to "Dolby Digital", "dts" to "DTS", "aac" to "AAC", "flac" to "FLAC", "opus" to "Opus", "mp3" to "MP3")
private fun channels(n: Int) = when (n) { 1 -> "Mono"; 2 -> "Stereo"; 6 -> "5.1"; 8 -> "7.1"; else -> "${n}ch" }
fun videoCodec(c: String) = VIDEO[c] ?: c.uppercase()

/** The labels under the title: "4K HDR HEVC", "English TrueHD 7.1". */
fun formatLabels(p: Probe?): List<String> {
    val v = p?.video ?: return emptyList()
    val res = when { v.height >= 2000 || v.width >= 3600 -> "4K"; v.height >= 1000 || v.width >= 1800 -> "1080p"; v.height >= 700 || v.width >= 1200 -> "720p"; v.height > 0 -> "${v.height}p"; else -> "" }
    return listOfNotNull(
        listOf(res, if (v.hdr) "HDR" else "", videoCodec(v.codec)).filter { it.isNotEmpty() }.joinToString(" "),
        p.audio.firstOrNull()?.let { a -> listOf(languageName(a.language), AUDIO[a.codec] ?: a.codec.uppercase(), a.channels?.let { channels(it) } ?: "").filter { it.isNotEmpty() }.joinToString(" ") },
    )
}

private fun audioCodec(mime: String?) = when (mime) {
    "audio/true-hd" -> "TrueHD"
    "audio/vnd.dts" -> "DTS"
    "audio/vnd.dts.hd", "audio/vnd.dts.uhd;profile=p2" -> "DTS-HD"
    "audio/eac3" -> "Dolby Digital+"
    "audio/eac3-joc" -> "Dolby Digital+ Atmos"
    "audio/ac3" -> "Dolby Digital"
    "audio/mp4a-latm" -> "AAC"
    "audio/opus" -> "Opus"
    "audio/flac" -> "FLAC"
    "audio/raw" -> "PCM"
    else -> null
}

/**
 * For stats for nerds: what the file's sound is, and what becomes of it. [encoding] and [out] (channels) are what
 * the device's audio output was really opened with. Null before that.
 */
@OptIn(UnstableApi::class)
fun soundOut(file: Format?, encoding: Int?, out: Int): String? {
    if (file == null || encoding == null) return null
    val what = listOfNotNull(audioCodec(file.sampleMimeType) ?: file.sampleMimeType?.removePrefix("audio/"), file.channelCount.takeIf { it > 0 }?.let { channels(it) }).joinToString(" ")
    val made = Util.isEncodingLinearPcm(encoding)
    return what + when {
        // DTS-HD holds plain DTS as well, which is all some TVs take.
        !made && encoding == MC.ENCODING_DTS && file.sampleMimeType != MimeTypes.AUDIO_DTS -> ", sent to your TV or soundbar as plain DTS"
        !made -> ", sent straight to your TV or soundbar"
        file.sampleMimeType == MimeTypes.AUDIO_RAW -> ", played as it is"
        else -> ", converted on this device" + if (out > 0 && file.channelCount > 0 && out != file.channelCount) " to ${channels(out)}" else ""
    }
}

/** Whether the sound goes out undecoded, for the TV, soundbar or receiver to do. Null before it's playing. */
@OptIn(UnstableApi::class)
fun passthrough(file: Format?, encoding: Int?): String? = when {
    file == null || encoding == null -> null
    Util.isEncodingLinearPcm(encoding) -> "No, this device decodes the sound"
    encoding == MC.ENCODING_DTS && file.sampleMimeType != MimeTypes.AUDIO_DTS -> "Yes, as plain DTS"
    else -> "Yes" + (audioCodec(file.sampleMimeType)?.let { ", $it" } ?: "")
}

class Track(val group: Tracks.Group, val index: Int) {
    val format: Format get() = group.getTrackFormat(index)
    val selected get() = group.isTrackSelected(index)
    val playable get() = group.isTrackSupported(index)
    val forced get() = format.selectionFlags and MC.SELECTION_FLAG_FORCED != 0
    fun label(type: Int): String {
        val f = format
        val codec = if (type == MC.TRACK_TYPE_AUDIO) audioCodec(f.sampleMimeType) else null
        return listOfNotNull(
            languageName(f.language).ifEmpty { "Unknown" },
            f.label?.takeIf { it.isNotBlank() && !it.equals(languageName(f.language), true) },
            codec,
            if (type == MC.TRACK_TYPE_AUDIO && f.channelCount > 0) channels(f.channelCount) else null,
            if (forced && f.label?.contains("forced", true) != true) "Forced" else null,
        ).joinToString(" · ")
    }
}

/** Any kind of DTS (DTS, DTS-HD, DTS:X). */
val Format.isDts get() = sampleMimeType?.startsWith("audio/vnd.dts") == true

/**
 * The device's sound decoders that broke while playing (a Pixel's Dolby Digital+ one does on some files). They
 * aren't used again until the app restarts, so FFmpeg plays that sound instead, in the next episode too.
 */
@OptIn(UnstableApi::class)
object BrokenSound {
    private val names = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()

    /** Notes the decoder behind this error. False when it wasn't one, or it's been noted before. */
    fun note(e: PlaybackException): Boolean {
        if ((e as? ExoPlaybackException)?.type != ExoPlaybackException.TYPE_RENDERER || !MimeTypes.isAudio(e.rendererFormat?.sampleMimeType)) return false
        return names.add((e.cause as? MediaCodecDecoderException)?.codecInfo?.name ?: return false)
    }

    fun without(decoders: List<MediaCodecInfo>) = if (names.isEmpty()) decoders else decoders.filter { it.name !in names }
    fun forget() = names.clear()
}

/**
 * The device's own decoders and HDMI passthrough first, then FFmpeg for audio neither can take. With
 * `noDts`, DTS always goes to FFmpeg: the TV would pass it on to a soundbar that can't play it.
 */
@OptIn(UnstableApi::class)
fun renderers(ctx: android.content.Context, noDts: Boolean, dolby: DolbyVision.Use = DolbyVision.Use()): DefaultRenderersFactory = object : DefaultRenderersFactory(ctx) {
    override fun buildAudioSink(context: android.content.Context, enableFloatOutput: Boolean, enableAudioTrackPlaybackParams: Boolean): AudioSink? =
        super.buildAudioSink(context, enableFloatOutput, enableAudioTrackPlaybackParams)?.let { if (noDts) NoDtsSink(it) else it }

    override fun buildVideoRenderers(context: Context, extensionRendererMode: Int, mediaCodecSelector: MediaCodecSelector, enableDecoderFallback: Boolean, eventHandler: Handler, eventListener: VideoRendererEventListener, allowedVideoJoiningTimeMs: Long, out: ArrayList<Renderer>) {
        super.buildVideoRenderers(context, extensionRendererMode, mediaCodecSelector, enableDecoderFallback, eventHandler, eventListener, allowedVideoJoiningTimeMs, out)
        val i = out.indexOfFirst { it is MediaCodecVideoRenderer }
        if (i >= 0) out[i] = VideoRenderer(
            MediaCodecVideoRenderer.Builder(context).setCodecAdapterFactory(codecAdapterFactory).setMediaCodecSelector(mediaCodecSelector)
                .setAllowedJoiningTimeMs(allowedVideoJoiningTimeMs).setEnableDecoderFallback(enableDecoderFallback)
                .setEventHandler(eventHandler).setEventListener(eventListener).setMaxDroppedFramesToNotify(MAX_DROPPED_VIDEO_FRAME_COUNT_TO_NOTIFY),
            dolby,
        )
    }

    // The other half of `sources`: the subtitles arrive as they are in the file.
    @Suppress("DEPRECATION")
    override fun buildTextRenderers(context: Context, output: TextOutput, outputLooper: Looper, extensionRendererMode: Int, out: ArrayList<Renderer>) {
        super.buildTextRenderers(context, output, outputLooper, extensionRendererMode, out)
        out.forEach { (it as? TextRenderer)?.experimentalSetLegacyDecodingEnabled(true) }
    }
}.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON).setEnableDecoderFallback(true).setMediaCodecSelector { mime, secure, tunneling ->
    if (noDts && mime.startsWith("audio/vnd.dts")) emptyList() else BrokenSound.without(MediaCodecSelector.DEFAULT.getDecoderInfos(mime, secure, tunneling))
}

/**
 * Only the subtitles that are on get decoded, as they come up. Media3 otherwise decodes every track in
 * the file while loading it, and a disc's are pictures: a film with 14 of them, one a sing-along with
 * several pictures a second, stalled a projector for half a minute in every song.
 */
@OptIn(UnstableApi::class)
@Suppress("DEPRECATION")
fun sources(data: DataSource.Factory): DefaultMediaSourceFactory = DefaultMediaSourceFactory(data).experimentalParseSubtitlesDuringExtraction(false)

/**
 * Dolby Vision straight from a disc (profile 7) is HDR10 with an extra layer. On a device with no decoder for
 * it Media3 takes the first Dolby Vision one listed, which can be for another kind of video altogether (H.264)
 * and never shows a picture. Where the streaming kind (profile 8) plays, it's played as that: the renderer below
 * rewrites each frame (DolbyVision.kt). Otherwise, or when that didn't work (`hdr10`), as the HEVC it is, in HDR10.
 */
@OptIn(UnstableApi::class)
fun playableVideo(f: Format, hdr10: Boolean = false, decoders: (String) -> List<MediaCodecInfo>): Format {
    if (f.sampleMimeType != MimeTypes.VIDEO_DOLBY_VISION || f.codecs?.let { it.startsWith("dvhe.07") || it.startsWith("dvh1.07") } != true) return f
    val dolby = decoders(MimeTypes.VIDEO_DOLBY_VISION)
    if (dolby.any { it.isFormatFunctionallySupported(f) }) return f
    val streaming = f.buildUpon().setCodecs(f.codecs!!.replaceFirst(".07", ".08")).build()
    if (!hdr10 && dolby.any { it.isFormatFunctionallySupported(streaming) }) return streaming
    if (decoders(MimeTypes.VIDEO_H265).isEmpty()) return f
    return f.buildUpon().setSampleMimeType(MimeTypes.VIDEO_H265).setCodecs(null).build()
}

@OptIn(UnstableApi::class)
class VideoRenderer(b: Builder, private val dolby: DolbyVision.Use) : MediaCodecVideoRenderer(b) {
    private val scratch = DolbyVision.Scratch()
    private var disc: Format? = null // what's coming in, when it's to be rewritten
    private var unread = 0
    private fun playable(f: Format, s: MediaCodecSelector = MediaCodecSelector.DEFAULT) = playableVideo(f, dolby.off) { s.getDecoderInfos(it, false, false) }

    override fun onInputFormatChanged(formatHolder: FormatHolder): DecoderReuseEvaluation? {
        disc = formatHolder.format?.takeIf { it.sampleMimeType == MimeTypes.VIDEO_DOLBY_VISION && playable(it).let { p -> p.codecs != it.codecs && p.sampleMimeType == it.sampleMimeType } }
        unread = 0
        return super.onInputFormatChanged(formatHolder)
    }

    override fun onQueueInputBuffer(buffer: DecoderInputBuffer) {
        // An HEVC decoder (this screen has no Dolby Vision, say) passes over all of it by itself.
        val rewrite = disc != null && codecInfo?.codecMimeType == MimeTypes.VIDEO_DOLBY_VISION && !buffer.isEncrypted
        dolby.on = rewrite
        dolby.decoder = codecInfo?.codecMimeType
        if (rewrite) buffer.data?.let {
            if (DolbyVision.convert(it, scratch)) unread = 0
            // One may be damaged; one after another is something this can't do. Recovery starts again in HDR10.
            else if (++unread >= 5) throw createRendererException(DolbyVision.Unreadable("${disc?.codecs}"), disc, PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED)
        }
        super.onQueueInputBuffer(buffer)
    }

    override fun supportsFormat(mediaCodecSelector: MediaCodecSelector, format: Format) = super.supportsFormat(mediaCodecSelector, playable(format, mediaCodecSelector))
    override fun getDecoderInfos(mediaCodecSelector: MediaCodecSelector, format: Format, requiresSecureDecoder: Boolean): List<MediaCodecInfo> =
        super.getDecoderInfos(mediaCodecSelector, playable(format, mediaCodecSelector), requiresSecureDecoder)
    override fun getMediaFormat(format: Format, codecMimeType: String, codecMaxValues: CodecMaxValues, codecOperatingRate: Float, deviceNeedsNoPostProcessWorkaround: Boolean, tunnelingAudioSessionId: Int): MediaFormat =
        super.getMediaFormat(playable(format), codecMimeType, codecMaxValues, codecOperatingRate, deviceNeedsNoPostProcessWorkaround, tunnelingAudioSessionId)
}

@OptIn(UnstableApi::class)
class NoDtsSink(sink: AudioSink) : ForwardingAudioSink(sink) {
    override fun supportsFormat(format: Format) = !format.isDts && super.supportsFormat(format)
    override fun getFormatSupport(format: Format) = if (format.isDts) AudioSink.SINK_FORMAT_UNSUPPORTED else super.getFormatSupport(format)
}

/** The file's surround track to play instead of its DTS one, if it has one in the same language (not a stereo one: that's often a commentary). */
fun insteadOfDts(audio: List<Track>): Track? {
    val now = audio.find { it.selected }?.takeIf { it.format.isDts } ?: return null
    return audio.filter { it.playable && !it.format.isDts && it.format.channelCount >= 6 && sameLang(it.format.language, now.format.language) }.maxByOrNull { it.format.channelCount }
}

fun tracks(player: Player, type: Int): List<Track> = player.currentTracks.groups.filter { it.type == type }.flatMap { g -> (0 until g.length).map { Track(g, it) } }

/** The subtitle look from settings, over whatever the file asks for. */
@OptIn(UnstableApi::class)
fun styleSubtitles(view: PlayerView, p: PlayerPrefs, controls: Boolean) {
    val s = view.subtitleView ?: return
    s.setApplyEmbeddedStyles(false)
    s.setApplyEmbeddedFontSizes(false)
    s.setStyle(
        CaptionStyleCompat(
            if (p.subColor == "yellow") 0xFFFFE14D.toInt() else 0xFFFFFFFF.toInt(),
            if (p.subLook == "box") 0xB3000000.toInt() else 0, 0,
            when (p.subLook) { "outline" -> CaptionStyleCompat.EDGE_TYPE_OUTLINE; "shadow" -> CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW; else -> CaptionStyleCompat.EDGE_TYPE_NONE },
            0xFF000000.toInt(), null,
        )
    )
    s.setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * p.scale)
    s.setBottomPaddingFraction(if (controls) 0.26f else if (p.subPos == "raised") 0.2f else 0.08f)
}

/** Works out the frame rate from the frames themselves: many MKVs don't say. */
@OptIn(UnstableApi::class)
class FrameRate(player: ExoPlayer) {
    private val measured = AtomicReference(0f)
    private var first = 0L
    private var last = 0L
    private var count = 0

    init {
        player.setVideoFrameMetadataListener { pts, _, _, _ ->
            if (measured.get() > 0f) return@setVideoFrameMetadataListener
            // A gap is a seek or a dropped frame: start again.
            if (count == 0 || pts <= last || pts - last > 70_000) { first = pts; count = 0 }
            last = pts
            if (count++ == FRAMES) {
                val fps = FRAMES * 1_000_000f / (pts - first)
                measured.set(listOf(23.976f, 24f, 25f, 29.97f, 30f, 50f, 59.94f, 60f).minBy { abs(it - fps) }.takeIf { abs(it - fps) < 0.15f } ?: fps)
            }
        }
    }

    fun of(player: ExoPlayer): Float = player.videoFormat?.frameRate?.takeIf { it > 0 } ?: measured.get()

    private companion object { const val FRAMES = 120 }
}

/** Switches the TV to a refresh rate that fits the film, and back again on leaving. */
object DisplayMatch {
    private var original: Int? = null

    @Suppress("DEPRECATION")
    fun display(a: Activity): Display? = runCatching { if (Build.VERSION.SDK_INT >= 30) a.display else a.windowManager.defaultDisplay }.getOrNull()

    /** Whether each frame gets the same time on screen at this refresh rate. */
    fun fits(hz: Float, fps: Float): Boolean { val r = hz / fps; return r >= 0.99f && abs(r - r.roundToInt()) < 0.01f }

    /** Returns a note for the screen when it switched. */
    fun match(a: Activity, fps: Float): String? {
        val d = display(a) ?: return null
        val now = d.mode
        // Good as it is (30 fps on a 60 Hz TV): every switch blacks the TV out for a few seconds, twice.
        if (fits(now.refreshRate, fps)) return null
        val fit = d.supportedModes.filter { it.physicalWidth == now.physicalWidth && it.physicalHeight == now.physicalHeight }
            .filter { fits(it.refreshRate, fps) }
            // 23.976 fits both 23.976 and 24 Hz: the closest whole multiple wins, then the lowest.
            .minWithOrNull(compareBy({ it.refreshRate.roundToInt() }, { val r = it.refreshRate / fps; abs(r - r.roundToInt()) })) ?: return null
        if (fit.modeId == now.modeId) return null
        a.window.attributes = a.window.attributes.also { if (original == null) original = it.preferredDisplayModeId; it.preferredDisplayModeId = fit.modeId }
        return "Display set to %.2f Hz for %.3f fps".format(fit.refreshRate, fps)
    }

    fun restore(a: Activity) {
        val o = original ?: return
        a.window.attributes = a.window.attributes.also { it.preferredDisplayModeId = o }
        original = null
    }
}

/** Carries over from one episode to the next. */
object Binge {
    /** Episodes started by themselves in a row, with nobody touching anything. */
    var autoPlays = 0
    /** Set while one episode hands over to the next, so the display mode stays put. */
    var handingOver = false
}
