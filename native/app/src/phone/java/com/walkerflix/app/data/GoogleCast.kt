package com.walkerflix.app.data

import android.content.Context
import android.net.Uri
import androidx.mediarouter.media.MediaRouteSelector
import androidx.mediarouter.media.MediaRouter
import com.google.android.gms.cast.CastMediaControlIntent
import com.google.android.gms.cast.HlsSegmentFormat
import com.google.android.gms.cast.HlsVideoSegmentFormat
import com.google.android.gms.cast.MediaInfo
import com.google.android.gms.cast.MediaLoadRequestData
import com.google.android.gms.cast.MediaMetadata
import com.google.android.gms.cast.MediaSeekOptions
import com.google.android.gms.cast.MediaStatus
import com.google.android.gms.cast.MediaTrack
import com.google.android.gms.cast.TextTrackStyle
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastOptions
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.OptionsProvider
import com.google.android.gms.cast.framework.SessionManagerListener
import com.google.android.gms.cast.framework.SessionProvider
import com.google.android.gms.cast.framework.media.CastMediaOptions
import com.google.android.gms.cast.framework.media.RemoteMediaClient
import com.google.android.gms.common.images.WebImage
import kotlinx.coroutines.flow.MutableStateFlow
import java.util.concurrent.Executors

/** Named in the manifest: Google's library asks it how to set itself up. */
class CastSetup : OptionsProvider {
    override fun getCastOptions(ctx: Context): CastOptions = CastOptions.Builder()
        // Google's own player, which is on every Chromecast.
        .setReceiverApplicationId(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID)
        // CastService has the notification.
        .setCastMediaOptions(CastMediaOptions.Builder().setNotificationOptions(null).build())
        .build()
    override fun getAdditionalSessionProviders(ctx: Context): List<SessionProvider>? = null
}

fun googleCast(ctx: Context): CastLink? = GoogleCast(ctx.applicationContext)

/** Chromecasts through Google Play services. On a phone without those there's never anything to cast to. */
private class GoogleCast(private val ctx: Context) : CastLink {
    override val found = MutableStateFlow<List<CastTo>>(emptyList())
    override val connected = MutableStateFlow<String?>(null)
    // Nest Hub, Home Hub, Nest Hub Max and other makers' smart displays: 720p at most.
    override val small get() = session?.castDevice?.modelName?.contains(Regex("hub|display", RegexOption.IGNORE_CASE)) == true
    override var onChange: () -> Unit = {}
    private var cast: CastContext? = null
    private var router: MediaRouter? = null
    private var selector: MediaRouteSelector? = null
    private var asked = false
    private var wantsLook = false
    private var session: CastSession? = null
    private val client get() = session?.remoteMediaClient

    private val heard = object : RemoteMediaClient.Callback() {
        override fun onStatusUpdated() = onChange()
        override fun onMetadataUpdated() = onChange()
    }
    private val sessions = object : SessionManagerListener<CastSession> {
        fun on(s: CastSession) {
            session?.remoteMediaClient?.unregisterCallback(heard)
            session = s
            s.remoteMediaClient?.registerCallback(heard)
            connected.value = s.castDevice?.friendlyName ?: "Chromecast"
            onChange()
        }
        fun off() { session?.remoteMediaClient?.unregisterCallback(heard); session = null; connected.value = null }
        override fun onSessionStarted(s: CastSession, id: String) = on(s)
        override fun onSessionResumed(s: CastSession, wasSuspended: Boolean) = on(s)
        override fun onSessionEnded(s: CastSession, error: Int) = off()
        override fun onSessionStartFailed(s: CastSession, error: Int) = off()
        override fun onSessionResumeFailed(s: CastSession, error: Int) = off()
        override fun onSessionStarting(s: CastSession) {}
        override fun onSessionEnding(s: CastSession) {}
        override fun onSessionResuming(s: CastSession, id: String) {}
        // Out of reach for a moment (Wi-Fi): Google's library gets it back, or ends it.
        override fun onSessionSuspended(s: CastSession, reason: Int) {}
    }
    private val routes = object : MediaRouter.Callback() {
        override fun onRouteAdded(r: MediaRouter, i: MediaRouter.RouteInfo) = list()
        override fun onRouteRemoved(r: MediaRouter, i: MediaRouter.RouteInfo) = list()
        override fun onRouteChanged(r: MediaRouter, i: MediaRouter.RouteInfo) = list()
    }
    private fun usable() = selector?.let { s -> router?.routes?.filter { !it.isDefault && it.isEnabled && it.matchesSelector(s) } }.orEmpty()
    private fun list() { found.value = usable().map { CastTo(it.id, it.name) } }

    override fun wake() {
        if (asked) return
        asked = true
        runCatching {
            CastContext.getSharedInstance(ctx, Executors.newSingleThreadExecutor()).addOnSuccessListener { c ->
                cast = c
                selector = c.mergedSelector
                router = MediaRouter.getInstance(ctx)
                c.sessionManager.addSessionManagerListener(sessions, CastSession::class.java)
                c.sessionManager.currentCastSession?.takeIf { it.isConnected }?.let { sessions.on(it) }
                look(wantsLook)
            }.addOnFailureListener { asked = false }
        }.onFailure { asked = false }
    }

    override fun look(on: Boolean) {
        wantsLook = on
        val r = router ?: return
        r.removeCallback(routes)
        if (on) { selector?.let { r.addCallback(it, routes, MediaRouter.CALLBACK_FLAG_REQUEST_DISCOVERY) }; list() }
    }
    override fun connect(to: CastTo): Boolean { usable().find { it.id == to.id }?.let { router?.selectRoute(it); return true }; return false }

    override fun load(film: CastFilm, onResult: (Boolean) -> Unit) {
        val c = client ?: return onResult(false)
        val p = film.film
        val episode = p.type == "tv" && p.season != null
        val about = MediaMetadata(if (episode) MediaMetadata.MEDIA_TYPE_TV_SHOW else MediaMetadata.MEDIA_TYPE_MOVIE).apply {
            if (episode) {
                putString(MediaMetadata.KEY_SERIES_TITLE, p.title)
                putString(MediaMetadata.KEY_TITLE, p.episodeTitle ?: p.title)
                putString(MediaMetadata.KEY_SUBTITLE, "${p.title} · S${p.season} E${p.episode}")
                putInt(MediaMetadata.KEY_SEASON_NUMBER, p.season!!)
                p.episode?.let { putInt(MediaMetadata.KEY_EPISODE_NUMBER, it) }
            } else {
                putString(MediaMetadata.KEY_TITLE, p.title)
                p.year?.let { putString(MediaMetadata.KEY_SUBTITLE, it.toString()) }
            }
            film.poster?.let { addImage(WebImage(Uri.parse(it))) }
        }
        val look = film.look
        val style = TextTrackStyle().apply {
            fontScale = when (look.subSize) { "xsmall" -> 0.6f; "small" -> 0.8f; "large" -> 1.3f; "huge" -> 1.6f; else -> 1f }
            foregroundColor = if (look.subColor == "yellow") 0xFFFFE14D.toInt() else 0xFFFFFFFF.toInt()
            backgroundColor = if (look.subLook == "box") 0xBF000000.toInt() else 0
            edgeType = when (look.subLook) { "outline" -> TextTrackStyle.EDGE_TYPE_OUTLINE; "shadow" -> TextTrackStyle.EDGE_TYPE_DROP_SHADOW; else -> TextTrackStyle.EDGE_TYPE_NONE }
            edgeColor = 0xFF000000.toInt()
        }
        val info = MediaInfo.Builder(film.address).setContentUrl(film.address).setStreamType(MediaInfo.STREAM_TYPE_BUFFERED).setContentType("application/x-mpegURL")
            .setHlsSegmentFormat(HlsSegmentFormat.TS_AAC).setHlsVideoSegmentFormat(HlsVideoSegmentFormat.MPEG2_TS).setMetadata(about).setTextTrackStyle(style).build()
        c.load(MediaLoadRequestData.Builder().setMediaInfo(info).setAutoplay(true).setCurrentTime((film.at * 1000).toLong()).build()).setResultCallback { r -> onResult(r.status.isSuccess) }
    }

    override fun status(): CastStatus? {
        val c = client ?: return null
        val s = c.mediaStatus ?: return null
        val on = s.activeTrackIds ?: LongArray(0)
        return CastStatus(
            address = s.mediaInfo?.contentId ?: c.mediaInfo?.contentId ?: "",
            state = when (s.playerState) { MediaStatus.PLAYER_STATE_PLAYING -> "playing"; MediaStatus.PLAYER_STATE_PAUSED -> "paused"; MediaStatus.PLAYER_STATE_IDLE -> "idle"; else -> "loading" },
            ended = when (if (s.playerState == MediaStatus.PLAYER_STATE_IDLE) s.idleReason else 0) { MediaStatus.IDLE_REASON_FINISHED -> "finished"; MediaStatus.IDLE_REASON_ERROR -> "error"; MediaStatus.IDLE_REASON_CANCELED -> "stopped"; else -> null },
            position = c.approximateStreamPosition / 1000.0,
            duration = c.streamDuration / 1000.0,
            tracks = (s.mediaInfo ?: c.mediaInfo)?.mediaTracks.orEmpty().filter { it.type == MediaTrack.TYPE_AUDIO || it.type == MediaTrack.TYPE_TEXT }
                .map { CastTrack(it.id, it.type == MediaTrack.TYPE_AUDIO, it.language, it.name, it.id in on) },
        )
    }

    override fun play() { client?.play() }
    override fun pause() { client?.pause() }
    override fun seek(to: Double) { client?.seek(MediaSeekOptions.Builder().setPosition((to * 1000).toLong()).build()) }
    override fun tracks(ids: List<Long>) { client?.setActiveMediaTracks(ids.toLongArray()) }
    override fun disconnect() { cast?.sessionManager?.endCurrentSession(true) }
}
