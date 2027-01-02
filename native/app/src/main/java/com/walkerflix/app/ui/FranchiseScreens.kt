@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.walkerflix.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.walkerflix.app.data.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

// Franchises: every title of a big series in the order to watch it (data/Franchises.kt). The web app's
// pages are app/franchises.tsx and app/franchises/[id].tsx: change them together.

private val ROAD = Color(0xFF2C2F3B)
private const val NOT_FOR_KIDS = "Not for kids profiles"
/** Drains the colour from what a kids profile can't open. */
private val GREY = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0f) })
private val Franchise.tint get() = Color(color)

/** The franchises as loaded, and what to say if they can't be. */
@Composable
private fun rememberFranchises(app: AppState, /** Just this one. */ collection: Int? = null): Triple<List<Franchise>?, String?, () -> Unit> {
    val profile by app.profile.collectAsState()
    var all by remember(profile?.id) { mutableStateOf(if (collection == null) app.franchises.known else null) }
    var error by remember(profile?.id) { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(profile?.id, attempt) {
        error = null
        try { all = if (collection != null) listOfNotNull(app.franchises.collection(collection)) else app.franchises.all() } catch (e: CancellationException) { throw e } catch (e: Exception) { error = if ((e as? ApiError)?.status == 404) "Your WalkerFlix server needs updating for this." else e.message ?: "Couldn’t load the franchises" }
    }
    return Triple(all, error.takeIf { all == null }) { attempt++ }
}

@Composable
fun FranchisesScreen(app: AppState, nav: Nav) {
    val tv = LocalTv.current
    val sections by app.sections.collectAsState()
    val w by app.watch.state.collectAsState()
    val seen = remember(w.progress) { Seen(w.progress) }
    val (all, error, retry) = rememberFranchises(app)
    Page(sections.name("franchises"), null, Ion.map, C.franchises) {
        if (all == null) { if (error != null) Problem(error, retry) else Loading(); return@Page }
        if (all.isEmpty()) { Centered { Text("Nothing here suits this profile yet.", color = C.textSecondary, fontSize = 15.sp) }; return@Page }
        val shelves = remember(all, seen) {
            // The ones you're in the middle of come first, latest first.
            val started = all.filter { !it.locked }.map { it to lastWatched(it.orders[0].items, seen) }.filter { (f, at) -> at > 0 && tally(f.orders[0].items, seen).let { it.done < it.of } }.sortedByDescending { it.second }.take(3).map { it.first }
            val rest = (all - started.toSet()).sortedBy { it.locked } // the ones you can open come first
            listOf("Carry on" to started).filter { started.isNotEmpty() } + rest.map { it.shelf }.distinct().map { s -> s to rest.filter { it.shelf == s } }
        }
        val list = rememberLazyListState()
        val first = shelves[0].second[0].id
        if (tv) CompositionLocalProvider(LocalBringIntoViewSpec provides rememberPageSnap(list, 52.dp)) {
            LazyColumn(Modifier.fillMaxSize().fadeEdges(list), list, contentPadding = PaddingValues(top = 6.dp, bottom = 28.dp)) {
                shelves.forEach { (name, l) -> item(key = name) { MediaRow(name, l, { it.id }) { _, f -> FranchiseCard(f, seen, Modifier.size(236.dp, 133.dp), f.id == first) { nav.go(Screen.Franchise(f.id)) } } } }
            }
        } else BoxWithConstraints(Modifier.fillMaxSize()) {
            val columns = when { maxWidth >= 1300.dp -> 4; maxWidth >= 900.dp -> 3; maxWidth >= 560.dp -> 2; else -> 1 }
            LazyColumn(Modifier.fillMaxSize(), list, contentPadding = PaddingValues(top = 8.dp, bottom = LocalClearance.current + 24.dp)) {
                shelves.forEachIndexed { n, (name, l) ->
                    item(key = name) { Text(name, color = C.text, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(start = 16.dp, top = if (n == 0) 0.dp else 14.dp, bottom = 10.dp)) }
                    l.chunked(columns).forEach { row ->
                        item(key = "$name-${row[0].id}") {
                            Row(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 12.dp), Arrangement.spacedBy(12.dp)) {
                                row.forEach { f -> FranchiseCard(f, seen, Modifier.weight(1f).height(if (columns == 1) 142.dp else 168.dp)) { nav.go(Screen.Franchise(f.id)) } }
                                repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FranchiseCard(f: Franchise, seen: Seen, modifier: Modifier, initial: Boolean = false, onClick: () -> Unit) {
    if (f.locked) return LockedFranchise(f, modifier, initial)
    val t = tally(f.orders[0].items, seen)
    Focusable(modifier, shape = RoundedCornerShape(14.dp), memoryKey = "franchise-${f.id}", initial = initial, onClick = onClick) { focused ->
        Box(Modifier.fillMaxSize().background(C.surface)) {
            AsyncImage(if (LocalTv.current) Img.posterLarge(f.art) else Img.backdrop(f.art), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop, alignment = Alignment.TopCenter)
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to C.background.copy(alpha = 0.05f), 0.45f to C.background.copy(alpha = 0.55f), 1f to C.background.copy(alpha = 0.96f))))
            if (t.all) RoundMark(Mark.Watched, Modifier.align(Alignment.TopEnd).padding(10.dp))
            // On the highlighted one the bar moves in, clear of the white outline.
            val inset = if (focused) 9.dp else 0.dp
            Column(Modifier.align(Alignment.BottomStart).padding(bottom = 14.dp + inset / 2, start = 14.dp, end = 14.dp)) {
                Text(f.name, color = C.text, fontSize = if (LocalTv.current) 16.sp else 19.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text((if (t.done > 0) t.text else "${t.of} to watch"), color = Color.White.copy(alpha = 0.75f), fontSize = if (LocalTv.current) 12.sp else 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 2.dp))
            }
            Box(Modifier.align(Alignment.BottomStart).padding(inset).fillMaxWidth().height(4.dp).then(if (focused) Modifier.clip(CircleShape) else Modifier).background(Color.White.copy(alpha = 0.14f))) {
                Box(Modifier.fillMaxHeight().fillMaxWidth(t.fraction).background(f.tint))
            }
        }
    }
}

/** One a kids profile can't open. On a TV the highlight still lands on it, or the row couldn't be scrolled. */
@Composable
private fun LockedFranchise(f: Franchise, modifier: Modifier, initial: Boolean) {
    val tv = LocalTv.current
    Focusable(modifier.semantics { disabled() }, shape = RoundedCornerShape(14.dp), initial = initial, enabled = tv, onClick = {}) {
        Box(Modifier.fillMaxSize().background(C.surface)) {
            AsyncImage(if (tv) Img.posterLarge(f.art) else Img.backdrop(f.art), null, Modifier.fillMaxSize(), alpha = 0.25f, colorFilter = GREY, contentScale = ContentScale.Crop, alignment = Alignment.TopCenter)
            Column(Modifier.align(Alignment.BottomStart).padding(14.dp)) {
                Text(f.name, color = C.textSecondary, fontSize = if (tv) 16.sp else 19.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(NOT_FOR_KIDS, color = C.textSecondary, fontSize = if (tv) 12.sp else 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 2.dp))
            }
            Box(Modifier.align(Alignment.TopEnd).padding(12.dp)) { Icon(Ion.lockClosed, 18.dp, C.textSecondary) }
        }
    }
}

/** On a film's page: the collection it's part of, and how far through it you are. The web app's is src/components/CollectionBanner.tsx. */
@Composable
fun CollectionBanner(f: Franchise, w: WatchState, nav: Nav) {
    val tv = LocalTv.current
    val t = remember(f, w.progress) { tally(f.orders[0].items, Seen(w.progress)) }
    Focusable(
        Modifier.padding(start = side(), end = side(), top = if (tv) 6.dp else 14.dp, bottom = if (tv) 18.dp else 0.dp).fillMaxWidth().height(if (tv) 124.dp else 132.dp),
        shape = RoundedCornerShape(14.dp), zoom = 1.01f, memoryKey = "collection", onClick = { nav.go(Screen.Franchise(f.id)) },
    ) {
        Box(Modifier.fillMaxSize().background(C.surface), contentAlignment = Alignment.CenterStart) {
            // So thin a strip from the very top would be sky and hair: faces are a little further down.
            AsyncImage(if (tv) Img.backdrop(f.art) else Img.wide(f.art), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop, alignment = BiasAlignment(0f, -0.5f))
            Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to C.background.copy(alpha = 0.95f), 0.5f to C.background.copy(alpha = 0.7f), 1f to C.background.copy(alpha = 0.1f))))
            Column(Modifier.padding(horizontal = 18.dp).fillMaxWidth(0.8f)) {
                Text("Collection", color = f.tint, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Text("Part of the ${f.name.removePrefix("The ")}", color = C.text, fontSize = 20.sp, lineHeight = 25.sp, fontWeight = FontWeight.ExtraBold, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
                Text(listOfNotNull(f.line, t.text.takeIf { t.done > 0 }).joinToString(" · "), color = Color.White.copy(alpha = 0.75f), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 4.dp))
            }
        }
    }
}

/** What one franchise's page shares between its parts. */
private class FranchisePage(val app: AppState, val nav: Nav, val f: Franchise, val order: WatchOrder, val w: WatchState, val pick: (String) -> Unit, val hold: (FranchiseItem) -> Unit, val listAll: () -> Unit, val play: () -> Unit, val starting: Boolean) {
    val seen = Seen(w.progress)
    val total = tally(order.items, seen)
    val next = upNext(order, seen)
    val coming = comingNext(order)
    private val listed = w.list.map { it.type to it.tmdbId }.toSet()
    val missing = order.titles.filter { (it.type to it.id) !in listed }
    val listLabel = if (missing.isEmpty()) "All in My List" else if (missing.size < order.titles.size) "Add the other ${missing.size} to My List" else "Add all to My List"
    /** Each title's number in the whole order. */
    val numbers = order.chapters.flatMap { it.all }.withIndex().associate { it.value to it.index + 1 }
    fun open(i: FranchiseItem) { if (!i.locked) nav.go(Screen.Detail(i.title.type, i.title.id, i.seasons?.first(), i.from)) }
    fun nextLine(n: FranchiseNext) = listOfNotNull(if (n.season == null) lineOf(n.item) else "S${n.season} E${n.episode}", n.from?.takeIf { it.duration > 0 }?.let { timeLeft(it) }).joinToString(" · ")
}

@Composable
fun FranchiseScreen(app: AppState, nav: Nav, id: String) {
    val tv = LocalTv.current
    val scope = rememberCoroutineScope()
    val w by app.watch.state.collectAsState()
    val collection = Franchises.collectionOf(id)
    val (all, error, retry) = rememberFranchises(app, collection)
    var picked by keep("order") { mutableStateOf("") }
    var held by remember { mutableStateOf<FranchiseItem?>(null) }
    var unlisting by remember { mutableStateOf(false) }
    var starting by remember { mutableStateOf(false) }
    val f = all?.find { it.id == id && !it.locked }
    if (f == null) return Page("", { nav.back() }) { if (all == null && error == null) Loading() else Problem(error ?: if (collection != null) "This collection isn’t here." else "This franchise isn’t here.", retry.takeIf { error != null }) }
    val order = f.orders.find { it.id == picked } ?: f.orders[0]
    val latest by rememberUpdatedState(w)
    val haptics = rememberHaptics()
    val p = remember(f, order, w, starting) {
        FranchisePage(app, nav, f, order, w, { picked = it }, { held = it }, {
            val listed = latest.list.map { it.type to it.tmdbId }.toSet()
            val missing = order.titles.filter { (it.type to it.id) !in listed }
            // Backwards, so the first ends up on top.
            if (missing.isEmpty()) unlisting = true else { haptics.done(); missing.reversed().forEach { app.watch.toggleList(it.listItem()) } }
        }, {
            if (!starting) upNext(order, Seen(latest.progress))?.let { n -> starting = true; scope.launch { try { nav.go(Screen.Player(requestFor(app, n))) } finally { starting = false } } }
        }, starting)
    }
    if (tv) TvFranchise(p) else Page("", { nav.back() }) { PhoneFranchise(p) }
    held?.let { FranchiseMenu(p, it) { held = null } }
    if (unlisting) Confirm("Take these off My List?", "All ${order.titles.size} titles in this order come off. What you’ve watched is kept.", "Take them off", { unlisting = false }) {
        order.titles.filter { app.watch.inList(it.type, it.id) }.forEach { app.watch.toggleList(it.listItem()) }
    }
}

private suspend fun requestFor(app: AppState, n: FranchiseNext): PlayRequest {
    n.from?.let { p -> return n.item.title.request(p.season, p.episode, p.episodeTitle, p.runtimeMinutes ?: n.item.title.runtime).copy(startAt = p.position, release = p.release) }
    if (n.season == null) return n.item.title.request()
    val e = try { app.tmdb.season(n.item.title.id, n.season).episodes.find { it.episode == n.episode } } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
    return n.item.title.request(n.season, n.episode, e?.name, e?.runtime)
}

private suspend fun markWatched(app: AppState, i: FranchiseItem) {
    if (i.title.type == "movie") return app.watch.markWatched(i.title.request().progressBase, true)
    val profile = app.profile.value?.id
    val all = coroutineScope {
        i.out.map { s -> async {
            val eps = runCatching { app.tmdb.season(i.title.id, s.n).episodes }.getOrDefault(emptyList())
            if (eps.isEmpty()) (s.from..s.to).map { i.title.request(s.n, it).progressBase }
            else eps.sortedBy { it.episode }.take(s.to).filter { i.has(it.episode) }.map { i.title.request(s.n, it.episode, it.name, it.runtime).progressBase }
        } }.awaitAll()
    }
    // Someone else is watching now: this isn't theirs.
    if (app.profile.value?.id == profile) app.watch.markAllWatched(all.flatten())
}

/** Holding a title. */
@Composable
private fun FranchiseMenu(p: FranchisePage, i: FranchiseItem, onDismiss: () -> Unit) {
    val app = p.app
    val scope = rememberCoroutineScope()
    var others by remember { mutableStateOf(false) }
    var unmark by remember { mutableStateOf(false) }
    var hide by remember { mutableStateOf(false) }
    if (hide) return HideMenu(app, i.title.listItem(), onDismiss)
    if (others) return OthersMenu(app, i.title.listItem(), onDismiss)
    if (unmark) {
        val n = i.out.sumOf { s -> p.seen.episodes(i, s).count { it.watched } }
        return Confirm("Mark ${(if (i.from != null) i.part else i.part?.lowercase()) ?: "the whole series"} unwatched?", "This forgets that you watched ${if (n == 1) "1 episode" else "$n episodes"}, and when.", "Mark unwatched", onDismiss) { app.watch.unmarkSeasons(i.title.id, i.out.map { it.n }.toSet(), i::has) }
    }
    val listed = app.watch.inList(i.title.type, i.title.id)
    val done = standing(i, p.seen).done
    Menu(listOfNotNull(i.name, i.part).joinToString(" · "), onDismiss) {
        MenuItem("Open", icon = Ion.informationCircleOutline) { onDismiss(); p.open(i) }
        if (done) MenuItem("Mark unwatched", icon = Ion.eyeOutline) { if (i.title.type == "movie") { app.watch.markWatched(i.title.request().progressBase, false); onDismiss() } else unmark = true }
        else if (i.state == "out" || i.state == "theatres") MenuItem("Mark watched", icon = Ion.eye, feel = Haptics::done) { scope.launch(NonCancellable) { markWatched(app, i) }; onDismiss() }
        MenuItem(if (listed) "Remove from My List" else "Add to My List", icon = if (listed) Ion.close else Ion.add, feel = if (listed) Haptics::tap else Haptics::done) { app.watch.toggleList(i.title.listItem()); onDismiss() }
        if (app.sections.value.others && !app.offline.value) MenuItem("Add to someone else’s list", icon = Ion.personAddOutline) { others = true }
        if (app.canHide) MenuItem("Hide from kids", icon = Ion.eyeOffOutline) { hide = true }
    }
}

// ---- Parts ----

/** How far you are, a stretch of bar for each chapter. */
@Composable
private fun ChapterBars(p: FranchisePage, modifier: Modifier) {
    Row(modifier, Arrangement.spacedBy(4.dp)) {
        p.order.chapters.forEach { c ->
            Box(Modifier.weight(c.all.size.toFloat()).height(6.dp).clip(CircleShape).background(C.surfaceAlt)) { Box(Modifier.fillMaxHeight().fillMaxWidth(tally(c.items, p.seen).fraction).background(p.f.tint)) }
        }
    }
}

/** A title on the road: its number, whether you've seen it, and how long until it's out. */
@Composable
private fun RoadPoster(p: FranchisePage, i: FranchiseItem, width: Dp, initial: Boolean = false) {
    val tv = LocalTv.current
    val (done, part) = if (i.locked) Standing(false, 0f) else standing(i, p.seen)
    val waiting = !i.locked && !done && i.state != "out"
    val shape = RoundedCornerShape(10.dp)
    val number = p.numbers[i] ?: 0
    Column(Modifier.width(width).then(if (i.locked) Modifier else Modifier.wholeCard({ p.open(i) }, { p.hold(i) }))) {
        Focusable(Modifier.fillMaxWidth().aspectRatio(2f / 3f).semantics { contentDescription = listOfNotNull("$number. ${i.name}", i.part, if (i.locked) NOT_FOR_KIDS.lowercase() else if (done) "watched" else null).joinToString(", "); if (i.locked) disabled() }, shape = shape, memoryKey = "road-${p.order.id}-${i.id}", initial = initial, onLongClick = { p.hold(i) }, onClick = { p.open(i) }) { focused ->
            Box(Modifier.fillMaxSize().background(C.surfaceAlt)) {
                if (i.title.poster != null) AsyncImage(Img.poster(i.title.poster), null, Modifier.fillMaxSize(), alpha = if (i.locked) 0.25f else if (waiting) 0.45f else 1f, colorFilter = GREY.takeIf { i.locked }, contentScale = ContentScale.Crop)
                else Text(i.name, color = C.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, maxLines = 4, modifier = Modifier.align(Alignment.Center).padding(8.dp))
                if (done) Box(Modifier.fillMaxSize().background(C.background.copy(alpha = 0.45f)))
                Text("$number", color = C.text, fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center,
                    modifier = Modifier.clip(RoundedCornerShape(bottomEnd = 8.dp)).background(C.background.copy(alpha = 0.82f)).widthIn(min = 26.dp).padding(horizontal = 7.dp, vertical = 4.dp))
                if (done) RoundMark(Mark.Watched, Modifier.align(Alignment.TopEnd).padding(6.dp))
                if (i.locked) Box(Modifier.align(Alignment.Center)) { Icon(Ion.lockClosed, 24.dp, C.textSecondary) }
                if (waiting && i.state == "soon" && i.date != null) Text(countdown(i.date), color = C.text, fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center,
                    modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(C.background.copy(alpha = 0.82f)).padding(vertical = 6.dp))
                if (part > 0f && !done) CardProgress(part, focused || i == p.next?.item) // in from the outline
                if (i == p.next?.item && !focused) Box(Modifier.fillMaxSize().border(FOCUS_LINE, p.f.tint, shape))
            }
        }
        Text(i.name, color = if (i.locked) C.textMuted else C.text, fontSize = if (tv) 14.sp else 13.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = if (tv) 8.dp else 6.dp))
        Text(if (i.locked) "${i.year}" else lineOf(i), color = if (i.locked) C.textMuted else if (i.state == "theatres" && !done) C.accent else if (tv) C.textSecondary else C.textMuted, fontSize = if (tv) 13.sp else 11.sp, lineHeight = if (tv) 16.sp else TextUnit.Unspecified, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = if (tv) 0.dp else 2.dp))
    }
}

// ---- TV ----

@Composable
private fun TvFranchise(p: FranchisePage) {
    val list = rememberLazyListState()
    val f = p.f
    CompositionLocalProvider(LocalBringIntoViewSpec provides rememberPageSnap(list, 56.dp)) {
        LazyColumn(Modifier.fillMaxSize().background(C.background).fadeEdges(list, top = false), list, contentPadding = PaddingValues(bottom = 28.dp)) {
            item(key = "top") {
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    AsyncImage(Img.backdrop(f.art), null, Modifier.align(Alignment.TopEnd).width(maxWidth * 0.62f).height(300.dp).drawWithContent {
                        drawContent()
                        drawRect(Brush.horizontalGradient(0f to C.background, 0.5f to Color.Transparent))
                        drawRect(Brush.verticalGradient(0.35f to Color.Transparent, 1f to C.background))
                    }, contentScale = ContentScale.Crop, alignment = Alignment.TopCenter)
                    Column(Modifier.padding(top = 34.dp)) {
                        Column(Modifier.padding(start = SIDE_TV).widthIn(max = 540.dp)) {
                            Text(f.name, color = C.text, fontSize = 30.sp, lineHeight = 35.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(f.line, color = C.textSecondary, fontSize = 14.sp, lineHeight = 19.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
                            Text(p.total.text, color = C.text, fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 14.dp, bottom = 7.dp))
                            ChapterBars(p, Modifier.width(420.dp))
                            val n = p.next
                            Text(
                                if (n != null) listOf(if (p.total.done > 0) "Up next" else "Start here", n.item.name, p.nextLine(n)).joinToString("  ·  ") else if (p.total.done == 0) "Nothing out yet" else "You’re all caught up",
                                color = C.text, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 14.dp),
                            )
                            // The line is there either way, so the buttons sit in the same place in every order.
                            Text(p.coming?.let { "Coming next  ·  ${it.name}  ·  ${countdown(it.date!!)}" } ?: " ", color = C.textSecondary, fontSize = 13.sp, lineHeight = 18.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
                        }
                        Row(Modifier.padding(start = SIDE_TV, top = 12.dp), Arrangement.spacedBy(12.dp)) {
                            if (p.next != null) ActionButton(if (p.next.from != null) "Resume" else "Play", Ion.play, primary = true, busy = p.starting, memoryKey = "franchise-play", initial = true) { p.play() }
                            ActionButton(p.listLabel, if (p.missing.isEmpty()) Ion.checkmark else Ion.add, iconTint = if (p.missing.isEmpty()) C.success else null, memoryKey = "franchise-list", initial = p.next == null) { p.listAll() }
                        }
                        Orders(p, Modifier.padding(top = 10.dp))
                    }
                }
            }
            p.order.chapters.forEachIndexed { n, c ->
                item(key = "${p.order.id}-$n") {
                    Column {
                        ChapterTitle(p, c)
                        MediaRow(null, c.all, { it.id }) { at, i ->
                            val done = !i.locked && standing(i, p.seen).done
                            // The road runs on behind the posters, from each to the next.
                            Box(if (at == c.all.lastIndex) Modifier else Modifier.drawBehind {
                                val y = size.width * 0.75f
                                drawLine(if (done) p.f.tint else ROAD, Offset(size.width - 6.dp.toPx(), y), Offset(size.width + 24.dp.toPx(), y), 5.dp.toPx())
                            }) { RoadPoster(p, i, posterWidth(true)) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ChapterTitle(p: FranchisePage, c: WatchChapter) {
    Row(Modifier.padding(start = SIDE_TV, end = SIDE_TV, top = 6.dp, bottom = 4.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Box(Modifier.size(4.dp, 20.dp).clip(CircleShape).background(p.f.tint))
        Text(c.name, color = C.text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Text("${yearsOf(c.all)} · ${if (c.items.isEmpty()) NOT_FOR_KIDS else tally(c.items, p.seen).text}", color = C.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
}

/** The orders to choose from, and what this one is. */
@Composable
private fun Orders(p: FranchisePage, modifier: Modifier = Modifier) {
    Column(modifier) {
        if (p.f.orders.size > 1) Tabs(p.f.orders.map { it.id to it.name }, p.order.id, p.f.tint, p.pick)
        Text(p.order.about + if (p.order.chapters.any { c -> c.all.any { it.locked } }) " The greyed-out ones are rated too high for this profile." else "", color = C.textSecondary, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.padding(horizontal = side()).padding(top = if (LocalTv.current) 0.dp else 8.dp, bottom = if (LocalTv.current) 8.dp else 0.dp))
    }
}

// ---- Phones and tablets ----

@Composable
private fun PhoneFranchise(p: FranchisePage) = BoxWithConstraints(Modifier.fillMaxSize()) {
    val f = p.f
    val wide = maxWidth >= 820.dp
    val fit = roadFit(maxWidth)
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalClearance.current + 32.dp)) {
        item(key = "top") {
            Box(Modifier.fillMaxWidth().height(if (wide) 320.dp else 230.dp)) {
                AsyncImage(Img.backdrop(f.art), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop, alignment = Alignment.TopCenter)
                Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.25f to Color.Transparent, 0.65f to C.background.copy(alpha = 0.6f), 1f to C.background)))
                Column(Modifier.align(Alignment.BottomStart).padding(horizontal = 16.dp, vertical = 8.dp)) {
                    Text(f.name, color = C.text, fontSize = if (wide) 36.sp else 28.sp, lineHeight = if (wide) 42.sp else 34.sp, fontWeight = FontWeight.ExtraBold)
                    Text(f.line, color = Color.White.copy(alpha = 0.75f), fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.padding(top = 2.dp))
                }
            }
        }
        item(key = "standing") {
            Column(Modifier.padding(horizontal = 16.dp).padding(top = 10.dp)) {
                Text(p.total.text, color = C.text, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                ChapterBars(p, Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 16.dp))
                if (wide) Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { NextCard(p, Modifier.weight(1f)); p.coming?.let { ComingCard(p, it, Modifier.weight(1f)) } }
                else Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { NextCard(p, Modifier); p.coming?.let { ComingCard(p, it, Modifier) } }
                Spacer(Modifier.height(12.dp))
                ActionButton(p.listLabel, if (p.missing.isEmpty()) Ion.checkmark else Ion.add, iconTint = if (p.missing.isEmpty()) C.success else null) { p.listAll() }
            }
        }
        item(key = "orders") { Orders(p, Modifier.padding(top = 14.dp)) }
        p.order.chapters.forEachIndexed { n, c -> road(p, c, n, fit) }
    }
}

@Composable
private fun InfoCard(i: FranchiseItem?, modifier: Modifier, kicker: String?, tint: Color, title: String, line: String, onClick: () -> Unit, end: @Composable () -> Unit) {
    Focusable(modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp), onClick = onClick) {
        Row(Modifier.fillMaxWidth().background(C.surface).padding(12.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            if (i != null) AsyncImage(Img.poster(i.title.backdrop ?: i.title.poster), null, Modifier.size(104.dp, 62.dp).clip(RoundedCornerShape(8.dp)).background(C.surfaceAlt), contentScale = ContentScale.Crop)
            else Box(Modifier.size(48.dp).clip(CircleShape).background(C.success), contentAlignment = Alignment.Center) { Icon(Ion.checkmark, 26.dp, C.background) }
            Column(Modifier.weight(1f)) {
                if (kicker != null) Text(kicker, color = tint, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Text(title, color = C.text, fontSize = 15.sp, lineHeight = 19.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 1.dp))
                Text(line, color = C.textSecondary, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
            }
            end()
        }
    }
}

@Composable
private fun NextCard(p: FranchisePage, modifier: Modifier) {
    val n = p.next ?: return InfoCard(null, modifier, null, p.f.tint, if (p.total.done > 0) "You’re all caught up" else "Nothing out yet", if (p.coming != null) "The next one is on its way." else "You’ve watched everything in this order.", {}) {}
    InfoCard(n.item, modifier, if (p.total.done > 0) "Up next" else "Start here", p.f.tint, n.item.name, p.nextLine(n), { p.open(n.item) }) {
        Focusable(shape = CircleShape, onClick = p.play) {
            Box(Modifier.size(44.dp).background(C.brand), contentAlignment = Alignment.Center) {
                if (p.starting) CircularProgressIndicator(Modifier.size(18.dp), color = Color.White, strokeWidth = 2.dp) else Icon(Ion.play, 20.dp, Color.White, label = if (n.from != null) "Resume" else "Play")
            }
        }
    }
}

@Composable
private fun ComingCard(p: FranchisePage, i: FranchiseItem, modifier: Modifier) = InfoCard(i, modifier, "Coming next", p.f.tint, i.name, listOfNotNull(i.part, longDay(i.date!!)).joinToString(" · "), { p.open(i) }) {
    Text(countdown(i.date!!), color = C.text, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold)
}

private class RoadFit(val pad: Dp, val gap: Dp, val columns: Int, val card: Dp)
private fun roadFit(width: Dp): RoadFit {
    val wide = width >= 680.dp
    val pad = if (wide) 40.dp else 34.dp
    val gap = if (wide) 30.dp else 18.dp
    val room = width - pad * 2
    val n = ((room + gap) / ((if (wide) 138.dp else 104.dp) + gap)).toInt().coerceAtLeast(if (wide) 4 else 3)
    return RoadFit(pad, gap, n, (room - gap * (n - 1)) / n)
}

/** A chapter's titles along a winding road: left to right, then back again, so the line between them is always the next one to watch. */
private fun LazyListScope.road(p: FranchisePage, c: WatchChapter, n: Int, fit: RoadFit) {
    val rows = c.all.chunked(fit.columns)
    item(key = "${p.order.id}-$n") { ChapterHead(p, c, n) }
    rows.forEachIndexed { r, row ->
        item(key = "${p.order.id}-$n-$r-${fit.columns}") {
            val back = r % 2 == 1
            val done = row.map { !it.locked && standing(it, p.seen).done }
            val before = r > 0 && rows[r - 1].last().let { !it.locked && standing(it, p.seen).done }
            val shown = if (back) row.reversed() else row
            Row(
                Modifier.fillMaxWidth().drawBehind {
                    val pad = fit.pad.toPx(); val card = fit.card.toPx(); val gap = fit.gap.toPx(); val turn = 17.dp.toPx(); val line = 6.dp.toPx()
                    val y = card * 0.75f
                    fun left(i: Int) = pad + (if (back) fit.columns - 1 - i else i) * (card + gap)
                    fun tint(on: Boolean) = if (on) p.f.tint else ROAD
                    for (i in 0 until row.lastIndex) drawLine(tint(done[i]), Offset(minOf(left(i), left(i + 1)) + card - 2, y), Offset(minOf(left(i), left(i + 1)) + card + gap + 2, y), line)
                    val leftEdge = pad; val rightEdge = size.width - pad
                    // Half of each bend belongs to the row above, half to the one below.
                    if (r < rows.lastIndex) drawPath(Path().apply {
                        if (back) { moveTo(leftEdge + 2, y); arcTo(Rect(leftEdge - turn, y, leftEdge + turn, y + turn * 2), 270f, -90f, false); lineTo(leftEdge - turn, size.height + 1) }
                        else { moveTo(rightEdge - 2, y); arcTo(Rect(rightEdge - turn, y, rightEdge + turn, y + turn * 2), 270f, 90f, false); lineTo(rightEdge + turn, size.height + 1) }
                    }, tint(done.last()), style = Stroke(line))
                    if (r > 0) drawPath(Path().apply {
                        if (back) { moveTo(rightEdge + turn, 0f); lineTo(rightEdge + turn, y - turn); arcTo(Rect(rightEdge - turn, y - turn * 2, rightEdge + turn, y), 0f, 90f, false); lineTo(rightEdge - 2, y) }
                        else { moveTo(leftEdge - turn, 0f); lineTo(leftEdge - turn, y - turn); arcTo(Rect(leftEdge - turn, y - turn * 2, leftEdge + turn, y), 180f, -90f, false); lineTo(leftEdge + 2, y) }
                    }, tint(before), style = Stroke(line))
                }.padding(horizontal = fit.pad).padding(bottom = 18.dp).heightIn(min = fit.card * 1.5f + 62.dp),
                Arrangement.spacedBy(fit.gap, if (back) Alignment.End else Alignment.Start),
            ) { shown.forEach { RoadPoster(p, it, fit.card) } }
        }
    }
}

@Composable
private fun ChapterHead(p: FranchisePage, c: WatchChapter, n: Int) {
    // A picture from the chapter itself, but not the one already at the top of the page.
    val art = (c.items.find { it.title.backdrop != null && it.title.backdrop != p.f.art } ?: c.all[0]).title.backdrop
    Box(Modifier.padding(horizontal = 16.dp).padding(top = 14.dp, bottom = 20.dp).fillMaxWidth().height(104.dp).clip(RoundedCornerShape(14.dp)).background(C.surface), contentAlignment = Alignment.CenterStart) {
        AsyncImage(Img.posterLarge(art), null, Modifier.fillMaxSize(), alpha = if (c.items.isEmpty()) 0.25f else 0.75f, colorFilter = GREY.takeIf { c.items.isEmpty() }, contentScale = ContentScale.Crop)
        Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to C.background.copy(alpha = 0.95f), 0.5f to C.background.copy(alpha = 0.7f), 1f to C.background.copy(alpha = 0.15f))))
        Box(Modifier.fillMaxHeight().width(4.dp).background(p.f.tint))
        Column(Modifier.padding(horizontal = 18.dp)) {
            if (p.order.chapters.size > 1) Text("Chapter ${n + 1}", color = p.f.tint, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Text(c.name, color = C.text, fontSize = 21.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("${yearsOf(c.all)} · ${if (c.items.isEmpty()) NOT_FOR_KIDS else tally(c.items, p.seen).text}", color = Color.White.copy(alpha = 0.75f), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 2.dp))
        }
    }
}
