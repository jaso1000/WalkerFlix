package com.walkerflix.app.ui

import com.walkerflix.app.data.sameLang
import com.walkerflix.app.data.episodeAfter
import com.walkerflix.app.data.CastTo
import com.walkerflix.app.data.CastPick
import androidx.compose.material.icons.filled.Cast
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Looper
import android.os.PowerManager
import android.os.Handler
import android.util.Rational
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.annotation.RequiresApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Audiotrack
import androidx.compose.material.icons.filled.PictureInPictureAlt
import androidx.compose.material.icons.filled.Subtitles
import androidx.compose.material.icons.filled.SubtitlesOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.content.ContextCompat
import androidx.core.util.Consumer
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.repeatOnLifecycle
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C as MC
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import coil3.SingletonImageLoader
import coil3.compose.AsyncImage
import coil3.network.NetworkHeaders
import coil3.network.httpHeaders
import coil3.request.ImageRequest
import com.walkerflix.app.R
import com.walkerflix.app.data.*
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.net.URLEncoder
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

private val STEP_TEXT = mapOf(
    "searching" to "Finding the best release for this screen",
    "sending" to "Sending it to InfiniDysk",
    "importing" to "Getting it ready to stream",
    "finding" to "Finding the video",
    "linking" to "Starting playback",
)

/** Play: asks the server for a stream (showing each step), then plays it. */
@Composable
fun PlayerScreen(app: AppState, nav: Nav, request: PlayRequest) {
    // Connected to a Chromecast: it goes there, and CastBar says how it's getting on.
    val casting = remember { app.casting.connected.value != null }
    if (casting) { LaunchedEffect(Unit) { app.casting.play(request); nav.back() }; Box(Modifier.fillMaxSize().background(Color.Black)); return }
    var stream by remember { mutableStateOf<StreamReady?>(null) }
    var step by remember { mutableStateOf(PlayJob()) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(attempt) {
        error = null
        step = PlayJob()
        try { stream = app.play(request, retry = attempt > 0) { step = it } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Couldn’t start playback" }
    }
    val s = stream
    if (s != null) { VideoPlayer(app, nav, request, s); return }

    // Still finding a release: it would start by itself when the TV came back on.
    if (LocalTv.current) WhenTvStops(paused = { false }) { nav.back() }

    // Gave up between episodes: put the display back.
    val activity = LocalContext.current.activity()
    DisposableEffect(Unit) { onDispose { if (stream == null) { Binge.handingOver = false; activity?.let { DisplayMatch.restore(it) } } } }
    BackHandler { nav.back() }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AsyncImage(Img.any(request.poster), null, Modifier.fillMaxSize().then(if (Build.VERSION.SDK_INT >= 31) Modifier.blur(30.dp) else Modifier), contentScale = ContentScale.Crop)
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.7f)))
        Centered {
            Text(request.title + (request.season?.let { "  ·  S$it E${request.episode}" } ?: ""), color = C.text, fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center, maxLines = 2)
            if (error != null) {
                Icon(Ion.warningOutline, 40.dp, C.danger)
                Text(error!!, color = C.text, fontSize = 14.sp, lineHeight = 20.sp, textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = 560.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    ActionButton("Try again", primary = true, initial = true) { attempt++ }
                    if (app.profile.value?.kids == null) ActionButton("Choose release") { nav.swap(Screen.Releases(request.copy(release = null, chosen = false))) }
                }
            } else {
                CircularProgressIndicator(color = C.brand)
                Text(STEP_TEXT[step.step] ?: "Working…", color = C.text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                step.title?.let { Text((if (step.attempt > 1) "Trying the next one (${step.attempt}${step.total?.let { " of $it" } ?: ""}) - " else "") + it, color = C.textMuted, fontSize = 12.sp, lineHeight = 16.sp, textAlign = TextAlign.Center, maxLines = 2, modifier = Modifier.widthIn(max = 520.dp)) }
            }
        }
        if (!LocalTv.current) RoundClose(Modifier.safeDrawingPadding().padding(14.dp)) { nav.back() }
    }
}

/** WalkerFlix itself opened something on top (voice search, a web page): that isn't leaving it. */
internal object SteppedOut {
    var now = false
    fun open(what: () -> Unit) = runCatching { now = true; what() }.onFailure { now = false }
}

/**
 * The TV was turned off, or the app was left. A player held open through that comes back to a screen and
 * sound that have been reconnected since, so it's closed on the spot: nothing is redrawn while the app is
 * out of sight, so it can't wait for the page to go. While [paused], a screensaver doesn't count.
 * [onStop] comes [once], or else every time (turning off can say so twice).
 */
@Composable
internal fun WhenTvStops(paused: () -> Boolean, once: Boolean = true, onStop: () -> Unit) {
    val ctx = LocalContext.current
    val activity = ctx.activity() as? ComponentActivity
    val onStopNow by rememberUpdatedState(onStop)
    // Turning off says so twice, and going back twice would lose the page underneath.
    val done = remember { booleanArrayOf(false) }
    fun stop() { if (!once || !done[0]) { done[0] = true; onStopNow() } }
    val left = remember { booleanArrayOf(false) }
    DisposableEffect(Unit) {
        // Home was pressed. A screensaver doesn't say this.
        val home = Runnable { left[0] = !SteppedOut.now }
        // Some TVs leave the app "on screen" when they turn off, and one may turn off during the screensaver.
        val off = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) = stop() }
        ContextCompat.registerReceiver(ctx, off, IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_NOT_EXPORTED)
        activity?.addOnUserLeaveHintListener(home)
        onDispose { ctx.unregisterReceiver(off); activity?.removeOnUserLeaveHintListener(home) }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { left[0] = false; SteppedOut.now = false }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        if (left[0] || !paused() || ctx.getSystemService(PowerManager::class.java)?.isInteractive == false) stop()
    }
}

@Composable
private fun RoundClose(modifier: Modifier, onClick: () -> Unit) = Focusable(modifier, shape = CircleShape, onClick = onClick) {
    Box(Modifier.size(40.dp).background(Color.Black.copy(alpha = 0.4f)), contentAlignment = Alignment.Center) { Icon(Ion.close, 26.dp, Color.White, label = "Close") }
}

private const val HIDE_AFTER = 3500L
/** How long a TV offers Skip intro with the controls hidden. It's still there with them up. */
private const val OFFER_FOR = 10_000L
private val dark = Color(0xFF131419)

/** Words straight over the picture: white, with a soft dark edge so a bright scene can't swallow them. */
private val overPicture = TextStyle(color = Color.White, shadow = Shadow(Color.Black.copy(alpha = 0.9f), Offset(0f, 1f), 6f))
private val topShade = Brush.verticalGradient(0f to Color.Black.copy(alpha = 0.88f), 0.6f to Color.Black.copy(alpha = 0.6f), 1f to Color.Transparent)
private val bottomShade = Brush.verticalGradient(0f to Color.Transparent, 0.4f to Color.Black.copy(alpha = 0.6f), 1f to Color.Black.copy(alpha = 0.9f))

private const val PIP_ACTION = "com.walkerflix.app.PIP"

/** Back 10, play/pause and forward 30 on the picture-in-picture window. */
@RequiresApi(26)
private fun pipActions(ctx: Context, playing: Boolean): List<RemoteAction> = listOf(
    Triple("back", R.drawable.pip_back, "Back 10 seconds"),
    Triple("toggle", if (playing) R.drawable.pip_pause else R.drawable.pip_play, if (playing) "Pause" else "Play"),
    Triple("forward", R.drawable.pip_forward, "Forward 30 seconds"),
).mapIndexed { i, (what, icon, label) ->
    val tap = PendingIntent.getBroadcast(ctx, i, Intent(PIP_ACTION).setPackage(ctx.packageName).putExtra("do", what), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    RemoteAction(android.graphics.drawable.Icon.createWithResource(ctx, icon), label, label, tap)
}

@OptIn(UnstableApi::class)
@Composable
private fun VideoPlayer(app: AppState, nav: Nav, req: PlayRequest, stream: StreamReady) {
    val ctx = LocalContext.current
    val activity = ctx.activity() as? ComponentActivity
    val tv = LocalTv.current
    val scope = rememberCoroutineScope()
    // Remember which release this is, so Resume carries on with the same file.
    val base = remember { req.progressBase.copy(release = app.toKeep(req, stream.release)) }
    val look by app.player.value.collectAsState()
    val isEpisode = req.type == "tv" && req.season != null && req.episode != null

    /** Playing the copy on this device. */
    val local = stream.local
    /** The server is converting it to fit this account. */
    val converted = remember { if (stream.convert && local == null) app.convertedAt(stream.path) else null }
    val noDts = remember { app.prefs.noDts }
    val dodged = remember { booleanArrayOf(false) }
    val dolby = remember { DolbyVision.Use() }
    val watch = remember { StreamWatch(stream.path.startsWith("disk:")) }
    val player = remember {
        val data = if (local != null) DefaultDataSource.Factory(ctx)
            else if (converted != null) OkHttpDataSource.Factory(Http.client.newBuilder().cache(null).build()).setDefaultRequestProperties(mapOf("Authorization" to "Bearer ${app.session.token}")).setTransferListener(watch)
            else OkHttpDataSource.Factory(Http.client.newBuilder().cache(null).addInterceptor(app.routes.film(stream.url, "/api/stream/${app.services}/file?path=${URLEncoder.encode(stream.path, "UTF-8")}")).build()).setTransferListener(watch)
        ExoPlayer.Builder(ctx, renderers(ctx, noDts, dolby)).setMediaSourceFactory(sources(data)).setHandleAudioBecomingNoisy(true)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(MC.USAGE_MEDIA).setContentType(MC.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .build().apply {
                trackSelectionParameters = trackSelectionParameters.buildUpon().apply {
                    app.player.value.value.audioLang?.let { setPreferredAudioLanguage(it) }
                    // Subtitles follow the setting, not the file's "default" flag. With no language set,
                    // only forced ones (foreign parts) in the audio's language come on.
                    setIgnoredTextSelectionFlags(MC.SELECTION_FLAG_DEFAULT)
                    when (val s = app.player.value.value.subs) {
                        SUBS_OFF -> setTrackTypeDisabled(MC.TRACK_TYPE_TEXT, true)
                        SUBS_FORCED -> setPreferredTextLanguages()
                        else -> setPreferredTextLanguage(s)
                    }
                }.build()
                setMediaItem(if (converted != null) MediaItem.Builder().setUri("${app.session.server}$converted/master.m3u8").setMimeType(MimeTypes.APPLICATION_M3U8).build() else MediaItem.fromUri(stream.url))
                if (req.startAt > 5) seekTo(((if (req.startAt > 30) req.startAt - 5 else req.startAt) * 1000).toLong())
                prepare()
                playWhenReady = true
            }
    }
    val frameRate = remember { FrameRate(player) }

    val position = remember { mutableDoubleStateOf(req.startAt) }
    var duration by remember { mutableDoubleStateOf(0.0) }
    var playing by remember { mutableStateOf(false) }
    var wantsPlay by remember { mutableStateOf(true) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var ended by remember { mutableStateOf(false) }
    var tracksVersion by remember { mutableIntStateOf(0) }
    var probe by remember { mutableStateOf(local?.probe) }
    var segs by remember { mutableStateOf(local?.segments ?: Segments()) }
    var next by remember { mutableStateOf<PlayRequest?>(null) }
    var nextImage by remember { mutableStateOf<String?>(null) }
    var logo by remember { mutableStateOf<String?>(null) }
    var year by remember { mutableStateOf(req.year?.toString()) }
    var episode by remember { mutableStateOf<Episode?>(null) }

    var controls by remember { mutableStateOf(true) }
    var acted by remember { mutableLongStateOf(0L) }
    var menu by remember { mutableStateOf<String?>(null) } // chapters | audio | subtitles | settings
    var stats by remember { mutableStateOf(false) }
    var scrub by remember { mutableStateOf<Double?>(null) }
    var barFocused by remember { mutableStateOf(false) }
    var peek by remember { mutableStateOf(0L) }
    var flash by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    var pip by remember { mutableStateOf(!tv && Build.VERSION.SDK_INT >= 24 && activity?.isInPictureInPictureMode == true) }
    var upNextHidden by remember { mutableStateOf(false) }
    var stillWatching by remember { mutableStateOf(look.stillAfter > 0 && Binge.autoPlays >= look.stillAfter) }
    /** The "Are you still watching?" page is up, and playback is paused. */
    var asking by remember { mutableStateOf(false) }
    var countdown by remember { mutableIntStateOf(look.nextAfter) }
    val left = remember { booleanArrayOf(false) }
    val rootFocus = remember { FocusRequester() }
    val nextFocus = remember { FocusRequester() }
    val barFocus = remember { FocusRequester() }
    val menuFocus = remember { FocusRequester() }
    val pauseFocus = remember { FocusRequester() }
    /** OK opened the controls, so they start on Pause (Up and Down start on the timeline). */
    var onPause by remember { mutableStateOf(false) }
    /** That same press, still held: it mustn't go on to press Pause. */
    val okHeld = remember { booleanArrayOf(false) }

    /** Closed because the TV was turned off. */
    val closed = remember { booleanArrayOf(false) }

    fun poke() { controls = true; acted++ }
    fun brokenAt() = position.doubleValue.let { if (it > 60) "Stopped playing at ${clock(it)}" else "Wouldn’t play" }
    /** Marks this release as no good and lets Play find the next one, from the same spot. */
    fun another(reason: String) {
        if (left[0]) return
        left[0] = true
        scope.launch {
            if (local != null) app.downloads.distrust(local) else stream.release?.let { app.reportFailed(it, reason) }
            if (!closed[0]) nav.swap(Screen.Player(req.copy(release = null, chosen = false, startAt = position.doubleValue)))
        }
    }
    fun userActed() { Binge.autoPlays = 0; stillWatching = false }
    val playClock = remember(player) { PlayClock() }
    fun save() { if (!left[0]) app.watch.record(base, player.currentPosition / 1000.0, duration, playClock) }
    fun seekTo(t: Double) {
        val to = t.coerceIn(0.0, if (duration > 0) (duration - 1).coerceAtLeast(0.0) else t.coerceAtLeast(0.0))
        player.seekTo((to * 1000).toLong())
        position.doubleValue = to
        ended = false
    }
    val skipState = remember { object { var at = 0L; var sum = 0; var target = 0.0 } }
    val haptics = rememberHaptics()
    /** Skips add up while they keep coming: three quick taps go 90 s, not 30. */
    fun skip(by: Int) {
        val now = System.currentTimeMillis()
        if (now - skipState.at > 900 || (skipState.sum > 0) != (by > 0)) { skipState.sum = 0; skipState.target = player.currentPosition / 1000.0 }
        skipState.at = now
        skipState.sum += by
        skipState.target = (skipState.target + by).coerceIn(0.0, if (duration > 0) duration - 1 else Double.MAX_VALUE)
        seekTo(skipState.target)
        flash = if (skipState.sum > 0) "+${skipState.sum}s" else "-${-skipState.sum}s"
        if (!controls) peek = now
    }
    fun toggle() { if (player.playWhenReady) player.pause() else { if (ended) seekTo(0.0); player.play() } }
    fun playNext(auto: Boolean) {
        val n = next ?: return
        if (left[0]) return
        // Enough episodes in a row with nobody touching anything: check before starting another.
        if (auto && stillWatching) { asking = true; controls = false; menu = null; scrub = null; player.pause(); save(); return }
        // Starting the next one means this one's done.
        app.watch.markWatched(base.copy(duration = duration), true, playClock)
        left[0] = true
        Binge.autoPlays = if (auto) Binge.autoPlays + 1 else 0
        Binge.handingOver = true
        nav.swap(Screen.Player(n))
    }

    val closeNow = remember { arrayOf({}) }
    DisposableEffect(player) {
        val l = object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) { playing = isPlaying; playClock.playing(isPlaying); if (!isPlaying) save() }
            override fun onPlayWhenReadyChanged(play: Boolean, reason: Int) { wantsPlay = play; acted++ }
            override fun onPlaybackStateChanged(state: Int) {
                loading = state == Player.STATE_BUFFERING
                if (state == Player.STATE_READY && player.duration > 0) duration = player.duration / 1000.0
                if (state == Player.STATE_ENDED && !ended) {
                    ended = true
                    app.watch.record(base, duration, duration, playClock)
                    if (next != null && look.autoPlay && !upNextHidden) playNext(true) else { if (pip) activity?.moveTaskToBack(true); nav.back() }
                }
            }
            override fun onTracksChanged(tracks: Tracks) {
                tracksVersion++
                val audio = tracks(player, MC.TRACK_TYPE_AUDIO)
                if (noDts && !dodged[0] && audio.any { it.selected }) {
                    dodged[0] = true // once: DTS can still be picked by hand
                    insteadOfDts(audio)?.let { t -> player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().setOverrideForType(TrackSelectionOverride(t.group.mediaTrackGroup, t.index)).build() }
                }
                if (audio.isNotEmpty() && audio.none { it.playable }) note = "This device can’t play any of this file’s audio. Try another release."
            }
        }
        lateinit var recovery: Recovery
        recovery = Recovery(player, dolby = dolby, onRetry = { loading = true }, onStuck = {
            if (recovery.neverStarted && !req.chosen) another("Wouldn’t start on ${Build.MODEL}")
            else { error = "This device got stuck on this release. Try another one."; save() }
        }) { e ->
            if (Recovery.damaged(e)) {
                // Nothing seen yet: straight on to the next one. Otherwise say so, and remember it.
                if (recovery.neverStarted && !req.chosen) { another("Damaged file"); return@Recovery }
                if (local != null) app.downloads.distrust(local) else stream.release?.let { r -> scope.launch { app.reportFailed(r, brokenAt()) } }
            }
            error = listOfNotNull(e.message, e.cause?.message).distinct().joinToString(": ").ifEmpty { e.errorCodeName }
            save()
        }
        player.addListener(l)
        player.addListener(recovery)
        player.addAnalyticsListener(watch)
        Binge.handingOver = false
        fun letGo() {
            save()
            app.watch.flushNow()
            player.removeListener(l)
            player.removeListener(recovery)
            recovery.release()
            converted?.let { app.doneConverting(it) }
            app.server.stoppedPlaying(base)
        }
        closeNow[0] = {
            if (!closed[0]) {
                closed[0] = true
                playClock.playing(false)
                letGo()
                left[0] = true
                Binge.handingOver = false
                player.release()
                activity?.let { DisplayMatch.restore(it) }
                nav.back()
            }
        }
        onDispose {
            if (closed[0]) return@onDispose
            letGo()
            if (Binge.handingOver) player.release()
            else {
                // The TV goes black while it changes back, so that starts first. Letting go of the player
                // can hold up the screen, so the page you came from is drawn before that.
                activity?.let { DisplayMatch.restore(it) }
                player.stop()
                Handler(Looper.getMainLooper()).postDelayed({ player.release() }, 150)
            }
        }
    }

    // Full screen, awake, and out of the way of the system bars.
    val view = LocalView.current
    DisposableEffect(Unit) {
        val w = activity?.window
        val bars = w?.let { WindowCompat.getInsetsController(it, view) }
        bars?.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        bars?.hide(WindowInsetsCompat.Type.systemBars())
        onDispose { bars?.show(WindowInsetsCompat.Type.systemBars()); w?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }
    LaunchedEffect(wantsPlay, error) {
        activity?.window?.let { if (wantsPlay && error == null) it.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else it.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }
    // Leaving the app closes it on a TV. On a phone it pauses - except into picture-in-picture, which only stops when it's closed.
    if (tv) WhenTvStops(paused = { !player.playWhenReady }) { closeNow[0]() }
    else LifecycleEventEffect(Lifecycle.Event.ON_STOP) { player.pause(); save(); app.watch.flushNow() }

    // ---- Picture-in-picture (phones and tablets) ----
    val canPip = remember { !tv && Build.VERSION.SDK_INT >= 26 && ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) }
    fun pipParams(auto: Boolean, showPause: Boolean): PictureInPictureParams? {
        if (Build.VERSION.SDK_INT < 26) return null
        val v = player.videoSize
        val ratio = if (v.width > 0 && v.height > 0) (v.width.toFloat() / v.height).coerceIn(0.42f, 2.39f) else 16 / 9f
        return PictureInPictureParams.Builder().setAspectRatio(Rational((ratio * 1000).toInt(), 1000))
            .setActions(pipActions(ctx, showPause)).apply { if (Build.VERSION.SDK_INT >= 31) setAutoEnterEnabled(auto) }.build()
    }
    fun enterPip() { if (Build.VERSION.SDK_INT >= 26) pipParams(true, player.playWhenReady)?.let { runCatching { activity?.enterPictureInPictureMode(it) } } }
    if (canPip && activity != null) {
        // Kept up to date, so leaving the app mid-video shrinks it straight away and the window's button matches.
        LaunchedEffect(playing, wantsPlay, duration > 0) { if (Build.VERSION.SDK_INT >= 26) pipParams(wantsPlay && error == null, wantsPlay)?.let { runCatching { activity.setPictureInPictureParams(it) } } }
        DisposableEffect(Unit) {
            val changed = Consumer<PictureInPictureModeChangedInfo> { pip = it.isInPictureInPictureMode; if (pip) { controls = false; menu = null } }
            val leaving = Runnable { if (Build.VERSION.SDK_INT < 31 && player.isPlaying) enterPip() }
            // The small window's own buttons.
            val buttons = object : BroadcastReceiver() {
                override fun onReceive(c: Context, i: Intent) { when (i.getStringExtra("do")) { "toggle" -> toggle(); "back" -> skip(-10); "forward" -> skip(30) } }
            }
            ContextCompat.registerReceiver(activity, buttons, IntentFilter(PIP_ACTION), ContextCompat.RECEIVER_NOT_EXPORTED)
            activity.addOnPictureInPictureModeChangedListener(changed)
            activity.addOnUserLeaveHintListener(leaving)
            onDispose {
                activity.unregisterReceiver(buttons)
                activity.removeOnPictureInPictureModeChangedListener(changed)
                activity.removeOnUserLeaveHintListener(leaving)
                if (Build.VERSION.SDK_INT >= 31) runCatching { activity.setPictureInPictureParams(PictureInPictureParams.Builder().setAutoEnterEnabled(false).build()) }
            }
        }
    }

    // ---- What's needed around the video ----
    LaunchedEffect(Unit) {
        val path = URLEncoder.encode(stream.path, "UTF-8")
        launch { if (stream.path.isNotEmpty()) runCatching { probe = app.api.get<Probe>("/api/stream/${app.services}/probe?path=$path").also { if (duration <= 0) duration = it.duration ?: 0.0 } } }
        if (local?.segments == null) launch {
            val q = listOfNotNull("tmdb=${req.tmdbId}", req.imdbId?.let { "imdb=$it" }, req.tvdbId?.let { "tvdb=$it" }, if (isEpisode) "season=${req.season}&episode=${req.episode}" else null).joinToString("&")
            runCatching { segs = app.api.get<Segments>("/api/segments?$q") }
        }
        // The next one that's also on this device; replaced below by the real next one if there's a connection.
        local?.let { app.downloads.after(it) }?.let { n -> next = n.request; nextImage = app.downloads.still(n).takeIf { it.exists() }?.path ?: n.still }
        launch {
            val d = runCatching { app.tmdb.detail(req.type, req.tmdbId) }.getOrNull() ?: return@launch
            logo = d.logo()
            year = year ?: d.year
            if (!isEpisode) return@launch
            val s = req.season
            val e = req.episode
            episode = runCatching { app.tmdb.season(req.tmdbId, s).episodes.find { it.episode == e } }.getOrNull()
            app.episodeAfter(req, d)?.let { (r, image) -> nextImage = Img.posterLarge(image); next = r }
        }
    }
    LaunchedEffect(player) {
        var saved = System.currentTimeMillis()
        while (true) {
            if (player.playbackState == Player.STATE_READY || player.playbackState == Player.STATE_BUFFERING) position.doubleValue = player.currentPosition / 1000.0
            if (player.isPlaying && System.currentTimeMillis() - saved > 10_000) { saved = System.currentTimeMillis(); save() }
            delay(500)
        }
    }
    LaunchedEffect(controls, acted, wantsPlay, menu, scrub != null) { if (controls && wantsPlay && menu == null && scrub == null) { delay(HIDE_AFTER); controls = false } }
    LaunchedEffect(peek) { if (peek > 0) { delay(2500); peek = 0 } }
    LaunchedEffect(flash) { if (flash != null) { delay(800); flash = null } }
    LaunchedEffect(note) { if (note != null) { delay(if (note!!.startsWith("Display")) 4000 else 8000); note = null } }

    if (tv && activity != null) LaunchedEffect(look.matchFps, playing) {
        if (!look.matchFps) { DisplayMatch.restore(activity); return@LaunchedEffect }
        if (!playing) return@LaunchedEffect
        repeat(20) {
            delay(800)
            val fps = frameRate.of(player)
            if (fps > 0) { DisplayMatch.match(activity, fps)?.let { note = it }; return@LaunchedEffect }
        }
    }

    val chapters = probe?.chapters.orEmpty().takeIf { it.size >= 2 }.orEmpty()
    val segNow by remember {
        derivedStateOf {
            val p = position.doubleValue
            fun inside(s: Seg?) = s?.end != null && p >= s.start && p < s.end - 1
            if (inside(segs.intro)) "Skip intro" to segs.intro!!.end!! else if (inside(segs.recap)) "Skip recap" to segs.recap!!.end!! else null
        }
    }
    val showUpNext by remember {
        derivedStateOf {
            val credits = segs.credits?.start?.takeIf { it > duration * 0.6 } ?: (duration - 40)
            next != null && duration > 300 && position.doubleValue >= credits && !upNextHidden && error == null
        }
    }
    LaunchedEffect(showUpNext, playing, look.autoPlay, look.nextAfter) {
        if (!showUpNext) { countdown = look.nextAfter; return@LaunchedEffect }
        if (!playing || !look.autoPlay || asking) return@LaunchedEffect
        while (countdown > 0) { delay(1000); countdown-- }
        playNext(true)
    }

    // ---- Seek previews ----
    val loader = remember { SingletonImageLoader.get(ctx) }
    fun thumb(t: Double): ImageRequest = ImageRequest.Builder(ctx)
        .data("${app.api.base}/api/stream/${app.services}/thumb?path=${URLEncoder.encode(stream.path, "UTF-8")}&t=${(t / 10).roundToInt() * 10}")
        .httpHeaders(NetworkHeaders.Builder().set("Authorization", app.api.authHeader).build()).build()
    var thumbAt by remember { mutableStateOf<Double?>(null) }
    LaunchedEffect(scrub) { val s = scrub; if (s == null || local != null) thumbAt = null else { delay(250); thumbAt = s } }
    LaunchedEffect(chapters.size) { if (local == null) chapters.forEach { c -> while (scrub != null) delay(1000); runCatching { loader.execute(thumb(c.start)) } } }

    // ---- Remote ----
    // With the controls hidden nothing else can hold focus, so the page itself does - or Up next's Play now, while that's up.
    LaunchedEffect(controls, menu, error, asking, showUpNext) {
        if (!tv || error != null || asking) return@LaunchedEffect
        repeat(5) {
            val ok = runCatching { (if (menu != null) menuFocus else if (controls) { if (onPause) pauseFocus else barFocus } else if (showUpNext) nextFocus else rootFocus).requestFocus() }.getOrDefault(false)
            if (ok) return@LaunchedEffect
            delay(30)
        }
    }
    LaunchedEffect(controls, menu) { if (!controls || menu != null) onPause = false }
    // OK skips the intro while that's on offer. After a while the offer goes, and OK is Pause's again.
    var offerOver by remember { mutableStateOf(false) }
    LaunchedEffect(segNow?.first) { offerOver = false; if (tv && segNow != null) { delay(OFFER_FOR); offerOver = true } }
    // The button that had the focus has gone (the intro was skipped, or ended): nothing would hear the remote.
    var focusHere by remember { mutableStateOf(false) }
    LaunchedEffect(segNow == null, showUpNext) { if (tv && controls && menu == null && error == null && !asking) { delay(60); if (!focusHere) runCatching { pauseFocus.requestFocus() } } }
    val scrubKeys = remember { longArrayOf(0, 0) } // when, how many in a row
    fun onKey(e: KeyEvent): Boolean {
        if (okHeld[0] && (e.key == Key.DirectionCenter || e.key == Key.Enter || e.key == Key.NumPadEnter || e.key == Key.Spacebar)) {
            if (e.type == KeyEventType.KeyUp) { okHeld[0] = false; return true }
            if (e.nativeKeyEvent.repeatCount > 0) return true
            okHeld[0] = false
        }
        if (e.type != KeyEventType.KeyDown || error != null || asking) return false
        val back = e.key == Key.DirectionLeft
        val fwd = e.key == Key.DirectionRight
        val ok = e.key == Key.DirectionCenter || e.key == Key.Enter || e.key == Key.NumPadEnter || (e.key == Key.Spacebar)
        if (e.key == Key.Back || e.key == Key.Escape) return false
        val first = e.nativeKeyEvent.repeatCount == 0
        userActed()
        when (e.key) {
            Key.MediaPlayPause -> { if (first) { toggle(); poke() }; return true }
            Key.MediaPlay -> { player.play(); return true }
            Key.MediaPause -> { player.pause(); poke(); return true }
            Key.MediaStop -> { nav.back(); return true }
            Key.MediaFastForward -> { skip(30); return true }
            Key.MediaRewind -> { skip(-10); return true }
            Key.MediaNext -> { if (first) playNext(false); return true }
        }
        if (menu != null) return false
        if (!controls) {
            // Left and right go between Play now and Hide, and OK presses the one you're on.
            if (showUpNext && (back || fwd || ok)) return ok && !first
            when {
                back || fwd -> { skip(if (back) -10 else 30) }
                ok -> if (first) { val s = segNow; if (s != null && !offerOver) seekTo(s.second) else { okHeld[0] = true; onPause = true; poke() } }
                // With a button on offer OK belongs to that, so this is the way to Pause.
                e.key == Key.DirectionUp || e.key == Key.DirectionDown -> { if (segNow != null || showUpNext) onPause = true; poke() }
                else -> return false
            }
            return true
        }
        poke()
        if (!barFocused) return false
        if (back || fwd) {
            // Moves a preview point, faster the longer it's held; OK jumps there.
            val now = System.currentTimeMillis()
            scrubKeys[1] = if (now - scrubKeys[0] < 450) scrubKeys[1] + 1 else 0
            scrubKeys[0] = now
            val by = if (scrubKeys[1] < 6) 10 else if (scrubKeys[1] < 16) 30 else 60
            if (duration > 0) scrub = ((scrub ?: position.doubleValue) + if (back) -by else by).coerceIn(0.0, duration - 2)
            return true
        }
        if (ok) { if (first) { val s = scrub; if (s != null) { scrub = null; seekTo(s) } else toggle() }; return true }
        return false
    }
    BackHandler {
        when {
            asking -> nav.back()
            scrub != null -> scrub = null
            menu != null -> menu = null
            stats -> stats = false
            showUpNext -> upNextHidden = true
            tv && controls && wantsPlay && error == null -> controls = false
            else -> nav.back()
        }
    }

    // ---- Tracks ----
    val audio = remember(tracksVersion) { tracks(player, MC.TRACK_TYPE_AUDIO) }
    val subs = remember(tracksVersion) { tracks(player, MC.TRACK_TYPE_TEXT).filter { it.playable } }
    fun pick(type: Int, t: Track?) {
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon().clearOverridesOfType(type).setTrackTypeDisabled(type, t == null).apply { if (t != null) setOverrideForType(TrackSelectionOverride(t.group.mediaTrackGroup, t.index)) }.build()
        if (type == MC.TRACK_TYPE_AUDIO) t?.format?.language?.let { app.player.run { set(value.value.copy(audioLang = it)) } }
        else app.player.run { set(value.value.copy(subs = if (t == null) SUBS_OFF else if (t.forced) SUBS_FORCED else t.format.language ?: "en")) }
        menu = null
    }
    val chapterAt = { t: Double -> chapters.indexOfFirst { t >= it.start && t < it.end } }
    fun nerdRows() = statRows(player, watch, dolby, stream, probe, audio.find { it.selected }, subs.find { it.selected }, chapters, chapterAt(position.doubleValue), position.doubleValue, duration, segs, frameRate.of(player), activity?.let { DisplayMatch.display(it) }, activity?.let { a -> DisplayMatch.display(a)?.let { com.walkerflix.app.data.DeviceCaps.screen(a, it) } } ?: android.graphics.Point()) + watch.rows(ctx)
    // The same, told to the server for Watch Stats: every 15 s, or 3 while someone's looking there.
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current
    val tell by rememberUpdatedState<suspend () -> Long> {
        val state = if (!player.playWhenReady) "paused" else if (player.playbackState == Player.STATE_BUFFERING) "loading" else "playing"
        app.server.nowPlaying(base, state, player.currentPosition / 1000.0, duration, nerdRows())
    }
    LaunchedEffect(player) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            delay(5000)
            while (!left[0] && !closed[0]) delay(try { tell() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: com.walkerflix.app.data.StoppedByAdmin) { kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) { player.stop(); error = e.message }; 15_000L } catch (_: Exception) { 30_000L })
        }
    }

    // ---- Casting (phones and tablets) ----
    val canCast by if (tv) remember { mutableStateOf(emptyList()) } else app.casting.found.collectAsState()
    var castTo by remember { mutableStateOf(false) }
    // For the notification that pauses and stops it.
    val askNotes = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) {}
    if (!tv) DisposableEffect(Unit) { app.casting.looking(true); onDispose { app.casting.looking(false) } }
    /** Carries on there from the same spot, with the same sound and subtitles. */
    fun cast(to: CastTo) {
        castTo = false
        val was = player.playWhenReady
        player.pause()
        loading = true
        scope.launch {
            if (!app.casting.connect(to)) { loading = false; note = "Couldn’t connect to ${to.name}."; if (was) player.play(); return@launch }
            val at = player.currentPosition / 1000.0
            save()
            left[0] = true
            if (local != null || stream.path.isEmpty()) app.casting.play(req.copy(startAt = at, release = stream.release ?: req.release))
            else {
                val sound = audio.indexOfFirst { it.selected }
                val words = subs.find { it.selected }
                val sub = words?.let { s -> probe?.subs?.find { !it.image && it.forced == s.forced && sameLang(it.language, s.format.language) } }
                // Not read its tracks yet: it goes by the settings.
                app.casting.start(req, stream, at, if (audio.isEmpty()) null else CastPick(probe?.audio?.getOrNull(sound)?.index?.takeIf { it >= 0 }, audio.getOrNull(sound)?.format?.language, sub?.index, words?.format?.language))
            }
            nav.back()
        }
    }
    if (castTo) CastMenu(app, { castTo = false }, ::cast)

    BoxWithConstraints(Modifier.fillMaxSize().background(Color.Black).onPreviewKeyEvent(::onKey).onFocusChanged { focusHere = it.hasFocus }.focusRequester(rootFocus).focusable()) {
        val w = maxWidth
        val h = maxHeight
        AndroidView(
            factory = { c ->
                PlayerView(c).apply {
                    useController = false
                    resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                    isFocusable = false
                    descendantFocusability = android.view.ViewGroup.FOCUS_BLOCK_DESCENDANTS
                    this.player = player
                }
            },
            modifier = Modifier.fillMaxSize(), update = { styleSubtitles(it, look, controls || (!tv && peek > 0)) }, onRelease = { it.player = null },
        )
        if (pip) return@BoxWithConstraints

        // Tap shows or hides the controls; double-tap a side skips, and more taps there keep adding.
        if (!tv) Box(Modifier.fillMaxSize().pointerInput(Unit) {
            var lastTap = 0L
            var lastZone = 0
            var skippedAt = 0L
            var pending: Job? = null
            detectTapGestures { o ->
                userActed()
                val now = System.currentTimeMillis()
                val zone = if (o.x < size.width / 3f) -1 else if (o.x > size.width * 2 / 3f) 1 else 0
                val by = if (zone < 0) -10 else 30
                if (zone != 0 && zone == lastZone && (now - skippedAt < 700 || now - lastTap < 400)) { pending?.cancel(); skippedAt = now; haptics.tap(); skip(by) }
                else { pending?.cancel(); pending = scope.launch { if (zone != 0) delay(400); if (controls) { controls = false; menu = null } else poke() } }
                lastTap = now
                lastZone = zone
            }
        })

        // Round the pause button when that's showing, on its own otherwise.
        if (loading && error == null && !tv && controls) CircularProgressIndicator(Modifier.align(Alignment.Center).size(94.dp), color = C.brand)
        else if (loading && error == null) Box(Modifier.align(Alignment.Center).clip(CircleShape).background(dark.copy(alpha = 0.7f)).padding(18.dp)) { CircularProgressIndicator(Modifier.size(36.dp), color = C.brand) }
        flash?.let { f ->
            Box(Modifier.align(if (f.startsWith("-")) Alignment.CenterStart else Alignment.CenterEnd).padding(horizontal = (w / 6 - 50.dp).coerceAtLeast(16.dp)).clip(RoundedCornerShape(24.dp)).background(C.surface.copy(alpha = 0.85f)).padding(horizontal = 20.dp, vertical = 10.dp)) {
                Text(f, color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
            }
        }

        val ic = if (tv) 0.9f else 1f
        val insets = WindowInsets.safeDrawing.asPaddingValues()
        val bottomGap = if (tv) 0.dp else maxOf(insets.calculateBottomPadding() + 8.dp, 24.dp)
        val edge = Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)).padding(horizontal = 24.dp)

        if (controls && error == null && !asking) {
            // Top: the title's logo, what it is, and the format.
            Row(Modifier.fillMaxWidth().background(topShade).then(edge).padding(top = 20.dp + if (tv) 0.dp else insets.calculateTopPadding(), bottom = 56.dp), Arrangement.spacedBy(14.dp)) {
                if (logo == null && req.poster != null && (!wantsPlay || scrub != null)) AsyncImage(Img.any(req.poster), null, Modifier.size(if (w < 700.dp) 56.dp else 72.dp, if (w < 700.dp) 84.dp else 108.dp).clip(RoundedCornerShape(8.dp)).background(C.surfaceAlt), contentScale = ContentScale.Crop)
                Column(Modifier.weight(1f), Arrangement.spacedBy(6.dp)) {
                    TitleLogo(logo, req.title, Modifier.height(if (tv || w < 700.dp) 64.dp else 96.dp).widthIn(max = w * 0.5f), Alignment.CenterStart) {
                        Text(req.title, style = overPicture, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    val mins = episode?.runtime ?: req.runtimeMinutes ?: (duration / 60).roundToInt()
                    val meta = (if (isEpisode) listOfNotNull("S${req.season}", "E${req.episode}", req.episodeTitle ?: episode?.name, longDate(episode?.airDate), if (mins > 0) "$mins minutes" else null)
                    else listOfNotNull(year, if (mins > 0) longTime(mins) else null)).joinToString(" • ")
                    Text(meta, style = overPicture, fontSize = 16.sp, lineHeight = 21.sp, fontWeight = FontWeight.Bold, maxLines = if (w < 600.dp) 2 else 1, overflow = TextOverflow.Ellipsis)
                    if (w >= 360.dp) FlowRow(Modifier.padding(top = 4.dp), Arrangement.spacedBy(8.dp), Arrangement.spacedBy(6.dp)) {
                        formatLabels(probe).forEach { Text(it, color = Color.White, fontSize = if (tv) 12.sp else 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(Color.Black.copy(alpha = 0.55f)).border(1.dp, Color.White.copy(alpha = 0.25f), RoundedCornerShape(6.dp)).padding(horizontal = if (tv) 8.dp else 10.dp, vertical = if (tv) 3.dp else 5.dp)) }
                    }
                }
                if (canCast.isNotEmpty()) BarButton(onClick = {
                    userActed()
                    castTo = true
                    if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) runCatching { askNotes.launch(android.Manifest.permission.POST_NOTIFICATIONS) }
                }) { MIcon(Icons.Default.Cast, 26.dp, "Cast to a TV") }
                if (canPip) BarButton(onClick = { enterPip() }) { MIcon(Icons.Default.PictureInPictureAlt, 26.dp, "Picture in picture") }
                BarButton(onClick = { nav.back() }) { Icon(Ion.close, 32.dp * ic, Color.White, label = "Close") }
            }

            // Centre: previous / play / next (the TV has them in the bottom row).
            if (!tv) Row(Modifier.align(Alignment.Center), Arrangement.spacedBy(if (w < 500.dp) 28.dp else 44.dp), Alignment.CenterVertically) {
                if (isEpisode) SideCircle(Ion.playSkipBack, if (chapters.isNotEmpty()) "Previous chapter" else "Back to the start", true) {
                    userActed(); poke()
                    val p = position.doubleValue
                    val i = chapterAt(p)
                    seekTo(if (i < 0) 0.0 else if (p - chapters[i].start > 3 || i == 0) chapters[i].start else chapters[i - 1].start)
                }
                Focusable(shape = CircleShape, feel = Haptics::tap, onClick = { userActed(); toggle(); poke() }) {
                    Box(Modifier.size(84.dp).background(dark.copy(alpha = 0.72f)), contentAlignment = Alignment.Center) { Icon(if (wantsPlay) Ion.pause else Ion.play, 40.dp, Color.White, if (wantsPlay) Modifier else Modifier.offset(x = 2.dp), label = if (wantsPlay) "Pause" else "Play") }
                }
                if (isEpisode) SideCircle(Ion.playSkipForward, if (next != null) "Next episode" else "Next chapter", next != null || chapters.isNotEmpty()) {
                    userActed(); poke()
                    if (next != null) playNext(false) else chapters.find { it.start > position.doubleValue + 1 }?.let { seekTo(it.start) }
                }
            }

            // Bottom: buttons (on TV, playing ones first), time, timeline.
            Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(bottomShade).then(edge).padding(top = 70.dp, bottom = 18.dp + bottomGap), Arrangement.spacedBy(2.dp)) {
                Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(if (w < 420.dp) 2.dp else 10.dp), Alignment.CenterVertically) {
                    // Moved out by the first button's padding, so its icon lines up with the timeline.
                    if (tv) Row(Modifier.offset(x = (-8).dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
                        BarButton(onClick = { skip(-10) }) { Icon(Ion.playBack, 24.dp * ic, Color.White, label = "Back 10 seconds") }
                        BarButton(onClick = { toggle() }, focus = pauseFocus) { Icon(if (wantsPlay) Ion.pause else Ion.play, 26.dp * ic, Color.White, label = if (wantsPlay) "Pause" else "Play") }
                        BarButton(onClick = { skip(30) }) { Icon(Ion.playForward, 24.dp * ic, Color.White, label = "Forward 30 seconds") }
                    }
                    Times(position, scrub, duration, w >= 640.dp)
                    Spacer(Modifier.weight(1f))
                    fun open(m: String) { userActed(); poke(); menu = if (menu == m) null else m }
                    if (tv && next != null) BarButton(onClick = { playNext(false) }) {
                        Row(Modifier.padding(horizontal = 2.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Icon(Ion.playSkipForward, 20.dp, Color.White); Text("Next episode", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold) }
                    }
                    if (chapters.isNotEmpty()) BarButton(menu == "chapters", { open("chapters") }) { Icon(Ion.list, 28.dp * ic, Color.White, label = "Chapters") }
                    if (audio.size > 1) BarButton(menu == "audio", { open("audio") }) { MIcon(Icons.Default.Audiotrack, 26.dp * ic, "Audio") }
                    if (subs.isNotEmpty()) BarButton(menu == "subtitles", { open("subtitles") }) { MIcon(if (subs.any { it.selected }) Icons.Default.Subtitles else Icons.Default.SubtitlesOff, 27.dp * ic, "Subtitles") }
                    BarButton(menu == "settings", { open("settings") }) { Icon(Ion.settings, 26.dp * ic, Color.White, label = "Settings") }
                }
                Timeline(position, scrub, duration, chapters, barFocus, pauseFocus, barFocused, { barFocused = it; if (!it) scrub = null }, thumbAt?.let { thumb(it) }, chapterAt,
                    onScrub = { userActed(); poke(); scrub = it }, onSeek = { scrub = null; seekTo(it) })
            }
        }

        note?.let { Text(it, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.align(Alignment.TopCenter).padding(24.dp).clip(RoundedCornerShape(8.dp)).background(dark.copy(alpha = 0.9f)).padding(horizontal = 16.dp, vertical = 10.dp)) }

        val corner = Modifier.align(Alignment.BottomEnd).then(edge).padding(bottom = (if (controls) if (tv) 104.dp else 120.dp else if (peek > 0) 72.dp else 40.dp) + bottomGap)
        val skipTo = segNow
        if (error == null && menu == null && !asking) {
            if (skipTo != null && !showUpNext && (!offerOver || controls)) Focusable(corner, shape = RoundedCornerShape(6.dp), enabled = !tv || controls, feel = Haptics::tap, onClick = { userActed(); seekTo(skipTo.second) }) {
                Row(Modifier.background(dark.copy(alpha = 0.85f)).border(1.dp, Color.White.copy(alpha = 0.7f), RoundedCornerShape(6.dp)).padding(horizontal = 18.dp, vertical = 11.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                    Text(skipTo.first, color = Color.White, fontSize = if (tv) 13.sp else 15.sp, fontWeight = FontWeight.ExtraBold)
                    Icon(Ion.playSkipForward, 16.dp * ic, Color.White)
                }
            }
            val n = next
            if (showUpNext && n != null) UpNextCard(
                corner, n, nextImage, w, short = h < 480.dp, if (playing && look.autoPlay) countdown else null, enabled = true,
                onPlay = { playNext(false) }, onHide = { upNextHidden = true }, focus = nextFocus,
            )
        }

        // Skipping with the controls hidden: just where you are, for a moment. Kept clear of the edge some TVs cut off.
        if (peek > 0 && !controls && error == null && !asking) Row(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.8f)))).then(edge).padding(top = 48.dp, bottom = if (tv) 32.dp else bottomGap),
            Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
        ) {
            val at = if (duration > 0) (position.doubleValue / duration).toFloat().coerceIn(0f, 1f) else 0f
            Text(clock(position.doubleValue), color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            Box(Modifier.weight(1f).height(16.dp).semantics { contentDescription = "Position" }.drawBehind {
                val line = 6.dp.toPx()
                val top = Offset(0f, (size.height - line) / 2)
                drawRoundRect(Color.White.copy(alpha = 0.35f), top, Size(size.width, line), CornerRadius(line / 2))
                drawRoundRect(C.brand, top, Size(size.width * at, line), CornerRadius(line / 2))
                val r = size.height / 2
                drawCircle(Color.White, r, Offset((size.width * at).coerceIn(r, size.width - r), r))
            })
            Text(if (duration > 0) clock(duration) else "--:--", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        }

        if (stats) Stats(Modifier.align(Alignment.TopEnd).windowInsetsPadding(WindowInsets.safeDrawing).padding(top = 70.dp, end = 16.dp), { stats = false }) {
            nerdRows()
        }

        menu?.let { m ->
            val chapterNow = remember(m) { chapterAt(position.doubleValue) }
            PlayerMenu(m, Modifier.align(Alignment.BottomEnd).then(if (tv) Modifier else Modifier.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal))).padding(end = 16.dp, bottom = minOf(100.dp + bottomGap, h * 0.25f)).widthIn(max = minOf(320.dp, w * 0.9f)), minOf(300.dp, h * 0.55f), menuFocus, { menu = null }) {
                val prefs = app.player
                fun <T> cycle(l: List<Pair<T, String>>, v: T) = l[(l.indexOfFirst { it.first == v } + 1) % l.size].first
                fun <T> name(l: List<Pair<T, String>>, v: T) = l.first { it.first == v }.second
                when (m) {
                    "settings" -> {
                        Hint("Press a setting to change it. Saved to your profile.")
                        PlayerItem("Stats for nerds: ${if (stats) "On" else "Off"}", first = true) { stats = !stats; menu = null }
                        if (isEpisode) PlayerItem("Auto-play next episode: ${if (look.autoPlay) "On" else "Off"}") { prefs.set(look.copy(autoPlay = !look.autoPlay)) }
                        PlayerItem("Subtitle size: ${name(SUB_SIZES, look.subSize)}") { prefs.set(look.copy(subSize = cycle(SUB_SIZES, look.subSize))) }
                        PlayerItem("Subtitle colour: ${name(SUB_COLORS, look.subColor)}") { prefs.set(look.copy(subColor = cycle(SUB_COLORS, look.subColor))) }
                        PlayerItem("Subtitle style: ${name(SUB_LOOKS, look.subLook)}") { prefs.set(look.copy(subLook = cycle(SUB_LOOKS, look.subLook))) }
                        PlayerItem("Subtitle position: ${name(SUB_POSITIONS, look.subPos)}") { prefs.set(look.copy(subPos = cycle(SUB_POSITIONS, look.subPos))) }
                        if (tv) PlayerItem("Match frame rate: ${if (look.matchFps) "On" else "Off"}") { prefs.set(look.copy(matchFps = !look.matchFps)) }
                    }
                    "chapters" -> chapters.forEachIndexed { i, c -> PlayerItem("${clock(c.start)}   ${c.title.ifEmpty { "Chapter ${i + 1}" }}", i == chapterNow, i == chapterNow.coerceAtLeast(0)) { menu = null; seekTo(c.start) } }
                    "audio" -> audio.forEachIndexed { i, t -> PlayerItem(t.label(MC.TRACK_TYPE_AUDIO) + if (t.playable) "" else " (not supported here)", t.selected, t.selected || (i == 0 && audio.none { it.selected })) { if (t.playable) pick(MC.TRACK_TYPE_AUDIO, t) } }
                    else -> {
                        val none = subs.none { it.selected }
                        PlayerItem("Off", none, none) { pick(MC.TRACK_TYPE_TEXT, null) }
                        subs.forEach { t -> PlayerItem(t.label(MC.TRACK_TYPE_TEXT), t.selected, t.selected) { pick(MC.TRACK_TYPE_TEXT, t) } }
                    }
                }
            }
        }

        val after = next
        if (asking && after != null) StillWatching(req.title, after, onYes = { userActed(); playNext(false) }, onNo = { nav.back() })

        error?.let { msg ->
            Centered(Modifier.background(dark.copy(alpha = 0.92f))) {
                Icon(Ion.warningOutline, 40.dp, C.danger)
                Text("Playback stopped", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold)
                Text(msg, color = C.text, fontSize = 14.sp, lineHeight = 20.sp, textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = 560.dp))
                Text(stream.fileName, color = C.textMuted, fontSize = 12.sp, textAlign = TextAlign.Center)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    ActionButton("Try another release", primary = true, initial = true) { another(brokenAt()) }
                    ActionButton("Try again") { error = null; player.prepare(); player.play() }
                    if (app.profile.value?.kids == null) ActionButton("Choose release") { nav.swap(Screen.Releases(req.copy(startAt = position.doubleValue, release = null, chosen = false))) }
                    ActionButton("Go back") { nav.back() }
                }
            }
        }
    }
}

private fun longTime(m: Int): String {
    val h = m / 60
    val r = m % 60
    return listOf(if (h > 0) "$h hour${if (h > 1) "s" else ""}" else "", if (r > 0) "$r minute${if (r > 1) "s" else ""}" else "").filter { it.isNotEmpty() }.joinToString(" ")
}

@Composable
internal fun MIcon(icon: ImageVector, size: Dp, label: String?) = androidx.compose.material3.Icon(icon, label, Modifier.size(size), tint = Color.White)

/** A player button: TV focus is a soft highlight with a brand outline; an open menu underlines it. */
@Composable
private fun BarButton(on: Boolean = false, onClick: () -> Unit, focus: FocusRequester? = null, content: @Composable () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val tv = LocalTv.current
    val haptics = rememberHaptics()
    val shape = RoundedCornerShape(8.dp)
    Box(
        (if (focus != null) Modifier.focusRequester(focus) else Modifier).onFocusChanged { focused = it.isFocused }.clip(shape).clickable { haptics.tap(); onClick() }
            .then(if (tv && focused) Modifier.background(Color.White.copy(alpha = 0.18f)).border(2.dp, C.brand, shape) else Modifier)
            .then(if (on) Modifier.drawBehind { drawRect(C.brand, Offset(0f, size.height - 2.dp.toPx()), Size(size.width, 2.dp.toPx())) } else Modifier)
            .padding(8.dp),
        contentAlignment = Alignment.Center,
    ) { content() }
}

@Composable
private fun SideCircle(icon: String, label: String, enabled: Boolean, onClick: () -> Unit) = Focusable(Modifier.alpha(if (enabled) 1f else 0.35f), shape = CircleShape, enabled = enabled, feel = Haptics::tap, onClick = onClick) {
    Box(Modifier.size(64.dp).background(dark.copy(alpha = 0.62f)), contentAlignment = Alignment.Center) { Icon(icon, 26.dp, Color.White, label = label) }
}

@Composable
private fun Times(position: MutableDoubleState, scrub: Double?, duration: Double, ends: Boolean) {
    val tv = LocalTv.current
    val shown = scrub ?: position.value
    Text("${clock(shown)} / ${if (duration > 0) clock(duration) else "--:--"}", fontSize = 16.sp, fontWeight = FontWeight.Bold, style = overPicture.copy(fontFeatureSettings = "tnum"), maxLines = 1)
    if (ends && duration > 0) Text("Ends " + LocalTime.now().plusSeconds((duration - shown).toLong().coerceAtLeast(0)).format(DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH)).lowercase(), style = overPicture, fontSize = 16.sp, fontWeight = FontWeight.Bold, maxLines = 1)
}

/** The seek bar: drag or tap anywhere along it on touch; the remote moves a preview point (see onKey). */
@Composable
private fun Timeline(
    position: MutableDoubleState, scrub: Double?, duration: Double, chapters: List<Chapter>, focus: FocusRequester, above: FocusRequester, focused: Boolean, onFocus: (Boolean) -> Unit,
    thumb: ImageRequest?, chapterAt: (Double) -> Int, onScrub: (Double) -> Unit, onSeek: (Double) -> Unit,
) {
    val tv = LocalTv.current
    val haptics = rememberHaptics()
    val chapterNow by rememberUpdatedState(chapterAt)
    val active = scrub != null || (tv && focused)
    val at = if (duration > 0) ((scrub ?: position.value) / duration).toFloat().coerceIn(0f, 1f) else 0f
    BoxWithConstraints(
        Modifier.fillMaxWidth().height(36.dp)
            .then(if (tv) Modifier.focusRequester(focus).focusProperties { up = above }.onFocusChanged { onFocus(it.isFocused) }.focusable() else Modifier.pointerInput(duration) {
                awaitEachGesture {
                    val down = awaitFirstDown()
                    if (duration <= 0) return@awaitEachGesture
                    fun time(x: Float) = (x / size.width).coerceIn(0f, 1f) * duration
                    var t = time(down.position.x)
                    var chapter = chapterNow(t)
                    down.consume()
                    onScrub(t)
                    while (true) {
                        val c = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                        t = time(c.position.x)
                        c.consume()
                        if (!c.pressed) break
                        // Each chapter's start can be felt on the way past.
                        chapterNow(t).let { if (it != chapter) { chapter = it; haptics.tick() } }
                        onScrub(t)
                    }
                    onSeek(t)
                }
            }),
        contentAlignment = Alignment.CenterStart,
    ) {
        val full = maxWidth
        Box(Modifier.fillMaxWidth().height(if (active) 8.dp else 6.dp).clip(RoundedCornerShape(4.dp)).drawBehind {
            drawRoundRect(Color.White.copy(alpha = 0.28f), cornerRadius = CornerRadius(size.height / 2))
            drawRect(C.brand, size = Size(size.width * at, size.height))
            if (duration > 0) chapters.drop(1).forEach { c -> drawRect(Color.Black.copy(alpha = 0.75f), Offset((c.start / duration).toFloat() * size.width - 1.dp.toPx(), 0f), Size(2.dp.toPx(), size.height)) }
        })
        val knob = if (active) 26.dp else 20.dp
        Box(Modifier.offset(x = full * at - knob / 2).size(knob).clip(CircleShape).background(Color.White))
        if (scrub != null) {
            val wide = if (thumb != null) 176.dp else 76.dp
            Column(
                Modifier.offset(x = (full * at - wide / 2).coerceIn(0.dp, maxOf(0.dp, full - wide))).wrapContentHeight(Alignment.Bottom, unbounded = true).offset(y = if (thumb != null) (-78).dp else (-32).dp)
                    .width(wide).clip(RoundedCornerShape(8.dp)).background(C.surface).padding(4.dp),
                Arrangement.spacedBy(4.dp), Alignment.CenterHorizontally,
            ) {
                if (thumb != null) AsyncImage(thumb, null, Modifier.size(168.dp, 94.dp).clip(RoundedCornerShape(6.dp)).background(Color.Black), contentScale = ContentScale.Crop)
                val i = chapterAt(scrub)
                Text(clock(scrub) + if (thumb != null && i >= 0) "  ${chapters[i].title}" else "", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/** The card the player's buttons open, bottom right. */
@Composable
private fun PlayerMenu(kind: String, modifier: Modifier, max: Dp, focus: FocusRequester, onClose: () -> Unit, items: @Composable ColumnScope.() -> Unit) {
    val title = when (kind) { "audio" -> "Audio"; "settings" -> "Player settings"; "chapters" -> "Chapters"; else -> "Subtitles" }
    Column(modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(C.surface).border(1.dp, C.border, RoundedCornerShape(14.dp)).pointerInput(Unit) { detectTapGestures {} }.padding(14.dp), Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(title, color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
            if (!LocalTv.current) Focusable(shape = CircleShape, onClick = onClose) { Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) { Icon(Ion.close, 20.dp, C.textSecondary, label = "Close") } }
        }
        CompositionLocalProvider(LocalMenuFocus provides focus) {
            // Focus stays in here until the menu closes.
            Column(Modifier.heightIn(max = max).focusProperties { onExit = { cancelFocusChange() } }.focusGroup().verticalScroll(rememberScrollState()), content = items)
        }
    }
}

private val LocalMenuFocus = staticCompositionLocalOf { FocusRequester() }

@Composable
private fun Hint(text: String) = Text(text, color = C.textMuted, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.padding(bottom = 6.dp))

@Composable
private fun PlayerItem(label: String, on: Boolean = false, first: Boolean = false, onClick: () -> Unit) {
    Focusable(Modifier.fillMaxWidth(), zoom = 1f, focusRequester = if (first) LocalMenuFocus.current else null, feel = Haptics::tap, onClick = onClick) { focused ->
        Row(Modifier.fillMaxWidth().background(if (focused) Color.White.copy(alpha = 0.18f) else if (on) C.surfaceAlt else Color.Transparent).padding(10.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
            Text(label, color = if (on || focused) Color.White else C.textSecondary, fontSize = 14.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal, maxLines = 2, modifier = Modifier.weight(1f))
            if (on) Icon(Ion.checkmark, 18.dp, C.brand)
        }
    }
}

@Composable
private fun Stats(modifier: Modifier, onClose: () -> Unit, rows: () -> List<Pair<String, String>>) {
    var now by remember { mutableStateOf(rows()) }
    val read by rememberUpdatedState(rows)
    LaunchedEffect(Unit) { while (true) { now = read(); delay(1000) } }
    // Side by side where there's room: a TV's remote can't scroll this.
    val two = LocalConfiguration.current.screenWidthDp >= 760
    Column(modifier.width(if (two) 720.dp else 360.dp).clip(RoundedCornerShape(12.dp)).background(dark.copy(alpha = 0.94f)).border(1.dp, C.border, RoundedCornerShape(12.dp)).padding(14.dp), Arrangement.spacedBy(3.dp)) {
        Row(Modifier.padding(bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Stats for nerds", color = C.text, fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.weight(1f))
            if (!LocalTv.current) Focusable(shape = CircleShape, onClick = onClose) { Icon(Ion.close, 18.dp, C.textSecondary, label = "Close") }
        }
        Row(Modifier.verticalScroll(rememberScrollState()), Arrangement.spacedBy(24.dp)) {
            statColumns(now, two).forEach { groups ->
                Column(Modifier.weight(1f), Arrangement.spacedBy(12.dp)) {
                    groups.forEach { g ->
                        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(g.name.uppercase(), color = C.brand, fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 0.5.sp)
                            g.rows.forEach { (k, v) ->
                                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Text(k, color = C.textSecondary, fontSize = 12.sp, lineHeight = 15.sp, modifier = Modifier.width(104.dp))
                                    Text(v, color = Color.White, fontSize = 12.sp, lineHeight = 15.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(UnstableApi::class)
private fun statRows(
    player: ExoPlayer, watch: StreamWatch, dolby: DolbyVision.Use, stream: StreamReady, probe: Probe?, audio: Track?, sub: Track?, chapters: List<Chapter>, chapter: Int, position: Double, duration: Double, segs: Segments, fps: Float, display: android.view.Display?, screen: android.graphics.Point,
): List<Pair<String, String>> {
    fun line(vararg s: String?) = s.filterNot { it.isNullOrEmpty() }.joinToString(" · ").ifEmpty { "?" }
    val v = player.videoFormat
    val a = player.audioFormat
    val hdr = when (v?.colorInfo?.colorTransfer) { MC.COLOR_TRANSFER_ST2084 -> "HDR10 / PQ"; MC.COLOR_TRANSFER_HLG -> "HLG"; else -> "SDR" }
    val counters = player.videoDecoderCounters
    fun inFile(type: Int) = player.currentTracks.groups.filter { it.type == type }.sumOf { it.length }
    return listOfNotNull(
        "File" to stream.fileName,
        "Size" to if (stream.size > 0) "%.1f GB".format(stream.size / 1e9) else "?",
        stream.fileName.substringAfterLast('.', "").takeIf { it.length in 2..4 }?.let { "Container" to it.uppercase() },
        probe?.video?.let { "Video" to line(videoCodec(it.codec), if (it.width > 0) "${it.width}×${it.height}" else null) },
        probe?.bitrate?.takeIf { it > 0 }?.let { "Bit rate" to "%.1f Mbit/s".format(it / 1e6) },
        "Tracks" to "${inFile(MC.TRACK_TYPE_AUDIO)} audio · ${inFile(MC.TRACK_TYPE_TEXT)} subtitles",
        "Delivery" to if (stream.local != null) "Downloaded to this device" else if (stream.convert) "Converted by the server to fit this account" else "Direct play (this device decodes the file)",
        "Audio" to (audio?.label(MC.TRACK_TYPE_AUDIO) ?: "None"),
        "Subtitles" to (sub?.label(MC.TRACK_TYPE_TEXT) ?: "Off"),
        "Buffered ahead" to "%.1f s".format(player.totalBufferedDuration / 1000.0),
        counters?.let { it.ensureUpdated(); "Dropped frames" to "${it.droppedBufferCount} / ${it.droppedBufferCount + it.renderedOutputBufferCount}" },
        "Decoding" to line(v?.sampleMimeType?.removePrefix("video/"), v?.codecs, v?.let { "${it.width}×${it.height}" }, if (fps > 0) "%.3f fps".format(fps) else null, hdr),
        dolby.line(v)?.let { "Dolby Vision" to it },
        v?.colorInfo?.let { c -> "Colour" to line(when (c.colorSpace) { MC.COLOR_SPACE_BT2020 -> "BT.2020"; MC.COLOR_SPACE_BT709 -> "BT.709"; MC.COLOR_SPACE_BT601 -> "BT.601"; else -> null }, c.lumaBitdepth.takeIf { it > 0 }?.let { "$it-bit" }, when (c.colorRange) { MC.COLOR_RANGE_LIMITED -> "limited range"; MC.COLOR_RANGE_FULL -> "full range"; else -> null }) }?.takeIf { it.second != "?" },
        "Audio out" to line(watch.sound(a), a?.sampleRate?.takeIf { it > 0 }?.let { "${it / 1000.0} kHz" }),
        watch.passthrough(a)?.let { "Passthrough" to it },
        display?.let { "Display" to "${screen.x}×${screen.y} @ %.2f Hz".format(it.mode.refreshRate) },
        if (chapters.isNotEmpty()) "Chapters" to "${chapters.size}" + (chapters.getOrNull(chapter)?.let { " (in ${it.title})" } ?: "") else null,
        "Position" to "${clock(position)} / ${clock(duration)}",
        if (duration > position) "Ends at" to java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(java.util.Date(System.currentTimeMillis() + ((duration - position) * 1000).toLong())) else null,
        player.playbackParameters.speed.takeIf { it != 1f }?.let { "Speed" to "$it×" },
        "Skip intro" to (segs.intro?.let { "${clock(it.start)}–${it.end?.let { e -> clock(e) } ?: "end"} (${segs.source ?: "?"})" } ?: "not known for this one"),
        stream.release?.let { "Release" to it.title },
    )
}
