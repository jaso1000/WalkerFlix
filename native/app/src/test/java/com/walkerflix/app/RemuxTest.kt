package com.walkerflix.app

import android.content.Context
import android.media.MediaCodecInfo.CodecCapabilities
import android.media.MediaCodecInfo.CodecProfileLevel
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.text.CueGroup
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.RenderersFactory
import androidx.media3.exoplayer.mediacodec.MediaCodecInfo
import androidx.media3.exoplayer.text.TextRenderer
import androidx.test.core.app.ApplicationProvider
import com.walkerflix.app.ui.DolbyVision
import com.walkerflix.app.ui.VideoRenderer
import com.walkerflix.app.ui.playableVideo
import com.walkerflix.app.ui.renderers
import com.walkerflix.app.ui.sources
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class RemuxTest {
    private val ctx: Context = ApplicationProvider.getApplicationContext()
    private fun codec(name: String, mime: String, vararg profiles: Int): MediaCodecInfo {
        val caps = CodecCapabilities().apply { profileLevels = profiles.map { p -> CodecProfileLevel().apply { profile = p; level = 1 shl 20 } }.toTypedArray() }
        return MediaCodecInfo.newInstance(name, mime, mime, caps, true, false, true, false, false)
    }
    private val h264 = codec("dvav.se", MimeTypes.VIDEO_DOLBY_VISION, CodecProfileLevel.DolbyVisionProfileDvavSe)
    private val st = codec("dvhe.st", MimeTypes.VIDEO_DOLBY_VISION, CodecProfileLevel.DolbyVisionProfileDvheSt)
    private val dtb = codec("dvhe.dtb", MimeTypes.VIDEO_DOLBY_VISION, CodecProfileLevel.DolbyVisionProfileDvheDtb)
    private val hevc = codec("hevc", MimeTypes.VIDEO_H265, CodecProfileLevel.HEVCProfileMain10)
    private fun dv(codecs: String) = Format.Builder().setSampleMimeType(MimeTypes.VIDEO_DOLBY_VISION).setCodecs(codecs).setWidth(3840).setHeight(2160).build()
    private fun on(f: Format, vararg have: MediaCodecInfo) = playableVideo(f) { m -> have.filter { it.mimeType == m } }

    @Test fun discDolbyVisionPlaysAsHdr10WhereItMust() {
        val f = dv("dvhe.07.06")
        assertEquals(MimeTypes.VIDEO_H265, on(f, h264, hevc).sampleMimeType)
        assertTrue("the H.265 decoder won't take it", hevc.isFormatFunctionallySupported(on(f, h264, hevc)))
        assertSame(f, on(f, h264, st, dtb, hevc))
        assertSame(f, on(f, h264))
    }

    /** The projector's own list: profiles 5, 8 and H.264's, but not 7. */
    @Test fun discDolbyVisionPlaysAsTheStreamingKind() {
        for ((from, to) in listOf("dvhe.07.06" to "dvhe.08.06", "dvh1.07.09" to "dvh1.08.09")) {
            val got = on(dv(from), h264, st, hevc)
            assertEquals(to, got.codecs); assertEquals(MimeTypes.VIDEO_DOLBY_VISION, got.sampleMimeType); assertTrue(st.isFormatFunctionallySupported(got)); assertFalse(h264.isFormatFunctionallySupported(got))
        }
        assertEquals("it didn't work out", MimeTypes.VIDEO_H265, playableVideo(dv("dvhe.07.06"), true) { m -> listOf(h264, st, hevc).filter { it.mimeType == m } }.sampleMimeType)
    }

    @Test fun otherVideoIsLeftAlone() {
        for (f in listOf(dv("dvhe.08.06"), dv("dvhe.05.06"), dv("dvav.09.05"), Format.Builder().setSampleMimeType(MimeTypes.VIDEO_H265).setCodecs("hvc1.2.4.L153.B0").build())) assertSame(f, on(f, h264, st, hevc))
    }

    /** What stats for nerds says about it. */
    @Test fun dolbyVisionLine() {
        fun line(codecs: String, decoder: String?, on: Boolean = false, off: Boolean = false) = DolbyVision.Use().apply { this.decoder = decoder; this.on = on; this.off = off }.line(dv(codecs))
        val dolby = MimeTypes.VIDEO_DOLBY_VISION
        assertEquals("Converting from disc format (profile 7 to 8)", line("dvhe.07.06", dolby, on = true))
        assertEquals("Playing as it is (profile 7)", line("dvhe.07.06", dolby))
        assertEquals("Playing as it is (profile 8)", line("dvh1.08.09", dolby))
        assertEquals("Not supported here, playing as HDR10", line("dvhe.07.06", MimeTypes.VIDEO_H265))
        assertEquals("Converting didn’t work here, playing as HDR10", line("dvhe.07.06", MimeTypes.VIDEO_H265, off = true))
        assertNull("not started", line("dvhe.07.06", null))
        assertNull("not Dolby Vision", DolbyVision.Use().apply { decoder = MimeTypes.VIDEO_H265 }.line(Format.Builder().setSampleMimeType(MimeTypes.VIDEO_H265).build()))
        assertNull(DolbyVision.Use().line(null))
    }

    private fun built(noDts: Boolean) = renderers(ctx, noDts).createRenderers(
        Handler(Looper.getMainLooper()), object : androidx.media3.exoplayer.video.VideoRendererEventListener {}, object : androidx.media3.exoplayer.audio.AudioRendererEventListener {},
        { _: CueGroup -> }, {},
    )

    @Test fun oursIsTheOnlyDeviceVideoRenderer() {
        for (no in listOf(false, true)) assertEquals(1, built(no).count { it is VideoRenderer }.also { n -> assertEquals(n, built(no).count { it is androidx.media3.exoplayer.video.MediaCodecVideoRenderer }) })
    }

    private val gone = mutableListOf<Long>()

    /** Plays only the subtitles of a file, in [lang], and gives back what came up on screen. */
    private fun subtitles(f: File, lang: String, seconds: Int): List<Pair<Long, androidx.media3.common.text.Cue>> {
        gone.clear()
        val seen = mutableListOf<Pair<Long, androidx.media3.common.text.Cue>>()
        val ours = renderers(ctx, false)
        val player = ExoPlayer.Builder(ctx, RenderersFactory { h, v, a, t, m -> ours.createRenderers(h, v, a, t, m).filter { it is TextRenderer }.toTypedArray<Renderer>() })
            .setMediaSourceFactory(sources(DefaultDataSource.Factory(ctx))).build()
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setPreferredTextLanguage(lang).build()
        player.addListener(object : Player.Listener { override fun onCues(g: CueGroup) { if (g.cues.isEmpty()) gone += player.currentPosition; g.cues.forEach { seen += player.currentPosition to it } } })
        player.setMediaItem(MediaItem.fromUri(Uri.fromFile(f))); player.prepare(); player.play()
        val end = System.currentTimeMillis() + 30_000
        while (player.playerError == null && player.playbackState != Player.STATE_ENDED && player.currentPosition < seconds * 1000L && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(20)); Thread.sleep(1) }
        println("subtitles $lang: ${seen.size} at=${player.currentPosition} state=${player.playbackState} error=${player.playerError?.cause}")
        assertNull(player.playerError)
        player.release()
        return seen
    }

    @Test fun theChosenSubtitlesStillShow() {
        val f = File.createTempFile("subs", ".mkv").apply { writeBytes(RemuxTest::class.java.getResource("/subs.mkv")!!.readBytes()); deleteOnExit() }
        assertEquals(listOf("Hello", "Goodbye"), subtitles(f, "en", 8).map { it.second.text.toString() })
        assertTrue("didn't go away: $gone", gone.any { it in 2_400..2_700 })
        assertEquals(listOf("Bonjour", "Au revoir"), subtitles(f, "fr", 8).map { it.second.text.toString() })
    }

    /** With a disc's own subtitles to hand (never kept here): PGS=<file> PGS_SECONDS=<how far to play>. */
    @Test fun aDiscsPicturesShow() {
        val f = System.getenv("PGS")?.let(::File)?.takeIf { it.exists() } ?: return
        val seen = subtitles(f, "en", System.getenv("PGS_SECONDS")?.toInt() ?: 120)
        seen.take(12).forEach { (at, c) -> println("picture at $at ${c.bitmap?.width}x${c.bitmap?.height}") }
        println("gone at ${gone.take(12)}")
        assertTrue("no pictures", seen.any { it.second.bitmap != null })
    }
}
