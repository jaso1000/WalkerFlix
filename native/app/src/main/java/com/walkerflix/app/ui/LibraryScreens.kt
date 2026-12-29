package com.walkerflix.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.walkerflix.app.BuildConfig
import com.walkerflix.app.data.*
import com.walkerflix.app.search.SearchIndex
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Section title with its icon, as the Expo phone app's header. TV pages have the hero instead. */
@Composable
fun SectionHeader(app: AppState, id: String, count: Int? = null) {
    val sections by app.sections.collectAsState()
    Row(Modifier.fillMaxWidth().height(52.dp).padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        sectionLook(id).let { Icon(it.icon, 20.dp, if (id == "settings") C.text else it.tint) }
        Text(if (count == null) sections.name(id) else "${sections.name(id)} in My List", color = C.text, fontSize = 20.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        count?.let { Text("$it", color = C.textMuted, fontSize = 15.sp, fontWeight = FontWeight.Bold) }
    }
}

/** Keeps watch state and the library's facts fresh while a page is showing, and again on return. */
@Composable
private fun FreshLibrary(app: AppState) {
    val scope = rememberCoroutineScope()
    val w by app.watch.state.collectAsState()
    LifecycleResumeEffect(Unit) {
        val job = scope.launch { app.watch.refresh() }
        onPauseOrDispose { job.cancel() }
    }
    LaunchedEffect(w.list.size, w.progress.size) { runCatching { app.library.refresh(w) } }
}

private const val CONTINUE = "Continue Watching"
private const val NEW_EPISODES = "New Episodes in My List"
private const val NEW_MOVIES = "New Movies in My List"

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
private fun Shelves(app: AppState, hero: HeroTarget?, onRefresh: suspend () -> Unit, listKey: String, header: (@Composable () -> Unit)?, state: LazyListState = key(listKey) { rememberLazyListState() }, content: LazyListScope.() -> Unit) {
    val tv = LocalTv.current
    // `state`: a different key (search results on a phone) starts from the top, and so does coming back from it.
    if (tv) {
        Hero(app, hero)
        CompositionLocalProvider(LocalBringIntoViewSpec provides rememberSnap(48.dp), LocalShortNames provides true) {
            LazyColumn(Modifier.fillMaxSize().padding(top = HERO_HEIGHT).fadeEdges(state, top = false).focusRestorer().focusGroup(), state, contentPadding = PaddingValues(top = 6.dp, bottom = 40.dp), content = content)
        }
        return
    }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        header?.invoke()
        PullToRefreshBox(busy, { haptics.tap(); scope.launch { busy = true; try { onRefresh() } finally { busy = false } } }, Modifier.fillMaxSize()) {
            LazyColumn(Modifier.fillMaxSize(), state, contentPadding = PaddingValues(bottom = LocalClearance.current), content = content)
        }
    }
}

/** Back with something in the search box clears it, instead of leaving the page or the app. */
@Composable
private fun BackClearsSearch(query: String, clear: () -> Unit) {
    val focus = LocalFocusManager.current
    val tv = LocalTv.current
    BackHandler(enabled = query.isNotEmpty()) { clear(); if (!tv) focus.clearFocus() }
}

@Composable
fun HomeScreen(app: AppState, nav: Nav) {
    val tv = LocalTv.current
    val w by app.watch.state.collectAsState()
    val version by app.library.version.collectAsState()
    val sections by app.sections.collectAsState()
    val region by app.prefs.region.collectAsState()
    val profile = app.profile.collectAsState().value ?: return
    // A kids profile that only gets its list: Home is that list, with nothing to search or browse.
    val picked = profile.onlyList
    val home = app.home.data.collectAsState().value.let { if (picked) HomeData() else it }
    var hero by remember { mutableStateOf<HeroTarget?>(null) }
    var menu by remember { mutableStateOf<CardMenuFor?>(null) }
    var query by rememberSaveable { mutableStateOf("") }
    BackClearsSearch(query) { query = "" }
    var taps by rememberSaveable { mutableIntStateOf(nav.homeTaps) }
    val keys = LocalFocusManager.current
    LaunchedEffect(nav.homeTaps) { if (taps != nav.homeTaps) { taps = nav.homeTaps; query = ""; if (!tv) keys.clearFocus() } }
    val scope = rememberCoroutineScope()
    FreshLibrary(app)
    val load: () -> Unit = { scope.launch { app.home.load(profile.id, w) } }
    LaunchedEffect(profile.id, region, picked) { if (!picked) app.home.load(profile.id, app.watch.state.value) }

    val cont = remember(w, version, picked) { app.library.continueWatching(w).filter { p -> !picked || w.list.any { it.type == p.type && it.tmdbId == p.tmdbId } } }
    val listed = remember(w, picked) { listOf("tv", "movie").associateWith { t -> if (picked) w.list.filter { it.type == t }.sortedByDescending { it.addedAt }.take(40) else emptyList() } }
    val firstListed = listed.values.flatten().firstOrNull()
    val fresh = remember(w, version) { listOf("tv", "movie").associateWith { app.library.released(w, it).take(20) } }
    val marks = remember(w) { Marks(w) }
    // The first Discover row there is, for when nothing of yours comes before it.
    val lead = listOf("picks", "trending", "athome", "popular").firstOrNull { !home.rows[it].isNullOrEmpty() }
    val onHero: (HeroTarget) -> Unit = { hero = it }
    val onMenu: (CardMenuFor) -> Unit = { menu = it }

    // The hero starts on the first card, before anything has focus.
    val first = cont.firstOrNull()?.let { HeroTarget(it.type, it.tmdbId, continueLabel(it)) } ?: fresh.values.flatten().firstOrNull()?.let { HeroTarget(it.item.type, it.item.tmdbId) } ?: lead?.let { home.rows[it] }?.firstOrNull()?.let { HeroTarget(it.typeOr("movie"), it.id) } ?: firstListed?.let { HeroTarget(it.type, it.tmdbId) }
    LaunchedEffect(first == null) { if (hero == null) hero = first }
    // TV: Back goes to the first card at the top of the page, and only leaves the app from there.
    val listKey = if (!tv && query.isNotBlank()) "home-search" else "home"
    val list = key(listKey) { rememberLazyListState() }
    val firstRow = rememberLazyListState()
    val firstCard = cont.firstOrNull()?.let { "cont-${it.type}-${it.tmdbId}" } ?: fresh.values.flatten().firstOrNull()?.let { "new-${it.item.type}-${it.item.tmdbId}" } ?: lead?.let { l -> home.rows[l]?.firstOrNull()?.let { "$l-${it.typeOr("movie")}-${it.id}" } } ?: firstListed?.let { "list-${it.type}-${it.tmdbId}" }
    val memory = LocalFocusMemory.current
    suspend fun toFirst() {
        list.scrollToItem(0)
        firstRow.scrollToItem(0)
        // The card needs a moment to be there.
        repeat(12) { delay(25); if (runCatching { memory.cards[firstCard]?.requestFocus() }.getOrNull() == true) { memory.restore = false; return } }
        memory.key = firstCard // never keep someone in the app over a card that won't take focus
    }
    BackHandler(tv && firstCard != null && memory.key != null && memory.key != firstCard) { scope.launch { toFirst() } }
    // The last card of a row takes the row with it (see KeepPlace): back to the top.
    val shownRows = listOf(cont.isNotEmpty(), !fresh["tv"].isNullOrEmpty(), !fresh["movie"].isNullOrEmpty())
    val emptied = remember(shownRows) { tv && listOf(CONTINUE, NEW_EPISODES, NEW_MOVIES).filterIndexed { i, _ -> !shownRows[i] }.any { memory.missing(it, emptyList()) != null } }
    LaunchedEffect(shownRows, emptied) { if (emptied && firstCard != null) toFirst() }
    if (BuildConfig.TV) LaunchedEffect(w, home.rows, version) { delay(1500); SearchIndex.update(app, cont, w, home) }

    Shelves(app, hero, { app.watch.refresh(); if (!picked) { app.home.clear(); app.home.load(profile.id, app.watch.state.value) } }, listKey, {
        SectionHeader(app, "library")
        if (!picked) Row(Modifier.padding(horizontal = 16.dp).padding(bottom = 12.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            Field(query, { query = it }, Modifier.weight(1f), "Search movies & TV shows", Ion.search, imeAction = ImeAction.Search)
            VoiceButton { query = it }
        }
    }, list) {
        if (!tv && query.isNotBlank()) {
            item(key = "search") { SearchResults(app, nav, query, onMenu) }
            return@Shelves
        }
        val top = cont.isEmpty() && fresh.values.all { it.isEmpty() }
        if (cont.isNotEmpty()) item(key = "cont") {
            MediaRow(CONTINUE, cont, { "${it.type}:${it.tmdbId}" }, state = firstRow) { i, p -> ContinueCard(app, p, nav, i == 0, onHero, onMenu) }
        }
        listOf("tv", "movie").forEach { type ->
            val items = fresh[type].orEmpty()
            val id = if (type == "tv") "shows" else "movies"
            if (items.isNotEmpty()) item(key = "new-$type") {
                val all = w.list.count { it.type == type }
                MediaRow(
                    if (type == "tv") NEW_EPISODES else NEW_MOVIES, items, { "${it.item.tmdbId}" },
                    seeAll = if (type == "tv") "All shows" else "All movies", onSeeAll = if (id in sections.order) ({ nav.section(id) }) else null,
                    state = if (cont.isEmpty() && (type == "tv" || fresh["tv"].isNullOrEmpty())) firstRow else rememberLazyListState(),
                    end = if (tv) ({ PosterCard(if (type == "tv") "All TV Shows" else "All Movies", null, "$all in your list", mark = Mark.Grid, memoryKey = "all-$type") { nav.section(id) } }) else null,
                ) { i, r -> ReleasedCard(app, r, w, nav, cont.isEmpty() && i == 0, onHero, onMenu) }
            }
        }
        if (picked) {
            val counts = watchedCounts(w)
            listed.forEach { (type, items) ->
                val id = if (type == "tv") "shows" else "movies"
                val leads = top && items.isNotEmpty() && items[0] == firstListed
                if (items.isNotEmpty()) item(key = "list-$type") {
                    MediaRow(sections.name(id), items, { "${it.tmdbId}" }, seeAll = if (type == "tv") "All shows" else "All movies", onSeeAll = if (id in sections.order) ({ nav.section(id) }) else null, state = if (leads) firstRow else rememberLazyListState()) { i, x ->
                        val s = app.library.summary(w, counts, type, x.tmdbId)
                        PosterCard(
                            x.title, Img.any(x.poster), libraryLine(app, x, s), left = s.left, progress = s.fraction, done = s.done, memoryKey = "list-$type-${x.tmdbId}", initial = leads && i == 0,
                            onFocus = { onHero(HeroTarget(type, x.tmdbId)) }, onLongClick = { onMenu(CardMenuFor(type, x.tmdbId, x.title, x.poster, x.year)) },
                        ) { nav.go(Screen.Detail(type, x.tmdbId)) }
                    }
                }
            }
            if (w.list.isEmpty()) item(key = "none") { Text("Nothing here yet. Ask a grown-up to add something to your list.", color = C.textMuted, fontSize = if (tv) 16.sp else 14.sp, modifier = Modifier.padding(horizontal = side(), vertical = 20.dp)) }
            return@Shelves
        }
        fun titles(key: String, title: String, category: String? = null) {
            val items = home.rows[key].orEmpty()
            if (items.isNotEmpty()) item(key = key) {
                MediaRow(title, items, { "${it.typeOr("movie")}:${it.id}" }, onSeeAll = category?.let { c -> { nav.go(Screen.Category(c)) } }, state = if (top && key == lead) firstRow else rememberLazyListState()) { i, t ->
                    TitleCard(t, t.typeOr("movie"), marks, nav, key, if (key == "soon") releaseLabel(t.date) else null, top && key == lead && i == 0, onHero = onHero, onMenu = onMenu)
                }
            }
        }
        titles("picks", "Top Picks for You", "picks")
        titles("trending", "Trending", "trending")
        titles("athome", "New to Watch at Home")
        titles("popular", "Popular", "popular")
        titles("soon", "Coming Soon")
        titles("upcoming", "Upcoming", "upcoming")
        if (home.providers.isNotEmpty()) item(key = "providers") {
            MediaRow("Streaming Services", home.providers, { "${it.id}" }) { _, p -> LogoTile(p.name, Img.badge(p.image), false, "provider-${p.id}") { nav.go(Screen.Category("popular", "all", p.name, Filters(providers = listOf(p)))) } }
        }
        if (home.studios.isNotEmpty()) item(key = "studios") {
            MediaRow("Studios", home.studios, { "${it.id}" }) { _, s -> LogoTile(s.name, Img.badge(s.image), true, "studio-${s.id}") { nav.go(Screen.Category("popular", "movie", s.name, Filters(studio = s))) } }
        }
        if (home.rows.isNotEmpty()) item(key = "genres") {
            // Horror isn't offered to kids profiles.
            MediaRow("Genres", if (profile.kids == null) HOME_GENRES else HOME_GENRES.filter { it.name != "Horror" }, { it.name }) { _, g -> LogoTile(g.name, null, false, "genre-${g.name}", GENRE_ICONS[g.name]) { nav.go(Screen.Category("popular", g.media, g.name, g.filters)) } }
        }
        if (home.loading && home.rows.isEmpty()) item(key = "loading") { Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = C.brand) } }
        home.error?.let { e ->
            item(key = "error") {
                Column(Modifier.fillMaxWidth().padding(24.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
                    Text(e, color = C.textSecondary, fontSize = 14.sp)
                    ActionButton("Try again", Ion.refresh, initial = top && lead == null, onClick = load)
                }
            }
        }
    }
    menu?.let { m -> CardMenu(app, nav, m) { menu = null } }
}

// ---- TV Shows / Movies: everything of yours, with search, sort and filters ----

private data class ListFilters(
    val status: String = "all", // all | new | started | watched
    val newOnly: Boolean = false,
    val running: String = "any", // any | running | ended
    val length: String = "any", // any | short | mid | long
    val genres: Set<String> = emptySet(),
    val decades: Set<Int> = emptySet(),
) {
    val count get() = listOf(status != "all", newOnly, running != "any", length != "any").count { it } + genres.size + decades.size
}

private val LENGTHS = listOf("any" to "Any", "short" to "Under 1h 40m", "mid" to "1h 40m – 2h 20m", "long" to "Over 2h 20m")
private val LIST_SORTS = listOf(Triple("added", "Recently added", Ion.timeOutline), Triple("title", "A–Z", Ion.textOutline), Triple("released", "Recently released", Ion.filmOutline), Triple("year", "Newest", Ion.calendarOutline))

@Composable
fun LibraryScreen(app: AppState, nav: Nav, only: String) {
    val tv = LocalTv.current
    val shows = only == "tv"
    val w by app.watch.state.collectAsState()
    val version by app.library.version.collectAsState()
    var menu by remember { mutableStateOf<CardMenuFor?>(null) }
    var query by rememberSaveable { mutableStateOf("") }
    BackClearsSearch(query) { query = "" }
    var sort by rememberSaveable { mutableStateOf("title") }
    var f by keep("filters") { mutableStateOf(ListFilters()) }
    var outOnly by rememberSaveable { mutableStateOf(true) }
    var filtering by remember { mutableStateOf(false) }
    val sections by app.sections.collectAsState()
    FreshLibrary(app)

    val mine = remember(w, only) { w.list.filter { it.type == only } }
    val counts = remember(w) { watchedCounts(w) }
    val items = remember(w, version, query, sort, f, outOnly) {
        mine.filter { i ->
            val t = app.library.info(only, i.tmdbId)
            val s = app.library.summary(w, counts, only, i.tmdbId)
            val started = s.done || s.label != null
            (query.isBlank() || i.title.contains(query.trim(), true)) &&
                when (f.status) { "new" -> !started; "started" -> started && !s.done; "watched" -> s.done; else -> true } &&
                (!outOnly || started || app.library.isOut(only, i.tmdbId)) &&
                (!f.newOnly || app.library.isNew(only, i.tmdbId)) &&
                (f.running == "any" || t?.ended == (f.running == "ended")) &&
                (f.length == "any" || t?.runtime?.let { m -> when (f.length) { "short" -> m < 100; "mid" -> m in 100..140; else -> m > 140 } } == true) &&
                (f.genres.isEmpty() || t?.genres?.any { it in f.genres } == true) &&
                (f.decades.isEmpty() || (i.year?.toIntOrNull()?.let { it / 10 * 10 } ?: 0) in f.decades)
        }.let { l -> when (sort) { "title" -> l.sortedBy { sortTitle(it.title) }; "released" -> l.sortedWith(compareByDescending<ListItem> { app.library.releasedOn(it) }.thenBy { sortTitle(it.title) }); "year" -> l.sortedByDescending { it.year ?: "" }; else -> l.sortedByDescending { it.addedAt } } }
    }
    val statuses = listOf("all" to "All", "new" to "Not started", "started" to if (shows) "Watching" else "In progress", "watched" to if (shows) "All watched" else "Watched")

    val buttons: @Composable RowScope.() -> Unit = {
        val sortNow = LIST_SORTS.first { it.first == sort }
        ToolButton(if (f.count > 0) "Filters · ${f.count}" else "Filters", Ion.optionsOutline, f.count > 0) { filtering = true }
        ToolButton("Released", Ion.checkmarkCircle, outOnly) { outOnly = !outOnly }
        ToolButton(sortNow.second, sortNow.third, false, plain = !tv) { sort = LIST_SORTS[(LIST_SORTS.indexOf(sortNow) + 1) % LIST_SORTS.size].first }
    }
    val chips: @Composable () -> Unit = {
        Row(Modifier.padding(top = 10.dp).horizontalScroll(rememberScrollState()).padding(horizontal = if (tv) 28.dp else side(), vertical = 2.dp), Arrangement.spacedBy(8.dp)) {
            if (f.status != "all") Choice(statuses.first { it.first == f.status }.second, true, close = true) { f = f.copy(status = "all") }
            f.genres.forEach { g -> Choice(g, true, close = true) { f = f.copy(genres = f.genres - g) } }
            f.decades.forEach { d -> Choice("${d}s", true, close = true) { f = f.copy(decades = f.decades - d) } }
            if (f.newOnly) Choice("New out", true, close = true) { f = f.copy(newOnly = false) }
            if (f.running != "any") Choice(if (f.running == "ended") "Ended" else "Still running", true, close = true) { f = f.copy(running = "any") }
            if (f.length != "any") Choice(LENGTHS.first { it.first == f.length }.second, true, close = true) { f = f.copy(length = "any") }
            Choice("Clear all", false) { f = ListFilters() }
        }
    }
    val none: @Composable () -> Unit = {
        if (mine.isEmpty()) Column(Modifier.padding(horizontal = side(), vertical = 20.dp), Arrangement.spacedBy(14.dp), Alignment.Start) {
            val picked = app.profile.collectAsState().value?.onlyList == true
            Text("No ${if (shows) "shows" else "movies"} in My List yet. ${if (picked) "Ask a grown-up to add some." else "Choose My List on any title to save it here."}", color = C.textMuted, fontSize = if (tv) 16.sp else 14.sp, lineHeight = 21.sp)
            if (!picked) ActionButton("Browse popular ${if (shows) "shows" else "movies"}", Ion.compass, initial = true) { nav.go(Screen.Category("popular", only)) }
        }
        else Text(
            // Released is on to begin with, so say when that's what's hiding something.
            if (outOnly && mine.any { !app.library.isOut(only, it.tmdbId) && (query.isBlank() || it.title.contains(query.trim(), true)) }) "Nothing here is out yet. Turn off Released to see what’s coming."
            else "No ${if (shows) "shows" else "movies"} match.", color = C.textMuted, fontSize = 14.sp, modifier = Modifier.padding(horizontal = side(), vertical = if (tv) 20.dp else 0.dp))
    }
    val tools: @Composable () -> Unit = {
        Column(Modifier.padding(bottom = 12.dp)) {
            val field: @Composable (Modifier) -> Unit = { m -> Field(query, { query = it }, m, "Search ${if (shows) "shows" else "movies"}", Ion.search, imeAction = ImeAction.Search) }
            BoxWithConstraints(Modifier.padding(horizontal = side())) {
                // Search gets its own line unless there's plenty of room (phones, folding ones open or shut).
                val narrow = maxWidth < 900.dp
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (narrow) Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { field(Modifier.weight(1f)); VoiceButton { query = it } }
                    // On the smallest screens the last button drops to another line.
                    if (narrow) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { buttons() }
                    else Row(Modifier.focusRestorer().focusGroup(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                        // The search field takes what's left of the line.
                        field(Modifier.weight(1f)); VoiceButton { query = it }
                        buttons()
                    }
                }
            }
            if (f.count > 0) chips()
        }
    }

    if (tv) TvLibrary(
        app, "${sections.name(if (shows) "shows" else "movies")} in My List", items, sort == "title", Triple(sort, f, outOnly), { app.library.summary(w, counts, it.type, it.tmdbId) }, nav,
        { menu = CardMenuFor(it.type, it.tmdbId, it.title, it.poster, it.year) }, buttons, if (f.count > 0) chips else null, none,
    )
    else PhoneLibrary(
        app, items, sort == "title", listOf(sort, f, query, outOnly), { app.library.summary(w, counts, it.type, it.tmdbId) }, nav,
        { menu = CardMenuFor(it.type, it.tmdbId, it.title, it.poster, it.year) }, { app.watch.refresh(); app.library.refresh(app.watch.state.value) }, none,
    ) { SectionHeader(app, if (shows) "shows" else "movies", items.size); tools() }
    if (filtering) Menu(null, { filtering = false }, cancel = false) {
        val genres = remember(w, version) { mine.flatMap { app.library.info(only, it.tmdbId)?.genres.orEmpty() }.groupingBy { it }.eachCount().entries.sortedByDescending { it.value }.map { it.key } }
        val decades = remember(w) { mine.mapNotNull { it.year?.toIntOrNull()?.let { y -> y / 10 * 10 } }.filter { it > 1900 }.distinct().sortedDescending() }
        SheetHead("Filter ${if (shows) "TV Shows" else "Movies"}", f.count > 0) { f = ListFilters() }
        ChoiceGroup("WATCHED") {
            statuses.forEach { (id, label) -> Choice(label, f.status == id) { f = f.copy(status = id) } }
            Choice(if (shows) "New episode out" else "Newly released", f.newOnly) { f = f.copy(newOnly = !f.newOnly) }
        }
        if (shows) ChoiceGroup("SHOW") { listOf("any" to "Any", "running" to "Still running", "ended" to "Ended").forEach { (id, l) -> Choice(l, f.running == id) { f = f.copy(running = id) } } }
        else ChoiceGroup("LENGTH") { LENGTHS.forEach { (id, l) -> Choice(l, f.length == id) { f = f.copy(length = id) } } }
        if (genres.isNotEmpty()) ChoiceGroup("GENRE") { genres.forEach { g -> Choice(g, g in f.genres) { f = f.copy(genres = if (g in f.genres) f.genres - g else f.genres + g) } } }
        if (decades.isNotEmpty()) ChoiceGroup("DECADE") { decades.forEach { d -> Choice("${d}s", d in f.decades) { f = f.copy(decades = if (d in f.decades) f.decades - d else f.decades + d) } } }
        ActionButton("Show ${items.size} ${if (shows) "shows" else "movies"}", primary = true, modifier = Modifier.fillMaxWidth().padding(10.dp)) { filtering = false }
    }
    menu?.let { m -> CardMenu(app, nav, m) { menu = null } }
}

/** A toolbar button: squared-off tile, or just words when `plain`. */
@Composable
fun ToolButton(label: String, icon: String, on: Boolean, plain: Boolean = false, onClick: () -> Unit) {
    Focusable(shape = RoundedCornerShape(6.dp), zoom = 1.04f, memoryKey = "tool-$icon", feel = Haptics::tap, onClick = onClick) {
        Row(Modifier.background(if (on) C.brand else if (plain) Color.Transparent else C.surfaceAlt).padding(horizontal = 11.dp, vertical = 9.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
            Icon(icon, 16.dp, if (on) Color.White else C.textSecondary)
            Text(label, color = if (on) Color.White else C.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
        }
    }
}

/** One option in a filter sheet. */
@Composable
fun Choice(label: String, on: Boolean, close: Boolean = false, onClick: () -> Unit) {
    Focusable(shape = RoundedCornerShape(6.dp), zoom = 1.04f, feel = Haptics::tap, onClick = onClick) {
        Row(Modifier.background(if (on) C.brand else C.surfaceAlt).padding(horizontal = 12.dp, vertical = 8.dp), Arrangement.spacedBy(5.dp), Alignment.CenterVertically) {
            Text(label, color = if (on) Color.White else C.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            if (close) Icon(Ion.close, 13.dp, Color.White)
        }
    }
}

@Composable
fun ChoiceGroup(label: String, content: @Composable FlowRowScope.() -> Unit) {
    Column(Modifier.padding(horizontal = 10.dp, vertical = 9.dp), Arrangement.spacedBy(8.dp)) {
        Text(label, color = C.textSecondary, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.5.sp)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
    }
}

@Composable
fun SheetHead(title: String, canReset: Boolean, reset: String = "Reset", onReset: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(10.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
        Text(title, color = C.text, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold)
        if (canReset) Focusable(zoom = 1.04f, shape = RoundedCornerShape(6.dp), onClick = onReset) { Text(reset, color = C.brand, fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(6.dp)) }
    }
}

private val GENRE_ICONS = mapOf(
    "Action" to Ion.flash,
    "Adventure" to Ion.compass,
    "Animation" to Ion.colorPalette,
    "Comedy" to Ion.happy,
    "Crime" to Ion.fingerPrint,
    "Documentary" to Ion.earth,
    "Drama" to Ion.chatbubbles,
    "Family" to Ion.people,
    "Fantasy" to Ion.sparkles,
    "History" to Ion.hourglass,
    "Horror" to Ion.skull,
    "Kids" to Ion.balloon,
    "Music" to Ion.musicalNotes,
    "Mystery" to Ion.search,
    "Reality" to Ion.videocam,
    "Romance" to Ion.heart,
    "Sci-Fi" to Ion.planet,
    "Thriller" to Ion.eye,
    "War" to Ion.shield,
    "Western" to Ion.sunny,
)
