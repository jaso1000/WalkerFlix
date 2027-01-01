package com.walkerflix.app.ui

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.DecoderCounters
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.audio.AudioSink
import com.walkerflix.app.BuildConfig
import java.util.Locale
import java.util.concurrent.atomic.AtomicLong

/** Keeps count of what the player doesn't: how fast the film arrives and from where, the waits, and the decoders. */
@OptIn(UnstableApi::class)
class StreamWatch(/** Kept on the server, so nothing comes from Usenet. */ private val onDrive: Boolean = false) : AnalyticsListener, TransferListener {
    private val bytes = AtomicLong()
    private val began = SystemClock.elapsedRealtime()
    /** Total bytes at a few recent moments, for the speed. */
    private val marks = ArrayDeque(listOf(began to 0L))
    @Volatile private var host: String? = null
    private var video: String? = null
    private var audio: String? = null
    /** What the sound goes out as, once it does. */
    private var out: AudioSink.AudioTrackConfig? = null
    private var stalls = 0
    private var waited = 0L
    private var from = 0L
    private var jumped = began
    private var started = false
    /** From opening the player to the first picture. */
    private var startTook = 0L

    // The film's own bytes, on the loading thread.
    override fun onTransferInitializing(source: DataSource, spec: DataSpec, isNetwork: Boolean) {}
    override fun onTransferStart(source: DataSource, spec: DataSpec, isNetwork: Boolean) {
        val u = source.uri ?: return
        val relayed = "/api/stream/" in u.path.orEmpty()
        host = if (onDrive) "The server’s drive" else if (relayed) "Usenet, through the WalkerFlix server" else "Usenet, straight from InfiniDysk"
    }
    override fun onBytesTransferred(source: DataSource, spec: DataSpec, isNetwork: Boolean, count: Int) { bytes.addAndGet(count.toLong()) }
    override fun onTransferEnd(source: DataSource, spec: DataSpec, isNetwork: Boolean) {}

    override fun onVideoDecoderInitialized(t: AnalyticsListener.EventTime, name: String, at: Long, took: Long) { video = name }
    override fun onAudioDecoderInitialized(t: AnalyticsListener.EventTime, name: String, at: Long, took: Long) { audio = name }
    override fun onAudioTrackInitialized(t: AnalyticsListener.EventTime, config: AudioSink.AudioTrackConfig) { out = config }
    override fun onAudioDisabled(t: AnalyticsListener.EventTime, counters: DecoderCounters) { out = null }
    fun sound(file: Format?): String? = soundOut(file, out?.encoding, out?.let { Integer.bitCount(it.channelConfig) } ?: 0)
    fun passthrough(file: Format?): String? = passthrough(file, out?.encoding)
    override fun onPositionDiscontinuity(t: AnalyticsListener.EventTime, old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) { if (reason == Player.DISCONTINUITY_REASON_SEEK) jumped = SystemClock.elapsedRealtime() }
    /** A wait counts when it isn't the start, or just after a jump. */
    override fun onPlaybackStateChanged(t: AnalyticsListener.EventTime, state: Int) {
        val now = SystemClock.elapsedRealtime()
        if (state == Player.STATE_BUFFERING) { if (started && from == 0L && now - jumped > 5000) { stalls++; from = now } }
        else { if (from > 0) waited += now - from; from = 0; if (state == Player.STATE_READY) { if (!started) startTook = now - began; started = true } }
    }

    fun rows(ctx: Context): List<Pair<String, String>> {
        val now = SystemClock.elapsedRealtime()
        val total = bytes.get()
        if (now - marks.last().first >= 1000) { marks.addLast(now to total); while (marks.size > 2 && now - marks[1].first > 10_000) marks.removeFirst() }
        val (at, had) = marks.first()
        fun mbit(b: Long, ms: Long) = "%.1f Mbit/s".format(Locale.ENGLISH, b * 8 / 1000.0 / maxOf(ms, 1000))
        val wait = waited + if (from > 0) now - from else 0
        return listOfNotNull(
            host?.let { "Coming from" to it },
            if (host != null) "Downloading" to "${mbit(total - had, now - at)} now · ${mbit(total, now - began)} average · ${if (total >= 1e9) "%.2f GB".format(Locale.ENGLISH, total / 1e9) else "${total / 1_000_000} MB"} so far" else null,
            if (startTook > 0) "Started in" to "%.1f s".format(Locale.ENGLISH, startTook / 1000.0) else null,
            "Stalls" to if (stalls == 0) "None" else "$stalls, %.1f s in all".format(Locale.ENGLISH, wait / 1000.0),
            listOfNotNull(video, audio).takeIf { it.isNotEmpty() }?.let { "Decoders" to it.joinToString(" · ") },
            heat(ctx)?.let { "Heat" to it },
            Runtime.getRuntime().let { "Memory" to "${(it.totalMemory() - it.freeMemory()) / 1_000_000} of ${it.maxMemory() / 1_000_000} MB" },
            network(ctx)?.let { "Connection" to it },
            "App" to "${BuildConfig.VERSION_NAME} on ${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE}",
        )
    }

    /** How warm the device says it is: a hot one slows down. */
    private fun heat(ctx: Context): String? = if (Build.VERSION.SDK_INT < 29) null else runCatching {
        when (ctx.getSystemService(PowerManager::class.java).currentThermalStatus) {
            PowerManager.THERMAL_STATUS_NONE -> "Normal"
            PowerManager.THERMAL_STATUS_LIGHT -> "Warm"
            PowerManager.THERMAL_STATUS_MODERATE -> "Hot, may slow down"
            else -> "Too hot, slowing down"
        }
    }.getOrNull()

    private fun network(ctx: Context): String? = runCatching {
        val m = ctx.getSystemService(ConnectivityManager::class.java)
        val c = m.getNetworkCapabilities(m.activeNetwork) ?: return null
        val kind = when {
            c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet"
            c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
            c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Mobile data"
            else -> "Other"
        }
        listOfNotNull(kind, "VPN".takeIf { c.hasTransport(NetworkCapabilities.TRANSPORT_VPN) }, c.linkDownstreamBandwidthKbps.takeIf { it > 0 }?.let { "up to about ${maxOf(1, it / 1000)} Mbit/s" }).joinToString(" · ")
    }.getOrNull()
}
