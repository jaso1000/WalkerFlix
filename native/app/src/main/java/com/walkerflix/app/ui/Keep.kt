package com.walkerflix.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.Img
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
    val stuck = t.items.find { it.reason != null }
    if (t.type == "movie") return t.items.firstOrNull()?.let { itemText(it) } ?: "Waiting its turn"
    val parts = listOfNotNull("${t.ready} of ${t.ready + t.waiting} saved", if (t.size > 0) gigabytes(t.size.toDouble()) else null, if (t.soon > 0) "${t.soon} still to come" else null).joinToString(" · ")
    if (going != null) return "$parts\n" + if (going.now!!.step == "copying") "Saving S${going.season} E${going.episode} · ${going.now.percent}%" else "Finding S${going.season} E${going.episode}…"
    return if (stuck != null) "$parts\nS${stuck.season} E${stuck.episode}: ${stuck.reason}" else parts
}
private fun several(n: Int) = if (n == 1) "1 episode" else "$n episodes"
private fun keptSeason(s: Int) = if (s == 0) "Specials" else "Season $s"
/** Specials go last. */
private fun <T> Iterable<T>.bySeason(of: (T) -> Int) = sortedBy { of(it).let { s -> if (s == 0) 9999 else s } }

internal class SavedNote(val title: String, val detail: String? = null, val done: Boolean = false, val percent: Double? = null)

/** What a title's page says about it, or one episode's. */
internal fun serverNote(t: KeptTitle?, one: KeptItem? = null): SavedNote? {
    if (t == null) return null
    val i = one ?: if (t.type == "movie") t.items.firstOrNull() else null
    if (i != null || t.type == "movie") return when {
        i?.now != null -> if (i.now.step == "copying") SavedNote("Saving to the server · ${i.now.percent}%", percent = i.now.percent.toDouble()) else SavedNote("Finding it for the server…")
        i?.state == "ready" -> SavedNote("Saved on the server", listOfNotNull(gigabytes(i.size.toDouble()), i.reason).joinToString("\n"), true)
        i?.state == "soon" -> SavedNote("Saves to the server when it comes out")
        else -> SavedNote("Waiting to be saved on the server", i?.takeIf { it.reason != null }?.let { itemText(it) })
    }
    val all = t.ready + t.waiting
    if (all == 0) return SavedNote("New episodes will be saved on the server")
    val seasons = t.items.filter { it.state == "ready" }.mapNotNull { it.season }.distinct().sorted()
    val real = seasons.filter { it > 0 }
    val which = listOfNotNull(if (real.isEmpty()) null else "${if (real.size == 1) "Season" else "Seasons"} ${real.joinToString(", ")}", if (0 in seasons) "Specials" else null).joinToString(" and ").ifEmpty { null }
    val now = t.items.find { it.now != null }?.let { x -> if (x.now!!.step == "copying") "Saving S${x.season} E${x.episode} · ${x.now.percent}%" else "Finding S${x.season} E${x.episode}…" }
    return SavedNote(
        if (t.waiting > 0) "${t.ready} of ${several(all)} saved on the server" else "${several(t.ready)} saved on the server",
        listOfNotNull(which, if (t.size > 0) gigabytes(t.size.toDouble()) else null, now, if (t.soon > 0) "${t.soon} still to come" else null).joinToString(" · ").ifEmpty { null },
        t.waiting == 0, if (t.waiting > 0) t.ready * 100.0 / all else null,
    )
}

/** Everything that's out of a season is here. */
internal fun seasonSaved(t: KeptTitle?, season: Int) = t?.items.orEmpty().filter { it.season == season && it.state != "soon" }.let { l -> l.isNotEmpty() && l.all { it.state == "ready" } }

@Composable
private fun SavedBar(percent: Double, tint: Color, modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().height(4.dp).clip(CircleShape).background(C.surfaceAlt)) { Box(Modifier.fillMaxHeight().fillMaxWidth((percent / 100).toFloat().coerceIn(0f, 1f)).background(tint)) }

/** "Saved on the server", above Play. One plain line on TV, where the page has little height to spare. */
@Composable
internal fun ServerNote(note: SavedNote?, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null) {
    if (note == null) return
    val tint = if (note.done) C.success else C.accent
    if (LocalTv.current) return Row(modifier, Arrangement.spacedBy(7.dp), Alignment.CenterVertically) {
        Icon(if (note.done) Ion.checkmarkCircle else Ion.serverOutline, 16.dp, tint)
        Text(note.title, color = tint, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold, maxLines = 1)
        note.detail?.let { Text(it.substringBefore('\n'), color = C.text, fontSize = 13.sp, lineHeight = 18.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) }
    }
    val shape = RoundedCornerShape(10.dp)
    Focusable(modifier.fillMaxWidth(), zoom = 1f, shape = shape, enabled = onClick != null, memoryKey = "server-note", onClick = { onClick?.invoke() }) {
        Row(Modifier.fillMaxWidth().background(tint.copy(alpha = 0.14f)).border(1.dp, tint.copy(alpha = 0.6f), shape).padding(horizontal = 14.dp, vertical = 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            Icon(Ion.serverOutline, 20.dp, tint)
            Column(Modifier.weight(1f)) {
                Text(note.title, color = tint, fontSize = 14.sp, fontWeight = FontWeight.ExtraBold)
                note.detail?.let { Text(it, color = C.text, fontSize = 13.sp, lineHeight = 18.sp) }
                note.percent?.let { SavedBar(it, tint, Modifier.padding(top = 6.dp)) }
            }
            if (note.done) Icon(Ion.checkmarkCircle, 20.dp, tint)
        }
    }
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
        Menu(when (page) { "quality" -> "Quality to keep"; "stop" -> "Stop keeping $title${if (episode == null) "" else " S$season E$episode"}?"; "season" -> "Stop keeping $title ${keptSeason(season ?: 0)}?"; else -> if (episode == null) title else "$title S$season E$episode" }, close) {
            error?.let { Text(it, color = C.danger, fontSize = 13.sp, lineHeight = 18.sp, modifier = Modifier.padding(14.dp)) }
            when (page) {
                "quality" -> QUALITY.forEach { (h, l, d) -> MenuItem(l, d, selected = h == now.quality) { save(now.copy(quality = h)) } }
                "stop", "season" -> {
                    // A whole show or film, one season of it, or one episode.
                    val from = if (page == "season") season else scope2
                    MenuItem("Leave the files on the drive", "WalkerFlix goes back to streaming it") { run { app.server.dropKeep(key, season = from, episode = episode) } }
                    MenuItem("Delete the files too", "Only ones WalkerFlix saved", danger = true) { run { app.server.dropKeep(key, files = true, season = from, episode = episode) } }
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
                            if (season in now.seasons) MenuItem("Stop keeping $name", icon = Ion.closeCircle, chevron = true) { page = "season" }
                            else MenuItem("Keep $name", "Including episodes still to come", icon = Ion.serverOutline) { save(now.copy(seasons = now.seasons + season)) }
                        }
                        // Single episodes of a season that isn't kept as a whole.
                        if (season != null && mine.isNotEmpty() && season !in now.seasons && !now.all && now.from == null) MenuItem("Stop keeping $name", icon = Ion.closeCircle, chevron = true) { page = "season" }
                        if (season != null) choose("Choose a release for $name", "One release with the whole season in it")
                        if (!now.all) MenuItem("Keep the whole show", "Including new seasons", icon = Ion.albumsOutline) { save(now.copy(all = true)) }
                        if (!now.all && now.from == null) MenuItem("Keep new episodes", "Only what comes out from today on", icon = Ion.calendarOutline) { save(now.copy(from = LocalDate.now().toString())) }
                    }
                    if (t != null) {
                        MenuItem("Quality", "${quality.second}. Changes what’s fetched from now on.", icon = Ion.film, chevron = true) { page = "quality" }
                        if (t.waiting > 0) MenuItem("Try again now", "Looks for what’s missing", icon = Ion.refresh) { run { app.server.retryKeep(key) } }
                        MenuItem(if (now.type == "tv") "Stop keeping the show" else "Stop keeping it", icon = Ion.trashOutline, danger = true, chevron = true) { page = "stop" }
                    }
                }
            }
        }
    }
}

/** Settings > Kept on Server. Shows open into seasons, and seasons into episodes. The web app's is app/settings/kept.tsx. */
@Composable
internal fun KeptPage(app: AppState, nav: Nav, back: () -> Unit) {
    val tv = LocalTv.current
    var all by keep("all") { mutableStateOf<KeepAll?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var turn by remember { mutableIntStateOf(0) }
    var kind by keep("kind") { mutableStateOf("all") }
    val open = keep("open") { mutableStateMapOf<String, Boolean>() }
    var menu by remember { mutableStateOf<Triple<String, Int?, Int?>?>(null) }
    LaunchedEffect(turn) { while (true) { try { all = app.server.kept(); error = null } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message }; delay(5000) } }
    val titles = all?.titles.orEmpty()
    menu?.let { (key, season, episode) ->
        titles.find { it.key == key }?.let { t -> KeepMenu(app, nav, KeepInfo(true, if (t.type == "tv") all!!.ready.tv else all!!.ready.movie, t), key, t.title, t.year, t.poster, season, episode, { menu = null }) { turn++ } }
    }
    fun page(t: KeptTitle) = nav.go(Screen.Detail(t.type, t.tmdbId))
    Page("Kept on Server", back) {
        Body {
            Hint("To add something, open its page and choose Keep on server.")
            error?.let { Hint(it, C.danger) }
            val a = all
            if (a == null) { if (error == null) CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally), color = C.brand); return@Body }
            if (!a.ready.movie || !a.ready.tv) Hint("The server can’t write to your ${if (!a.ready.movie && !a.ready.tv) "media folders" else if (a.ready.tv) "movies folder" else "TV folder"} yet. The README says how to add it, under Keeping things on the server.", C.accent)
            if (a.size > 0) DriveCard(a, titles.sumOf { it.size }.toDouble())
            val both = titles.any { it.type == "movie" } && titles.any { it.type == "tv" }
            if (both) Tabs(listOf("all" to "All", "movie" to "Movies", "tv" to "TV Shows"), kind) { kind = it }
            val shown = titles.filter { !both || kind == "all" || it.type == kind }
            if (titles.isEmpty()) Hint("Nothing kept yet.")
            else {
                GroupLabel(if (shown.size == 1) "1 TITLE" else "${shown.size} TITLES")
                if (tv) Hint("Hold OK on anything here for its options.")
            }
            shown.forEachIndexed { n, t ->
                androidx.compose.runtime.key(t.key) {
                    CardBlock {
                        KeptRow(t, open[t.key] == true, n == 0, { menu = Triple(t.key, null, null) }, { page(t) }) { if (t.type == "tv") open[t.key] = open[t.key] != true else page(t) }
                        if (t.type == "tv" && open[t.key] == true) {
                            t.items.groupBy { it.season ?: 0 }.toList().bySeason { it.first }.forEach { (s, eps) ->
                                val k = "${t.key}:$s"
                                SeasonLine(t, s, eps, open[k] == true, { menu = Triple(t.key, s, null) }) { open[k] = open[k] != true }
                                if (open[k] == true) eps.sortedBy { it.episode }.forEach { i -> EpisodeLine(t, i, { menu = Triple(t.key, i.season, i.episode) }) { nav.go(Screen.Episode(t.tmdbId, s, i.episode ?: 1)) } }
                            }
                            ListRow("Go to the show’s page", icon = null, labelColor = C.brand, chevron = true, memoryKey = "page-${t.key}") { page(t) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DriveCard(a: KeepAll, used: Double) = CardBlock {
    Column(Modifier.padding(16.dp), Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            Text("${gigabytes(a.free)} free of ${gigabytes(a.size)}", color = C.text, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            if (used > 0) Text("${gigabytes(used)} kept here", color = C.success, fontSize = 12.sp, fontWeight = FontWeight.Bold)
        }
        Row(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(C.surfaceAlt)) {
            // Always enough of it to see.
            val ours = if (used > 0) (used / a.size).toFloat().coerceIn(0.008f, 1f) else 0f
            val others = ((a.size - a.free - used) / a.size).toFloat().coerceIn(0f, 1f - ours)
            if (ours > 0) Box(Modifier.fillMaxHeight().weight(ours).background(C.success))
            if (others > 0) Box(Modifier.fillMaxHeight().weight(others).background(C.textMuted))
            if (1f - ours - others > 0) Spacer(Modifier.weight(1f - ours - others))
        }
        Text("Saving stops when ${gigabytes(a.reserve)} is left.", color = C.textSecondary, fontSize = 12.sp)
    }
}

/** The three dots. A remote holds OK instead. */
@Composable
private fun Dots(what: String, onClick: () -> Unit) {
    if (!LocalTv.current) Focusable(shape = CircleShape, onClick = onClick) { Box(Modifier.size(36.dp), contentAlignment = Alignment.Center) { Icon(Ion.ellipsisVertical, 19.dp, C.textSecondary, label = "Options for $what") } }
}

@Composable
private fun KeptRow(t: KeptTitle, open: Boolean, initial: Boolean, options: () -> Unit, page: () -> Unit, onClick: () -> Unit) {
    val show = t.type == "tv"
    val out = t.ready + t.waiting
    Focusable(Modifier.fillMaxWidth(), zoom = 1f, shape = RoundedCornerShape(12.dp), memoryKey = "kept-${t.key}", initial = initial, onLongClick = options, onClick = onClick) { focused ->
        Row(Modifier.fillMaxWidth().background(if (focused) C.surfaceAlt else Color.Transparent).padding(12.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            val art = @Composable {
                Box(Modifier.size(64.dp, 96.dp).clip(RoundedCornerShape(8.dp)).background(C.surfaceAlt), contentAlignment = Alignment.Center) {
                    if (t.poster == null) Icon(if (show) Ion.tvOutline else Ion.filmOutline, 24.dp, C.textMuted)
                    else AsyncImage(if (t.poster.startsWith("/")) Img.poster(t.poster) else t.poster, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                }
            }
            if (LocalTv.current) art() else Focusable(zoom = 1f, shape = RoundedCornerShape(8.dp), onLongClick = options, onClick = page) { art() }
            Column(Modifier.weight(1f)) {
                Text(t.title, color = C.text, fontSize = 16.sp, lineHeight = 21.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(listOfNotNull(if (show) "TV show" else "Movie", t.year?.toString(), if (t.quality == 2160) "4K" else "${t.quality}p").joinToString(" · "), color = C.textSecondary, fontSize = 12.sp, lineHeight = 17.sp)
                Text(keepText(t), color = if (out > 0 && t.waiting == 0) C.success else C.accent, fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 4.dp))
                val going = t.items.find { it.now?.step == "copying" }?.now
                if (show && out > 0 && t.waiting > 0) SavedBar(t.ready * 100.0 / out, C.success, Modifier.padding(top = 7.dp))
                else if (!show && going != null) SavedBar(going.percent.toDouble(), C.accent, Modifier.padding(top = 7.dp))
            }
            Dots(t.title, options)
            Icon(if (!show) Ion.chevronForward else if (open) Ion.chevronUp else Ion.chevronDown, 18.dp, C.textSecondary)
        }
    }
}

@Composable
private fun SeasonLine(t: KeptTitle, s: Int, eps: List<KeptItem>, open: Boolean, options: () -> Unit, onClick: () -> Unit) {
    val out = eps.filter { it.state != "soon" }
    val here = out.filter { it.state == "ready" }
    val done = out.isNotEmpty() && here.size == out.size
    Hairline()
    Focusable(Modifier.fillMaxWidth(), zoom = 1f, shape = RoundedCornerShape(10.dp), memoryKey = "kept-${t.key}-$s", onLongClick = options, onClick = onClick) { focused ->
        Row(Modifier.fillMaxWidth().background(if (focused) C.surfaceAlt else C.background.copy(alpha = 0.35f)).heightIn(min = 52.dp).padding(horizontal = 14.dp, vertical = 7.dp), Arrangement.spacedBy(11.dp), Alignment.CenterVertically) {
            Icon(if (done) Ion.checkmarkCircle else Ion.albumsOutline, 19.dp, if (done) C.success else C.accent)
            Column(Modifier.weight(1f)) {
                Text(keptSeason(s), color = C.text, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                val size = here.sumOf { it.size }
                Text(listOfNotNull(if (out.isEmpty()) null else "${here.size} of ${out.size} saved", if (size > 0) gigabytes(size.toDouble()) else null, if (eps.size > out.size) "${eps.size - out.size} still to come" else null).joinToString(" · "), color = C.textSecondary, fontSize = 12.sp, lineHeight = 16.sp)
            }
            Dots("${t.title} ${keptSeason(s)}", options)
            Icon(if (open) Ion.chevronUp else Ion.chevronDown, 16.dp, C.textSecondary)
        }
    }
}

@Composable
private fun EpisodeLine(t: KeptTitle, i: KeptItem, options: () -> Unit, onClick: () -> Unit) {
    val saved = i.state == "ready" && i.now == null
    Focusable(Modifier.fillMaxWidth(), zoom = 1f, shape = RoundedCornerShape(10.dp), memoryKey = "kept-${i.key}", onLongClick = options, onClick = onClick) { focused ->
        Row(Modifier.fillMaxWidth().background(if (focused) C.surfaceAlt else C.background.copy(alpha = 0.6f)).padding(start = 28.dp, end = 41.dp, top = 7.dp, bottom = 7.dp), Arrangement.spacedBy(11.dp), Alignment.CenterVertically) {
            Icon(if (i.now != null) Ion.downloadOutline else if (saved) Ion.checkmarkCircle else if (i.state == "soon") Ion.calendarOutline else Ion.serverOutline, 17.dp, if (saved) C.success else if (i.stopped) C.danger else if (i.state == "soon") C.textMuted else C.accent)
            Column(Modifier.weight(1f)) {
                Text("${i.episode}. ${i.name ?: "Episode ${i.episode}"}", color = C.text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(itemText(i), color = C.textSecondary, fontSize = 12.sp, lineHeight = 16.sp)
                if (i.now?.step == "copying") SavedBar(i.now.percent.toDouble(), C.accent, Modifier.padding(top = 5.dp))
            }
            Dots("${t.title} S${i.season} E${i.episode}", options)
        }
    }
}
