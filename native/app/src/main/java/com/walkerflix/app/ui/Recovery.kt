package com.walkerflix.app.ui

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlaybackException
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.upstream.Loader
import kotlin.math.abs

/**
 * Carries on when a film breaks part-way. Usenet copies can have a missing piece, which arrives as a
 * run of zeros: ExoPlayer's file reader throws there and stops for good, and trying again at the same
 * spot only hits it again. So step over it, further each time. A dropped connection is asked for again
 * where it was. Only something that keeps failing reaches the error page - back where it broke.
 *
 * Sound the device's own decoder breaks on starts again on the spot with FFmpeg's (BrokenSound).
 *
 * It also gets going again when it's stuck: a decoder can go quiet after a skip (Skip intro, +30 s), and
 * ExoPlayer then sits at "buffering" with plenty loaded for ten minutes before it calls that an error.
 */
@OptIn(UnstableApi::class)
class Recovery(private val player: ExoPlayer, private val onRetry: () -> Unit, private val onStuck: () -> Unit, private val dolby: DolbyVision.Use = DolbyVision.Use(), private val onFail: (PlaybackException) -> Unit) : Player.Listener {
    private val main = Handler(Looper.getMainLooper())
    private var started = false
    private var tries = 0
    private var brokeAt = 0L
    private var waitingFrom = 0L
    private var freed = 0
    private val look = object : Runnable { override fun run() { unstick(); main.postDelayed(this, 500) } }

    init { main.postDelayed(look, 500) }

    /** Waiting with seconds of film already loaded isn't the network: let go of the decoders and start again on the spot. */
    private fun unstick() {
        val now = SystemClock.elapsedRealtime()
        val waiting = player.playWhenReady && player.playbackState == Player.STATE_BUFFERING && (player.totalBufferedDuration >= LOADED_MS || !player.isLoading && player.totalBufferedDuration >= 1_000)
        if (!waiting) { waitingFrom = 0; if (player.isPlaying && player.playbackState == Player.STATE_READY && now - freedAt > 30_000) freed = 0; return }
        if (waitingFrom == 0L) waitingFrom = now
        // Longer each time, for a device that's only slow.
        if (now - waitingFrom < STUCK_MS * (1 + freed)) return
        waitingFrom = 0; freedAt = now
        // It does the same every time: this device can't play this file from here.
        if (++freed > FREES && !hdr10()) { freed = 0; player.stop(); return onStuck() }
        restart(player.currentPosition)
    }
    private var freedAt = 0L

    /** Rewritten Dolby Vision that won't play: HDR10 from here on. False when that's not what is playing. */
    private fun hdr10(): Boolean { if (!dolby.on || dolby.off) return false; dolby.off = true; dolby.on = false; freed = 1; return true }

    private fun restart(at: Long) { player.stop(); player.seekTo(at); player.prepare() }

    override fun onPlaybackStateChanged(state: Int) { if (state == Player.STATE_READY) started = true }

    override fun onPlayerError(e: PlaybackException) {
        val now = player.currentPosition
        if (BrokenSound.note(e)) { onRetry(); restart(now); return }
        if ((e as? ExoPlaybackException)?.type == ExoPlaybackException.TYPE_RENDERER && (e.cause is DolbyVision.Unreadable || !started) && hdr10()) { onRetry(); restart(now); return }
        // Somewhere new (played on well past the last break, or jumped away): start counting afresh.
        if (tries == 0 || abs(now - brokeAt) > 60_000) { tries = 0; brokeAt = now }
        val to = if (started) step(e, tries, brokeAt) else null
        if (to == null) {
            if (tries > 0) player.seekTo(brokeAt)
            tries = 0
            return onFail(e)
        }
        onRetry()
        main.postDelayed({ restart(to) }, if (to == brokeAt) 1000L + tries * 2000L else 0L)
        tries++
    }

    fun release() = main.removeCallbacksAndMessages(null)

    /** It never got going, so nobody has seen any of it. */
    val neverStarted get() = !started

    companion object {
        /** The file itself is damaged, rather than the connection or this device. */
        fun damaged(e: PlaybackException) = e.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED || (e as? ExoPlaybackException)?.cause is Loader.UnexpectedLoaderException

        /** More than the player needs to carry on. */
        private const val LOADED_MS = 6_000L
        private const val STUCK_MS = 5_000L
        private const val FREES = 2

        private val SKIPS = longArrayOf(3_000, 8_000, 20_000, 45_000)

        /** Where to pick up from on this try, or null to give up. */
        fun step(e: PlaybackException, tries: Int, brokeAt: Long): Long? {
            fun skip(n: Int) = SKIPS.getOrNull(n)?.let { brokeAt + it }
            return when (e.errorCode) {
                PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> brokeAt.takeIf { tries < 4 }
                // "Playing", but the picture hasn't moved for a while.
                PlaybackException.ERROR_CODE_TIMEOUT -> brokeAt.takeIf { tries < 2 }
                PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED, PlaybackException.ERROR_CODE_DECODING_FAILED -> skip(tries)
                // The file reader tripping over damage arrives as "unspecified"; otherwise the server
                // couldn't deliver this part, which may be a hiccup - or a piece that's gone.
                PlaybackException.ERROR_CODE_IO_UNSPECIFIED, PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS ->
                    if (e is ExoPlaybackException && e.cause is Loader.UnexpectedLoaderException) skip(tries) else if (tries == 0) brokeAt else skip(tries - 1)
                else -> null
            }
        }
    }
}
