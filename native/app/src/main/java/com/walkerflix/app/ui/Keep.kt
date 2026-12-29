package com.walkerflix.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.KeepAll
import com.walkerflix.app.data.KeepFor
import com.walkerflix.app.data.KeptItem
import com.walkerflix.app.data.PlayRequest
import com.walkerflix.app.data.KeepInfo
import com.walkerflix.app.data.KeptTitle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.util.Locale

// Keep on server: a title's button and menu, and Settings > Kept on Server. The same choices and words
// as the web app (src/lib/keep.ts, src/components/KeepMenu.tsx).
private val QUALITY = listOf(Triple(1080, "1080p", "About 2–4 GB an hour"), Triple(720, "720p", "About 1–2 GB an hour"), Triple(2160, "4K", "About 8–12 GB an hour"))

private const val GB = 1024.0 * 1024 * 1024
internal fun gigabytes(b: Double): String = when {
    b >= 1024 * GB -> String.format(Locale.ENGLISH, "%.1f TB", b / GB / 1024)
    b >= GB -> String.format(Locale.ENGLISH, "%.1f GB", b / GB)
    else -> "${Math.round(b / GB * 1024)} MB"
}

/** How a film or one episode is getting on. */
internal fun itemText(i: KeptItem): String = when {
    i.now != null -> if (i.now.step == "copying") "Saving it · ${i.now.percent}%" else "Finding it…"
    i.state == "soon" -> "Saves when it comes out"
    i.state == "ready" -> listOfNotNull("Saved · ${gigabytes(i.size.toDouble())}", i.reason).joinToString("\n")
    i.reason != null -> "${i.reason}. ${if (i.stopped) "Choose another." else "It keeps trying."}"
    else -> "Waiting its turn"
}

/** How one title is getting on. */
internal fun keepText(t: KeptTitle): String {
    val going = t.items.find { it.now != null }
    if (going != null) {
        val what = if (going.season != null) "S${going.season} E${going.episode}" else "it"
        return if (going.now!!.step == "copying") "Saving $what · ${going.now.percent}%" else "Finding $what…"
    }
    val stuck = t.items.find { it.reason != null }
    if (t.type == "movie") return t.items.firstOrNull()?.let { itemText(it) } ?: "Waiting its turn"
    val parts = listOfNotNull("${t.ready} of ${t.ready + t.waiting} saved", if (t.size > 0) gigabytes(t.size.toDouble()) else null, if (t.soon > 0) "${t.soon} still to come" else null).joinToString(" · ")
    return if (stuck != null) "$parts\nS${stuck.season} E${stuck.episode}: ${stuck.reason}" else parts
}
/** For TV's row of buttons. */
internal class Keeping(val info: KeepInfo?, val reload: () -> Unit)

/** One title's state, kept up to date while something is being fetched. Null from a server without it. */
@Composable
internal fun rememberKeep(app: AppState, key: String): Keeping {
    var info by remember(key) { mutableStateOf<KeepInfo?>(null) }
    var turn by remember { mutableIntStateOf(0) }
    LaunchedEffect(key, turn) {
        while (true) {
            runCatching { app.server.keep(key) }.onSuccess { info = it }
            if ((info?.title?.waiting ?: 0) == 0) break
            delay(4000)
        }
    }
    return Keeping(info) { turn++ }
}

@Composable
internal fun KeepMenu(app: AppState, nav: Nav, info: KeepInfo, key: String, title: String, year: Int?, poster: String?, season: Int?, /** Just this one of its episodes. */ episode: Int? = null, close: () -> Unit, changed: () -> Unit) {
    var page by remember { mutableStateOf("main") }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val t = info.title
    val now = t ?: KeptTitle(key, key.substringBefore(':'), 0, title)
    fun run(go: suspend () -> Unit) { scope.launch { try { go(); changed(); close() } catch (e: Exception) { error = e.message ?: "Something went wrong" } } }
    fun save(k: KeptTitle) = run { app.server.saveKeep(k.copy(title = title), year, poster) }
    // Nothing to pick from until the server has somewhere to put it.
    if (info.driveReady == false) return Menu(null, close) {
        Text("No media folder yet", color = C.text, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(start = 14.dp, end = 14.dp, top = 12.dp))
        Text("The server can’t write to your media folder. Add it to docker-compose.yml first: the README says how, under Keeping things on the server.", color = C.textSecondary, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.padding(14.dp))
        if (LocalTv.current) MenuItem("OK", onClick = close)
    }
    // Choosing one yourself: for the film, the season showing, or the episode.
    val part = KeepFor(key, title, year, poster, season.takeIf { now.type == "tv" }, episode)
    val automatic = { run { app.server.chooseKeep(part) } }
    val mine = t?.items.orEmpty().filter { now.type == "movie" || (it.season == season && (episode == null || it.episode == episode)) }
    val one = if (now.type == "tv" && episode == null) null else mine.firstOrNull()
    val choose = @Composable { label: String, detail: String ->
        MenuItem(label, detail, icon = Ion.list) { close(); nav.go(Screen.Releases(PlayRequest(now.type, key.substringAfter(':').toInt(), title, season = part.season, episode = episode), part)) }
    }
    val which = one?.release?.let { "Now: $it" } ?: "Pick exactly which one is saved"
    val scope2 = if (episode == null) null else season
    val quality = QUALITY.find { it.first == now.quality } ?: QUALITY[0]
    androidx.compose.runtime.key(page) {
        Menu(when (page) { "quality" -> "Quality to keep"; "stop" -> "Stop keeping $title${if (episode == null) "" else " S$season E$episode"}?"; else -> if (episode == null) title else "$title S$season E$episode" }, close) {
            error?.let { Text(it, color = C.danger, fontSize = 13.sp, lineHeight = 18.sp, modifier = Modifier.padding(14.dp)) }
            when (page) {
                "quality" -> QUALITY.forEach { (h, l, d) -> MenuItem(l, d, selected = h == now.quality) { save(now.copy(quality = h)) } }
                "stop" -> {
                    MenuItem("Leave the files on the drive", "WalkerFlix goes back to streaming it") { run { app.server.dropKeep(key, season = scope2, episode = episode) } }
                    MenuItem("Delete the files too", "Only ones WalkerFlix saved", danger = true) { run { app.server.dropKeep(key, files = true, season = scope2, episode = episode) } }
                }
                else -> {
                    if (one != null) Text(itemText(one), color = C.textSecondary, fontSize = 13.sp, lineHeight = 18.sp, modifier = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 12.dp))
                    if (mine.any { it.stopped }) MenuItem("Let WalkerFlix choose", "The one you chose didn’t work", icon = Ion.sparkles) { automatic() }
                    if (episode != null) {
                        if (one == null) MenuItem("Keep this episode", "Saves it in ${quality.second}", icon = Ion.serverOutline) { automatic() }
                        if (one?.state != "soon") choose(if (one == null) "Choose a release to keep" else "Choose a different release", which)
                        if (one?.state == "waiting") MenuItem("Try again now", "Looks for it again", icon = Ion.refresh) { run { app.server.retryKeep(key) } }
                        // One kept with its season is let go with its season.
                        if ("$season:$episode" in now.episodes) MenuItem("Stop keeping it", icon = Ion.trashOutline, danger = true, chevron = true) { page = "stop" }
                        return@Menu
                    }
                    if (now.type == "movie") {
                        if (t == null) MenuItem("Keep this movie", "Saves it in ${quality.second}", icon = Ion.serverOutline) { save(now) }
                        choose(if (t == null) "Choose a release to keep" else "Choose a different release", which)
                    }
                    else {
                        val name = if (season == 0) "Specials" else "Season $season"
                        if (season != null && !(now.all && season > 0)) {
                            if (season in now.seasons) MenuItem("Stop keeping $name", "The files stay on the drive", icon = Ion.closeCircle) { run { app.server.dropKeep(key, season = season) } }
                            else MenuItem("Keep $name", "Every episode, including ones that aren’t out yet", icon = Ion.serverOutline) { save(now.copy(seasons = now.seasons + season)) }
                        }
                        if (season != null) choose("Choose a release for $name", "One release with the whole season in it")
                        if (!now.all) MenuItem("Keep the whole show", "Every season, and new ones as they come out", icon = Ion.albumsOutline) { save(now.copy(all = true)) }
                        if (!now.all && now.from == null) MenuItem("Keep new episodes", "Only what comes out from today on", icon = Ion.calendarOutline) { save(now.copy(from = LocalDate.now().toString())) }
                    }
                    if (t != null) {
                        MenuItem("Quality", "${quality.second}. Changes what’s fetched from now on.", icon = Ion.film, chevron = true) { page = "quality" }
                        if (t.waiting > 0) MenuItem("Try again now", "Looks for everything that isn’t here yet", icon = Ion.refresh) { run { app.server.retryKeep(key) } }
                        MenuItem("Stop keeping it", icon = Ion.trashOutline, danger = true, chevron = true) { page = "stop" }
                    }
                }
            }
        }
    }
}

/** Settings > Kept on Server. */
@Composable
internal fun KeptPage(app: AppState, nav: Nav, back: () -> Unit) {
    var all by remember { mutableStateOf<KeepAll?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { while (true) { try { all = app.server.kept(); error = null } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message }; delay(5000) } }
    Page("Kept on Server", back) {
        Body {
            Hint("Shows and movies saved to your drive, next to the ones from Sonarr and Radarr. Playing them doesn’t use Usenet. To add one, open its page and choose Keep on server.")
            error?.let { Hint(it, C.danger) }
            val a = all
            if (a == null) { if (error == null) CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally), color = C.brand) }
            else {
                if (!a.ready.movie || !a.ready.tv) Hint("The server can’t write to your ${if (!a.ready.movie && !a.ready.tv) "media folders" else if (a.ready.tv) "movies folder" else "TV folder"} yet. The README says how to add it, under Keeping things on the server.", C.accent)
                val used = a.titles.sumOf { it.size }
                if (a.size > 0) Hint("${gigabytes(a.free)} free of ${gigabytes(a.size)}. Saving stops at ${gigabytes(a.reserve)}.${if (used > 0) " These take ${gigabytes(used.toDouble())}." else ""}")
                if (a.titles.isEmpty()) Hint("Nothing kept yet.")
                else CardBlock { a.titles.forEachIndexed { i, t -> ListRow(t.title, keepText(t), icon = if (t.type == "tv") Ion.tvOutline else Ion.filmOutline, tint = if (t.waiting > 0) C.accent else C.success, chevron = true, divider = i > 0, initial = i == 0) { nav.go(Screen.Detail(t.type, t.tmdbId)) } } }
            }
        }
    }
}
