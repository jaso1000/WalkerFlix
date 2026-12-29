package com.walkerflix.app.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import coil3.compose.AsyncImage
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.DOWNLOAD_RATE
import com.walkerflix.app.data.Dl
import com.walkerflix.app.data.Download
import com.walkerflix.app.data.Img
import com.walkerflix.app.data.PlayRequest
import com.walkerflix.app.data.WatchState
import com.walkerflix.app.data.timeLeft
import kotlinx.coroutines.launch

/** What to download, with each one's picture. */
internal typealias Wanted = List<Pair<PlayRequest, String?>>

/** How one is getting on. */
internal fun downloadText(d: Download, hold: String? = null): String = when (d.state) {
    Dl.READY -> gigabytes(d.size.toDouble())
    Dl.GOING -> hold ?: "Downloading · ${d.percent}%"
    Dl.FINDING -> "Finding a release…"
    Dl.PAUSED -> "Paused" + if (d.done > 0) " · ${d.percent}%" else ""
    Dl.FAILED -> d.note ?: "Didn’t work"
    else -> hold ?: if (d.done > 0) "Waiting its turn · ${d.percent}%" else "Waiting its turn"
}
internal fun downloadTint(d: Download?): Color = when (d?.state) { null, Dl.PAUSED -> C.textSecondary; Dl.READY -> C.success; Dl.FAILED -> C.danger; else -> C.brand }

/** Starts downloads, asking once to show how they're going in the notifications. */
@Composable
internal fun rememberDownloader(app: AppState): (Wanted, Int) -> Unit {
    val ctx = LocalContext.current
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    return { items, quality ->
        app.downloads.add(items, quality)
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) runCatching { ask.launch(Manifest.permission.POST_NOTIFICATIONS) }
    }
}

/** How a movie's or a season's downloads are going, short enough for a small button, and its colour. */
internal fun downloadShort(l: List<Download>): Pair<String, Color?> {
    val ready = l.count { it.state == Dl.READY }
    val now = l.find { it.state == Dl.GOING }
    return when {
        l.isEmpty() -> "Download" to null
        ready == l.size -> (if (l[0].season != null) "$ready saved" else "Saved") to C.success
        l.any { it.active } -> (if (l.size > 1) "$ready of ${l.size}" else if (now != null) "${now.percent}%" else if (l[0].state == Dl.FINDING) "Finding…" else "Waiting") to C.brand
        l.any { it.state == Dl.FAILED } -> "Failed" to C.danger
        else -> "Paused" to C.textSecondary
    }
}

/** Picks a quality, with how much space it can take. */
@Composable
internal fun DownloadQuality(app: AppState, items: Wanted, close: () -> Unit, start: (Wanted, Int) -> Unit) {
    val minutes = items.sumOf { it.first.runtimeMinutes ?: if (it.first.type == "movie") 115 else 45 }
    Menu(if (items.size == 1) "Download" else "Download ${items.size} episodes", close) {
        DOWNLOAD_RATE.forEach { (h, mbps) -> MenuItem("${h}p", "Up to ${gigabytes(minutes * 60.0 * mbps * 125_000)}", icon = Ion.downloadOutline) { close(); start(items, h) } }
        Text("${gigabytes(app.downloads.free.toDouble())} free on this phone" + if (app.downloads.wifiOnly.collectAsState().value) ". Downloads wait for Wi-Fi." else "", color = C.textMuted, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp))
    }
}

/** What you can do with one that's here or on its way. */
@Composable
internal fun DownloadMenu(app: AppState, d: Download, close: () -> Unit, play: (() -> Unit)? = null) {
    val watched = app.watch.state.collectAsState().value.progress[d.key]?.watched == true
    Menu(d.title + (d.season?.let { " · S$it E${d.episode}" } ?: ""), close) {
        Text(listOfNotNull(downloadText(d), "${d.quality}p").joinToString(" · "), color = C.textSecondary, fontSize = 13.sp, lineHeight = 18.sp, modifier = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 12.dp))
        if (d.state == Dl.READY && play != null) MenuItem("Play", icon = Ion.play) { close(); play() }
        if (d.state == Dl.READY) MenuItem(if (watched) "Mark unwatched" else "Mark watched", icon = if (watched) Ion.eyeOutline else Ion.eye, feel = if (watched) Haptics::tap else Haptics::done) { app.watch.markWatched(d.request.progressBase, !watched); close() }
        if (d.active) MenuItem("Pause", icon = Ion.pause) { app.downloads.pause(listOf(d.id)); close() }
        if (d.state == Dl.PAUSED) MenuItem("Carry on", icon = Ion.play) { app.downloads.start(listOf(d.id)); close() }
        if (d.state == Dl.FAILED) MenuItem("Try again", icon = Ion.refresh) { app.downloads.start(listOf(d.id)); close() }
        MenuItem("Delete download", icon = Ion.trashOutline, danger = true) { app.downloads.remove(listOf(d.id)); close() }
    }
}

private fun resume(d: Download, w: WatchState): PlayRequest = d.request.copy(startAt = w.progress[d.key]?.takeIf { !it.watched }?.position ?: 0.0)

/** Everything this profile has on this phone. Works with no connection. */
@Composable
fun DownloadsScreen(app: AppState, nav: Nav) {
    val all by app.downloads.list.collectAsState()
    val hold by app.downloads.hold.collectAsState()
    val offline by app.offline.collectAsState()
    val wifi by app.downloads.wifiOnly.collectAsState()
    val watch by app.watch.state.collectAsState()
    val profiles by app.profiles.collectAsState()
    val profile = app.profile.collectAsState().value?.id
    var menu by remember { mutableStateOf<String?>(null) }
    var clearing by remember { mutableStateOf<Pair<String, List<Download>>?>(null) }
    var looking by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val mine = all.filter { app.downloads.isMine(it, profile) }
    val strays = app.downloads.strays(all, profiles)
    val seen = mine.filter { it.state == Dl.READY && watch.progress[it.key]?.watched == true }
    val play = { d: Download -> nav.go(Screen.Player(resume(d, watch))) }

    Page("Downloads", if (nav.stack.size > 1) ({ nav.back() }) else null, Ion.downloadOutline, C.green) {
        Body {
            if (offline) CardBlock {
                ListRow("No connection to your server", if (looking) "Looking for it…" else "These still play. What you watch is synced when you’re back.", icon = Ion.cloudOfflineOutline, tint = C.accent, value = "Retry", divider = false) {
                    if (!looking) { looking = true; scope.launch { runCatching { app.reconnect() }; looking = false } }
                }
            }
            if (mine.isEmpty()) Hint("Nothing here yet. Open a movie or a season and choose Download, and you can watch it on this phone without internet.")
            else Hint(listOfNotNull("${gigabytes(all.sumOf { if (it.state == Dl.READY) it.size else it.done }.toDouble())} used", "${gigabytes(app.downloads.free.toDouble())} free", if (mine.any { it.active }) hold else null).joinToString(" · "))
            mine.groupBy { it.type to it.tmdbId }.values.sortedByDescending { l -> l.maxOf { it.addedAt } }.forEach { l ->
                if (l[0].type == "tv") GroupLabel(l[0].title.uppercase())
                CardBlock { l.sortedBy { (it.season ?: 0) * 10_000 + (it.episode ?: 0) }.forEachIndexed { i, d ->
                    if (i > 0) Hairline()
                    DownloadRow(app, d, watch, hold, { menu = d.id }) { if (d.state == Dl.READY) play(d) else menu = d.id }
                } }
            }
            GroupLabel("OPTIONS")
            CardBlock {
                ListRow("Only on Wi-Fi", "Downloads wait instead of using mobile data", icon = Ion.wifi, tint = C.brand, toggle = wifi, divider = false) { app.downloads.setWifiOnly(!wifi) }
                if (seen.isNotEmpty()) ListRow("Delete watched", "${seen.size} watched, ${gigabytes(seen.sumOf { it.size }.toDouble())}", icon = Ion.trashOutline, tint = C.danger) { clearing = "Delete what you’ve watched?" to seen }
                if (strays.isNotEmpty()) ListRow("Downloads from another sign-in", "${gigabytes(strays.sumOf { maxOf(it.size, it.done) }.toDouble())} that nobody here can see", icon = Ion.trashOutline, tint = C.danger) { clearing = "Delete another sign-in’s downloads?" to strays }
            }
        }
    }
    menu?.let { id -> mine.find { it.id == id }?.let { d -> DownloadMenu(app, d, { menu = null }) { play(d) } } }
    clearing?.let { (title, l) -> Confirm(title, "${l.size} ${if (l.size == 1) "download" else "downloads"}, ${gigabytes(l.sumOf { maxOf(it.size, it.done) }.toDouble())}. This only removes them from this phone.", "Delete", { clearing = null }) { app.downloads.remove(l.map { it.id }) } }
}

@Composable
private fun DownloadRow(app: AppState, d: Download, watch: WatchState, hold: String?, onMenu: () -> Unit, onClick: () -> Unit) {
    val p = watch.progress[d.key]
    val ready = d.state == Dl.READY
    val picture = remember(d.id, d.state) { app.downloads.still(d).takeIf { it.exists() } ?: app.downloads.poster(d).takeIf { it.exists() } ?: d.still ?: Img.any(d.poster) }
    Focusable(Modifier.fillMaxWidth(), zoom = 1f, shape = RoundedCornerShape(0.dp), onLongClick = onMenu, onClick = onClick) {
        Row(Modifier.fillMaxWidth().padding(10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            Focusable(Modifier.width(104.dp).height(59.dp), shape = RoundedCornerShape(8.dp), zoom = 1f, onLongClick = onMenu, onClick = onClick) { Box(Modifier.fillMaxSize().background(C.surfaceAlt)) {
                AsyncImage(picture, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                if (ready) Box(Modifier.align(Alignment.Center).size(26.dp).background(Color.Black.copy(alpha = 0.55f), CircleShape), contentAlignment = Alignment.Center) { Icon(Ion.play, 13.dp, Color.White, label = "Play ${d.episodeTitle ?: d.title}") }
                if (ready && p != null && !p.watched && p.duration > 0) ProgressLine((p.position / p.duration).toFloat(), Modifier.align(Alignment.BottomStart))
                else if (!ready && d.done > 0) ProgressLine(d.percent / 100f, Modifier.align(Alignment.BottomStart), C.success)
            } }
            Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
                Text(if (d.season != null) "S${d.season} E${d.episode} · ${d.episodeTitle ?: "Episode ${d.episode}"}" else d.title, color = C.text, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(listOfNotNull(downloadText(d, hold), if (!ready) null else if (p?.watched == true) "Watched" else if (p != null && p.position > 0) timeLeft(p).ifEmpty { null } else null).joinToString(" · "), color = if (ready) C.textSecondary else downloadTint(d), fontSize = 12.sp, lineHeight = 16.sp)
            }
            Focusable(shape = CircleShape, onClick = onMenu) { Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) { Icon(Ion.ellipsisVertical, 20.dp, C.textSecondary, label = "Download options") } }
        }
    }
}
