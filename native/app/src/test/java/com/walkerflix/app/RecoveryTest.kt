package com.walkerflix.app

import android.net.Uri
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.decoder.DecoderInputBuffer
import androidx.media3.exoplayer.BaseRenderer
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.RendererCapabilities
import androidx.media3.exoplayer.RenderersFactory
import androidx.media3.exoplayer.mediacodec.MediaCodecDecoderException
import androidx.media3.exoplayer.mediacodec.MediaCodecInfo
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.test.core.app.ApplicationProvider
import com.walkerflix.app.ui.BrokenSound
import com.walkerflix.app.ui.Recovery
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File
import java.time.Duration

/** hole.mkv: a 40 s test picture with a run of zeros at about 20 s, like a missing Usenet piece. */
@OptIn(UnstableApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class RecoveryTest {
    /** Takes samples as they come due, like a decoder would. */
    private open class Sink(type: Int, private val jams: Boolean = false, private val dead: Boolean = false) : BaseRenderer(type) {
        private var jammed = false
        /** Goes quiet after a skip, until it's let go of. */
        private val buffer = DecoderInputBuffer(DecoderInputBuffer.BUFFER_REPLACEMENT_MODE_NORMAL)
        private var held = false
        override fun getName() = "Sink"
        override fun supportsFormat(format: Format) = RendererCapabilities.create(if (androidx.media3.common.MimeTypes.getTrackType(format.sampleMimeType) == trackType) C.FORMAT_HANDLED else C.FORMAT_UNSUPPORTED_TYPE)
        override fun onPositionReset(positionUs: Long, joining: Boolean, sampleStreamIsResetToKeyFrame: Boolean) { held = false; if (jams && ++resets == 2) jammed = true }
        private var resets = 0 // starting is the first, the skip the second
        override fun onDisabled() { held = false; jammed = false }
        override fun render(positionUs: Long, elapsedRealtimeUs: Long) {
            if (jammed || dead) return
            while (true) {
                if (!held) {
                    buffer.clear()
                    when (readSource(formatHolder, buffer, 0)) { C.RESULT_FORMAT_READ -> continue; C.RESULT_BUFFER_READ -> if (buffer.isEndOfStream) return else held = true; else -> return }
                }
                if (buffer.timeUs > positionUs) return
                held = false
            }
        }
        override fun isReady() = !jammed && !dead && (held || isSourceReady)
        override fun isEnded() = !held && hasReadStreamToEnd()
    }

    private fun play(recover: Boolean): Triple<Int, PlaybackException?, Pair<Long, Int>> {
        val f = File.createTempFile("hole", ".mkv").apply { writeBytes(RecoveryTest::class.java.getResource("/hole.mkv")!!.readBytes()); deleteOnExit() }
        val player = ExoPlayer.Builder(ApplicationProvider.getApplicationContext(), RenderersFactory { _, _, _, _, _ -> arrayOf<Renderer>(Sink(C.TRACK_TYPE_VIDEO), Sink(C.TRACK_TYPE_AUDIO)) }).build()
        var failed: PlaybackException? = null
        var retries = 0
        if (recover) player.addListener(Recovery(player, { retries++ }, { fail("stuck") }) { failed = it })
        else player.addListener(object : Player.Listener { override fun onPlayerError(e: PlaybackException) { failed = e } })
        player.setMediaItem(MediaItem.fromUri(Uri.fromFile(f)))
        player.prepare(); player.play()
        val end = System.currentTimeMillis() + 25_000
        while (failed == null && player.playbackState != Player.STATE_ENDED && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(20)); Thread.sleep(2) }
        val r = Triple(player.playbackState, failed, player.currentPosition to retries)
        println("recover=$recover state=${r.first} error=${failed?.errorCodeName} ${failed?.cause} at=${r.third.first} retries=$retries")
        player.release()
        return r
    }

    private var gaveUp = false

    /** A decoder that never gets going: a couple of goes, then on to another release. */
    @Test fun givesUpOnWhatNeverStarts() {
        val f = File.createTempFile("dead", ".mkv").apply { writeBytes(RecoveryTest::class.java.getResource("/hole.mkv")!!.readBytes()); deleteOnExit() }
        val player = jamPlayer(dead = true)
        val recovery = Recovery(player, {}, { gaveUp = true }) { fail("$it") }.also { player.addListener(it) }
        player.setMediaSource(source(f)); player.prepare(); player.play(); var ms = 0
        while (!gaveUp && ms < 60_000) { shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(100)); Thread.sleep(3); ms += 100 }
        assertTrue("after $ms", gaveUp && ms in 25_000..45_000); assertTrue(recovery.neverStarted)
        recovery.release(); player.release()
    }

    private fun source(f: File) = ProgressiveMediaSource.Factory(DefaultDataSource.Factory(ApplicationProvider.getApplicationContext())).setContinueLoadingCheckIntervalBytes(8 * 1024).createMediaSource(MediaItem.fromUri(Uri.fromFile(f)))
    // Full at 10 s, so it never gets as far as the hole.
    private fun jamPlayer(dead: Boolean = false) = ExoPlayer.Builder(ApplicationProvider.getApplicationContext(), RenderersFactory { _, _, _, _, _ -> arrayOf<Renderer>(Sink(C.TRACK_TYPE_VIDEO, jams = !dead, dead = dead), Sink(C.TRACK_TYPE_AUDIO)) })
        .setLoadControl(DefaultLoadControl.Builder().setBufferDurationsMs(10_000, 10_000, 1_000, 1_000).build()).build()

    /** Skips from about 2 s to 8 s, as Skip intro does, and says how far it got and how it was doing. */
    private fun skipIntoJam(recover: Boolean): Pair<Long, Int> {
        val f = File.createTempFile("jam", ".mkv").apply { writeBytes(RecoveryTest::class.java.getResource("/hole.mkv")!!.readBytes()); deleteOnExit() }
        val player = jamPlayer()
        val recovery = if (recover) Recovery(player, {}, { gaveUp = true }) { fail("$it") }.also { player.addListener(it) } else null
        fun run(ms: Int) = repeat(ms / 20) { shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(20)); Thread.sleep(1) }
        player.setMediaSource(source(f)); player.prepare(); player.play(); repeat(40) { if (player.currentPosition < 1_000) run(500) }
        assertTrue("didn't start: ${player.currentPosition}", player.currentPosition in 1_000..7_000)
        player.seekTo(8_000); run(3_000)
        assertEquals(Player.STATE_BUFFERING, player.playbackState); assertTrue("loaded ${player.totalBufferedDuration}", player.totalBufferedDuration > 6_000)
        run(6_000)
        return (player.currentPosition to player.playbackState).also { recovery?.release(); player.release() }
    }

    @Test fun stuckAfterSkipStaysStuck() { val (at, state) = skipIntoJam(false); assertEquals(8_000L, at); assertEquals(Player.STATE_BUFFERING, state) }

    @Test fun stuckAfterSkipGetsGoing() { val (at, state) = skipIntoJam(true); assertEquals(Player.STATE_READY, state); assertTrue("at $at", at in 9_000..14_000) }

    @Test fun damageStopsPlainPlayer() {
        val (_, e, at) = play(false)
        assertNotNull(e)
        assertTrue("stopped at ${at.first}", at.first in 10_000..30_000)
        // That's the file's fault, so it gets marked; a lost connection isn't.
        assertTrue(Recovery.damaged(e!!))
        assertFalse(Recovery.damaged(PlaybackException("gone", null, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)))
    }

    @Test fun damageIsSteppedOver() {
        val (state, e, at) = play(true)
        assertNull(e)
        assertEquals(Player.STATE_ENDED, state)
        assertTrue("retries ${at.second}", at.second in 1..3)
        assertTrue("ended at ${at.first}", at.first > 38_000)
    }

    /** The device's sound decoder, which breaks two seconds in, for as long as the app still uses it. */
    private class BreakingSound(private val decoder: MediaCodecInfo) : Sink(C.TRACK_TYPE_AUDIO) {
        override fun render(positionUs: Long, elapsedRealtimeUs: Long) {
            if (positionUs - START > 2_000_000 && BrokenSound.without(listOf(decoder)).isNotEmpty())
                throw createRendererException(MediaCodecDecoderException(IllegalStateException("Error 0x80000000"), decoder), Format.Builder().setSampleMimeType(MimeTypes.AUDIO_E_AC3).build(), PlaybackException.ERROR_CODE_DECODING_FAILED)
            super.render(positionUs, elapsedRealtimeUs)
        }
        private companion object { const val START = 1_000_000_000_000L } // where ExoPlayer's own clock begins
    }

    /** It carries on where it was, without the decoder that broke. */
    @Test fun brokenSoundDecoderIsDropped() {
        BrokenSound.forget()
        val decoder = MediaCodecInfo.newInstance("c2.dolby.eac3.decoder.eac3", MimeTypes.AUDIO_E_AC3, MimeTypes.AUDIO_E_AC3, null, true, false, true, false, false)
        val f = File.createTempFile("sound", ".mkv").apply { writeBytes(RecoveryTest::class.java.getResource("/hole.mkv")!!.readBytes()); deleteOnExit() }
        val player = ExoPlayer.Builder(ApplicationProvider.getApplicationContext(), RenderersFactory { _, _, _, _, _ -> arrayOf<Renderer>(Sink(C.TRACK_TYPE_VIDEO), BreakingSound(decoder)) })
            .setLoadControl(DefaultLoadControl.Builder().setBufferDurationsMs(10_000, 10_000, 1_000, 1_000).build()).build()
        var retries = 0
        val recovery = Recovery(player, { retries++ }, { fail("stuck") }) { fail("$it") }.also { player.addListener(it) }
        player.setMediaSource(source(f)); player.prepare(); player.play()
        var from = 0L; var ms = 0
        while (player.currentPosition < 5_000 && ms < 30_000) { val was = player.currentPosition; shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(20)); Thread.sleep(1); ms += 20; if (retries == 1 && from == 0L) from = was }
        val at = player.currentPosition
        recovery.release(); player.release()
        assertEquals(1, retries); assertTrue("carried on from $from", from in 1_500..3_000); assertTrue("got to $at", at >= 5_000)
        assertTrue(BrokenSound.without(listOf(decoder)).isEmpty())
        // Only sound, and only once.
        assertFalse(BrokenSound.note(PlaybackException("x", null, PlaybackException.ERROR_CODE_DECODING_FAILED)))
        BrokenSound.forget()
    }

    @Test fun givesUpWhenItKeepsFailing() {
        val net = PlaybackException("x", null, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)
        assertEquals(listOf(9L, 9L, 9L, 9L, null), (0..4).map { Recovery.step(net, it, 9) })
        val gone = PlaybackException("x", null, PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS)
        assertEquals(listOf(0L, 3_000L, 8_000L, 20_000L, 45_000L, null), (0..5).map { Recovery.step(gone, it, 0) })
        assertNull(Recovery.step(PlaybackException("x", null, PlaybackException.ERROR_CODE_DECODER_INIT_FAILED), 0, 0))
    }
}
