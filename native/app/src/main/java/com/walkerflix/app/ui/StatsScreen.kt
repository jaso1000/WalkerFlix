package com.walkerflix.app.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.walkerflix.app.data.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlin.math.abs

private val PERIODS = listOf("7" to "7 days", "30" to "30 days", "90" to "90 days", "0" to "All time")
private val WEEK = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")

/** 5400 -> "1h 30m" */
fun span(s: Int) = if (s >= 3600) "${s / 3600}h ${s % 3600 / 60}m" else "${maxOf(if (s > 0) 1 else 0, (s + 30) / 60)}m"
private fun plays(n: Int) = "$n ${if (n == 1) "play" else "plays"}"
private fun clock(t: Long) = DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH).format(Instant.ofEpochMilli(t).atZone(ZoneId.systemDefault())).lowercase()
private fun day(t: Long) = day(Instant.ofEpochMilli(t).atZone(ZoneId.systemDefault()).toLocalDate())
private fun day(d: LocalDate): String {
    val today = LocalDate.now()
    return when (ChronoUnit.DAYS.between(d, today)) { 0L -> "Today"; 1L -> "Yesterday"; else -> d.format(DateTimeFormatter.ofPattern(if (d.year == today.year) "EEE d MMM" else "EEE d MMM yyyy", Locale.ENGLISH)) }
}
private fun nameOf(v: Viewing) = if (v.season != null) "${v.title} · S${v.season} E${v.episode}" else v.title
private fun place(v: Viewing) = if (v.away) "Over the internet" else "Home network"
private fun bytes(b: Long) = if (b < 1000) "no space yet" else if (b < 1_000_000) "${(b + 500) / 1000} KB" else String.format(Locale.ENGLISH, "%.1f MB", b / 1e6)

/** Who decides which profiles see Stats: the admin, on their own profile (the others share its sign-in). */
fun ownsStats(me: SessionState?, profile: Profile?) = me?.role == "admin" && profile?.id == "default"

/** Who watched what, when and on which device, on the whole server. The web app's is app/stats.tsx. */
@Composable
fun StatsScreen(app: AppState, nav: Nav) {
    val sections by app.sections.collectAsState()
    var days by keep("statsDays") { mutableStateOf("30") }
    var who by keep("statsWho") { mutableStateOf("") }
    var typed by keep("statsTyped") { mutableStateOf("") }
    var search by keep("statsSearch") { mutableStateOf("") }
    var date by keep("statsDate") { mutableStateOf<Long?>(null) }
    // Each period as last loaded, so a swipe to one shows it straight away.
    val cache = keep("statsAll") { mutableStateMapOf<String, WatchStats>() }
    var last by keep("stats") { mutableStateOf<WatchStats?>(null) }
    fun key(d: String) = "$d|$who|$search|$date"
    val data = cache[key(days)] ?: last
    var older by keep("statsOlder") { mutableStateOf<Pair<List<Viewing>, Boolean>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var picking by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    fun pick(d: String = days, w: String = who, on: Long? = date, find: String = search) { days = d; who = w; date = on; search = find; older = null }
    // Once typing stops. A search is through everything kept; the period can then be narrowed again.
    LaunchedEffect(typed) {
        delay(400)
        val next = typed.trim()
        if (next != search) pick(d = if (next.isNotEmpty() && search.isEmpty()) "0" else days, find = next)
    }
    LaunchedEffect(days, who, date, search) {
        while (true) {
            try {
                if (cache.size > 16) cache.clear()
                last = app.server.stats(days, who, search, date).also { cache[key(days)] = it }
                error = null
                if (date == null) PERIODS.map { it.first }.filter { key(it) !in cache }.forEach { d -> launch { runCatching { app.server.stats(d, who, search, null) }.onSuccess { cache[key(d)] = it } } }
            } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Couldn’t load the stats" }
            delay(15_000)
        }
    }
    fun open(type: String, id: Int) = nav.go(Screen.Detail(type, id))
    // "Watching now" with a card open is asked for on its own, every few seconds.
    var opened by keep("statsOpened") { mutableStateOf<String?>(null) }
    var fast by remember { mutableStateOf<List<Viewing>?>(null) }
    LaunchedEffect(opened) {
        fast = null
        while (opened != null) {
            try { fast = app.server.watchingNow() } catch (e: CancellationException) { throw e } catch (_: Exception) {}
            delay(3000)
        }
    }
    Page(sections.name("stats"), null, Ion.statsChart, C.green) {
        Tabs(PERIODS, if (date == null) days else "") { pick(d = it, on = null) }
        val s = data
        if (s == null) { if (error != null) Problem(error!!) else Loading(); return@Page }
        // `who` is a whole account's key, or one profile's ("account|profile").
        val account = s.accounts.find { it.key == who }
        val history = s.history + older?.first.orEmpty().filter { it.start < (s.history.lastOrNull()?.start ?: 0) }
        val wide = !LocalTv.current && androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp >= 840
        Swipe(PERIODS.indexOfFirst { it.first == days }, PERIODS.size, key(days) !in cache, { pick(d = PERIODS[it].first, on = null) }) { Body(max = if (wide) 1400.dp else 720.dp) {
            error?.let { Hint(it, C.danger) }
            GroupLabel("WATCHING NOW")
            val now = fast ?: s.now
            if (now.isEmpty()) Hint("Nobody is watching right now.")
            now.forEach { v -> key(v.key) {
                Card({ opened = if (opened == v.key) null else v.key }, "now-${v.key}", opened == v.key) {
                    Row(Modifier.fillMaxWidth().padding(14.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
                        Poster(v.poster, v.type, 52.dp)
                        Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
                            Text(nameOf(v), color = C.text, fontSize = 16.sp, lineHeight = 20.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Small(listOfNotNull(v.who, v.device, v.quality).joinToString(" · "))
                            Small((when (v.state) { "paused" -> "Paused · "; "loading" -> "Loading · "; else -> "" }) + (if (v.finished) "In the credits" else "${span(v.position)} of ${span(v.duration)}") + " · " + place(v))
                            Line(v.percent / 100f)
                        }
                        Icon(if (opened == v.key) Ion.chevronUp else Ion.chevronDown, 18.dp, C.textMuted, label = "Playback details")
                    }
                }
                if (opened == v.key) Details(v, LocalTv.current || wide) { open(v.type, v.id) }
            } }
            Field(typed, { typed = it }, Modifier.fillMaxWidth(), "A movie, show or episode", label = "Search the history", background = C.surface)
            CardBlock {
                ListRow("Who", value = account?.let { "${it.name} (whole account)" } ?: s.people.find { it.key == who }?.name ?: if (s.accounts.size > 1) "All accounts" else "Everyone", icon = Ion.peopleOutline, tint = C.brand, chevron = true, divider = false, initial = true) { picking = "who" }
                ListRow("Day", value = date?.let { day(LocalDate.ofEpochDay(it)) } ?: "Any day", icon = Ion.calendarOutline, tint = C.brand, chevron = true) { picking = "day" }
            }
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) { Tile(span(s.total.seconds), "Watched"); Tile("${s.total.plays}", if (s.total.plays == 1) "Play" else "Plays") }
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) { Tile("${s.peak.streams}", "Most at once"); Tile("${if (s.total.plays > 0) (s.total.away * 100f / s.total.plays + 0.5f).toInt() else 0}%", "Over the internet") }
            if (who.isEmpty()) TopList("USAGE BY ACCOUNT", s.byAccount, { "${plays(it.plays)} · ${it.people} ${if (it.people == 1) "profile" else "profiles"} watched" }) { pick(w = it.key) }
            if (account != null) TopList("${account.name.uppercase()}, BY PROFILE", s.active) { pick(w = it.key) }
            if (s.total.plays == 0) Hint(if (search.isNotEmpty()) "Nothing watched matches “$search”${if (who.isNotEmpty() || date != null || days != "0") " with these filters" else ""}." else "Nothing watched ${if (days == "0" && date == null) "yet" else "in this time"}.")
            else {
                SideBySide(wide, { TopList("MOST WATCHED MOVIES", s.movies) { open("movie", it.id ?: 0) } }, { TopList("MOST WATCHED TV SHOWS", s.shows) { open("tv", it.id ?: 0) } })
                SideBySide(wide, { if (who.isEmpty()) TopList("MOST ACTIVE PEOPLE", s.active) { pick(w = it.key) } }, { TopList("MOST ACTIVE DEVICES", s.devices) {} })
                val first = LocalDate.now().minusDays(s.daily.size - 1L)
                if (s.daily.isNotEmpty()) Bars("TIME WATCHED, LAST ${s.daily.size} DAYS", s.daily, (s.daily.size + 5) / 6) { first.plusDays(it.toLong()).format(DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)) }
                SideBySide(wide, { if (s.weekday.isNotEmpty()) Bars("BY DAY OF THE WEEK", s.weekday, 1) { WEEK[it] } }, { Bars("BY TIME OF DAY", s.hour, 6) { "${if (it % 12 == 0) 12 else it % 12}${if (it < 12) "am" else "pm"}" } })
                GroupLabel("HISTORY")
                CardBlock {
                    history.forEachIndexed { i, v ->
                        if (i > 0) Hairline()
                        Line({ open(v.type, v.id) }, "seen-${v.start}-${v.who}") {
                            Poster(v.poster, v.type, 38.dp)
                            Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
                                Text(nameOf(v), color = C.text, fontSize = 15.sp, lineHeight = 19.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Small("${v.who} · ${day(v.start)}, ${clock(v.start)} – ${clock(v.end)}")
                                Small(listOfNotNull(v.device, v.quality, place(v)).joinToString(" · "))
                            }
                            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(span(v.played), color = C.text, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                                if (v.finished) Icon(Ion.checkmarkCircle, 16.dp, C.success, label = "Finished") else Small("${v.percent}%")
                            }
                        }
                    }
                }
                if (older?.second ?: s.more) ActionButton("Show more", Ion.chevronDown, wide = true) {
                    if (!busy) {
                        busy = true
                        val asked = listOf(days, who, search, date)
                        scope.launch {
                            try { val n = app.server.stats(days, who, search, date, history.last().start); if (asked == listOf(days, who, search, date)) older = (older?.first ?: s.history) + n.history to n.more } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Couldn’t load more" }
                            busy = false
                        }
                    }
                }
            }
            Hint(String.format(Locale.ENGLISH, "History: %,d %s using %s. Plex and Jellyfin aren’t counted.", s.storage.viewings, if (s.storage.viewings == 1) "viewing" else "viewings", bytes(s.storage.bytes)), C.textMuted)
        } }
    }
    if (picking == "who") Menu("Who", { picking = null }) {
        fun choose(w: String) { pick(w = w); picking = null }
        val accounts = data?.accounts.orEmpty()
        MenuItem(if (accounts.size > 1) "All accounts" else "Everyone", selected = who.isEmpty()) { choose("") }
        if (accounts.size > 1) accounts.forEach { a ->
            MenuItem(a.name, "Everyone on this account", selected = who == a.key, icon = Ion.peopleOutline, tint = C.brand) { choose(a.key) }
            a.people.forEach { p -> MenuItem(p.name, selected = who == p.key, icon = Ion.personOutline) { choose(p.key) } }
        } else data?.people.orEmpty().forEach { p -> MenuItem(p.name, selected = who == p.key) { choose(p.key) } }
    }
    if (picking == "day") Menu("Day", { picking = null }) {
        MenuItem("Any day", selected = date == null) { pick(on = null); picking = null }
        data?.dates.orEmpty().forEach { d -> MenuItem(day(LocalDate.ofEpochDay(d.day)), plays(d.plays), selected = date == d.day) { pick(on = d.day); picking = null } }
    }
}

/** Side by side where there's room, otherwise one under the other. */
@Composable
private fun SideBySide(wide: Boolean, a: @Composable ColumnScope.() -> Unit, b: @Composable ColumnScope.() -> Unit) {
    if (wide) Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(20.dp)) { listOf(a, b).forEach { Column(Modifier.weight(1f), Arrangement.spacedBy(10.dp), content = it) } }
    else Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { a(); b() }
}

/** Follows a sideways finger, then slides on to the period before or after. A remote uses the tabs. */
@Composable
private fun Swipe(at: Int, count: Int, faded: Boolean, onPage: (Int) -> Unit, content: @Composable () -> Unit) {
    if (LocalTv.current) { content(); return }
    val x = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    val now by rememberUpdatedState(at)
    val go by rememberUpdatedState(onPage)
    Box(Modifier.fillMaxSize().clipToBounds().pointerInput(Unit) {
        val speed = VelocityTracker()
        var moved = 0f
        fun end() {
            val v = speed.calculateVelocity().x
            val by = if (moved > 0) -1 else 1
            val far = abs(moved) > size.width * 0.25f || (abs(v) > 900 && (v > 0) == (moved > 0))
            scope.launch {
                if (far && now + by in 0 until count) {
                    haptics.tap()
                    x.animateTo(-by * size.width.toFloat(), tween(160))
                    go(now + by)
                    x.snapTo(by * size.width.toFloat())
                }
                x.animateTo(0f, tween(160))
            }
        }
        detectHorizontalDragGestures(onDragStart = { moved = 0f; speed.resetTracking() }, onDragEnd = { end() }, onDragCancel = { end() }) { change, d ->
            speed.addPosition(change.uptimeMillis, change.position)
            moved += d
            change.consume()
            // Nothing further that way: it only gives a little.
            val to = if (now + (if (moved > 0) -1 else 1) in 0 until count) moved else moved / 6
            scope.launch { x.snapTo(to) }
        }
    }.graphicsLayer { translationX = x.value; alpha = if (faded) 0.5f else 1f }) { content() }
}

@Composable
private fun Small(text: String) = Text(text, color = C.textSecondary, fontSize = 12.sp, lineHeight = 16.sp)

@Composable
private fun Line(value: Float) = Box(Modifier.padding(top = 4.dp).fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)).background(C.surfaceAlt)) {
    Box(Modifier.fillMaxWidth(value.coerceIn(0f, 1f)).fillMaxHeight().background(C.brand))
}

/** Everything the player and the server know about one stream. */
@Composable
private fun Details(v: Viewing, two: Boolean, onOpen: () -> Unit) = Column(Modifier.offset(y = (-10).dp).fillMaxWidth().clip(RoundedCornerShape(bottomStart = 14.dp, bottomEnd = 14.dp)).background(C.surface).padding(14.dp), Arrangement.spacedBy(12.dp)) {
    val rows = v.details.orEmpty().filter { it.size == 2 }.map { (k, x) -> k to x }
    if (v.details == null) Small("No details from this player yet. They come within a few seconds of it starting, and need version 0.3.64 or newer of the app.")
    else Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
        statColumns(rows, two).forEach { groups ->
            Column(Modifier.weight(1f), Arrangement.spacedBy(14.dp)) {
                groups.forEach { g ->
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(g.name.uppercase(), color = C.brand, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 0.5.sp)
                        g.rows.forEach { (k, x) ->
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Text(k, color = C.textMuted, fontSize = 12.sp, lineHeight = 16.sp, modifier = Modifier.width(104.dp))
                                Text(x, color = C.text, fontSize = 12.sp, lineHeight = 16.sp, modifier = Modifier.weight(1f))
                            }
                        }
                    }
                }
            }
        }
    }
    ActionButton(if (v.type == "tv") "Open the show" else "Open the movie", Ion.openOutline, onClick = onOpen)
}

@Composable
private fun Card(onClick: () -> Unit, key: String, open: Boolean, content: @Composable () -> Unit) =
    Focusable(Modifier.fillMaxWidth(), zoom = 1f, shape = if (open) RoundedCornerShape(topStart = 14.dp, topEnd = 14.dp) else RoundedCornerShape(14.dp), memoryKey = key, onClick = onClick) { focused -> Box(Modifier.fillMaxWidth().background(if (focused) C.surfaceAlt else C.surface)) { content() } }

/** A row in a card that can be picked. */
@Composable
private fun Line(onClick: () -> Unit, key: String, content: @Composable RowScope.() -> Unit) =
    Focusable(Modifier.fillMaxWidth(), zoom = 1f, shape = RoundedCornerShape(if (LocalTv.current) 12.dp else 0.dp), memoryKey = key, onClick = onClick) { focused ->
        Row(Modifier.fillMaxWidth().background(if (focused) C.surfaceAlt else Color.Transparent).padding(horizontal = 14.dp, vertical = 11.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically, content)
    }

@Composable
private fun Poster(url: String?, type: String, width: Dp) = Box(Modifier.size(width, width * 1.5f).clip(RoundedCornerShape(6.dp)).background(C.surfaceAlt), Alignment.Center) {
    if (url == null) Icon(if (type == "tv") Ion.tvOutline else Ion.film, 18.dp, C.textMuted) else AsyncImage(Img.any(url), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
}

@Composable
private fun RowScope.Tile(value: String, label: String) = Column(Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(C.surface).padding(14.dp)) {
    Text(value, color = C.text, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1)
    Small(label)
}

/** Ranked, each with a bar against the first. */
@Composable
private fun TopList(title: String, list: List<StatsTop>, note: (StatsTop) -> String = { plays(it.plays) }, onPick: (StatsTop) -> Unit) {
    if (list.isEmpty()) return
    GroupLabel(title)
    CardBlock {
        list.forEachIndexed { i, t ->
            if (i > 0) Hairline()
            Line({ onPick(t) }, "top-$title-${t.key}") {
                Text("${i + 1}", color = C.textMuted, fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.widthIn(min = 18.dp))
                if (t.type != null) Poster(t.poster, t.type, 38.dp)
                Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
                    Text(t.name, color = C.text, fontSize = 15.sp, lineHeight = 19.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Small(if (t.type != null) "${plays(t.plays)}, ${t.finished} finished · ${t.people} ${if (t.people == 1) "person" else "people"} · Last: ${day(t.last)}" else note(t))
                    Line(if (t.seconds > 0) maxOf(0.02f, t.seconds.toFloat() / list[0].seconds) else 0f)
                }
                Text(span(t.seconds), color = C.text, fontSize = 14.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

/** A bar for each value; tap one for its number. On a TV the whole chart takes the focus, so it can be scrolled to. */
@Composable
private fun Bars(title: String, values: List<Int>, every: Int, label: (Int) -> String) {
    var on by remember(values.size) { mutableStateOf<Int?>(null) }
    val top = values.maxOrNull() ?: 0
    val at = on ?: values.indexOf(top)
    GroupLabel(title)
    val chart = @Composable { back: Color ->
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(back).padding(14.dp), Arrangement.spacedBy(10.dp)) {
            Small(if (top == 0) "Nothing yet" else if (on == null) "Most: ${label(at)}, ${span(top)}" else "${label(at)}: ${span(values[at])}")
            Row(
                Modifier.fillMaxWidth().height(110.dp).pointerInput(values.size) { detectTapGestures { p -> val i = (p.x / size.width * values.size).toInt().coerceIn(0, values.lastIndex); on = if (on == i) null else i } },
                verticalAlignment = Alignment.Bottom,
            ) {
                values.forEachIndexed { i, v ->
                    val bar = Modifier.weight(1f).padding(horizontal = 1.dp).clip(RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp))
                    Box((if (top > 0 && v > 0) bar.fillMaxHeight(maxOf(0.03f, v.toFloat() / top)) else bar.height(2.dp)).background(if (v == 0) C.border else if (on != null && on != i) C.brand.copy(alpha = 0.45f) else C.brand))
                }
            }
            Row(Modifier.fillMaxWidth()) {
                // Each name has the room up to the next one.
                for (i in values.indices step every) Text(label(i), color = C.textMuted, fontSize = 10.sp, lineHeight = 13.sp, maxLines = 1, softWrap = false, modifier = Modifier.weight(minOf(every, values.size - i).toFloat()))
            }
        }
    }
    if (LocalTv.current) Focusable(Modifier.fillMaxWidth(), zoom = 1f, shape = RoundedCornerShape(14.dp), memoryKey = "chart-$title", onClick = {}) { chart(if (it) C.surfaceAlt else C.surface) } else chart(C.surface)
}

/** A settings page where the admin turns something on for other people's profiles. */
@Composable
fun AccessPage(app: AppState, title: String, what: String, intro: String, note: String, back: () -> Unit) {
    var list by remember { mutableStateOf<List<AccessChoice>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    suspend fun run(go: suspend () -> List<AccessChoice>) {
        try { list = go(); error = null } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Something went wrong" }
    }
    LaunchedEffect(what) { run { app.server.accessChoices(what) } }
    Page(title, back) {
        Body {
            Hint(intro)
            error?.let { Hint(it, C.danger) }
            val all = list.orEmpty()
            if (all.isNotEmpty()) CardBlock {
                all.forEachIndexed { i, v ->
                    ListRow(v.name, icon = Ion.personOutline, tint = C.brand, toggle = v.on, divider = i > 0, initial = i == 0) { scope.launch { run { app.server.setAccess(what, v.key, !v.on) } } }
                }
            }
            Hint((if (list?.isEmpty() == true) "There’s nobody else to choose yet. " else "") + "$note Applies when they reopen the app.")
        }
    }
}
