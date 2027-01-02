@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.walkerflix.app.ui

import android.widget.Toast
import androidx.compose.ui.layout.layout
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.walkerflix.app.BuildConfig
import com.walkerflix.app.data.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.time.LocalDate

/** What a title's page works with, shared by the phone and TV layouts. */
private class Title(
    val app: AppState, val nav: Nav, val type: String, val id: Int, val d: Detail, val watch: WatchState, val related: List<TmdbItem>, val ratings: Ratings?, val reviews: List<Review>,
    val season: Int?, val setSeason: (Int) -> Unit, val episodes: List<Episode>?, val openMenu: (Episode) -> Unit, val openWatched: () -> Unit, val marking: Boolean, val region: String,
    /** The season and episode this page was opened at, if it was. */
    val from: Pair<Int, Int?>? = null,
    /** Holding a title under More Like This. */
    val openCard: (CardMenuFor) -> Unit = {},
    val collection: Franchise? = null, val keep: KeepInfo? = null, val openKeep: () -> Unit = {},
    /** What this device has of it, by season and episode. */
    val here: Map<Pair<Int?, Int?>, Download> = emptyMap(), val openDownload: (Episode?) -> Unit = {}, val openOthers: () -> Unit = {}, val openHide: () -> Unit = {}, val openMore: () -> Unit = {}, val openLists: () -> Unit = {}, val holdPlay: () -> Unit = {},
) {
    /** Only a grown-up admin decides what's kept. */
    val canKeep = keep?.canChange == true && app.profile.value?.kids == null
    private val saved = keep?.title?.items.orEmpty().filter { it.state == "ready" }.map { it.season to it.episode }.toSet()
    fun hereIn(season: Int) = here.values.filter { it.season == season }
    fun downloadOf(e: Episode) = here[e.season to e.episode]
    fun keptItem(e: Episode) = keep?.title?.items?.find { it.season == e.season && it.episode == e.episode }
    fun isSaved(e: Episode) = (e.season to e.episode) in saved
    /** Not a kids profile's business. */
    val savedNote = if (app.profile.value?.kids != null) null else serverNote(keep?.title)
    val movie = type == "movie"
    val grown = app.profile.value?.kids == null
    /** Kids profiles don't show it: there it's only behind holding Play or an episode. */
    val canChoose = app.profile.value?.kids == null
    /** Not when someone else picks what's on their list. */
    val canList = app.profile.value?.onlyList != true
    val runtime = d.runtime ?: d.episodeRunTime.firstOrNull()
    val poster = Img.posterLarge(d.posterPath)
    val movieProgress = if (movie) watch.progress["movie:$id"] else null
    val resuming = movieProgress != null && !movieProgress.watched && movieProgress.position > 0
    val inList = watch.list.any { it.type == type && it.tmdbId == id }
    val watched = movieProgress?.watched == true
    val next = if (movie) null else nextEpisode(id, d.seasons, watch.progress)
    val seasons = d.seasons.filter { it.episodeCount > 0 }.sortedBy { if (it.number == 0) 9999 else it.number }
    val today: String = LocalDate.now().toString()
    val base = PlayRequest(type, id, d.label, poster, d.year?.toIntOrNull(), d.imdbId ?: d.externalIds?.imdbId, d.externalIds?.tvdbId, runtimeMinutes = runtime)

    fun progressOf(s: Int, e: Int) = watch.progress["tv:$id:$s:$e"]
    /** An episode, carrying on (with the same release) if it's part-watched. */
    fun request(s: Int, e: Int, ep: Episode? = episodes?.find { it.season == s && it.episode == e }): PlayRequest {
        val p = progressOf(s, e)?.takeIf { !it.watched }
        return base.copy(season = s, episode = e, episodeTitle = ep?.name, runtimeMinutes = ep?.runtime ?: runtime, startAt = p?.position ?: 0.0, release = p?.release)
    }
    val main: PlayRequest get() = if (next != null) request(next.season, next.episode) else if (resuming) base.copy(startAt = movieProgress!!.position, release = movieProgress.release) else base
    /** The same from the beginning, when you're part-way through. */
    val again: PlayRequest? get() = main.takeIf { it.startAt > 0 }?.copy(startAt = 0.0)
    val mainLabel = if (next != null) "${next.label} S${next.season} E${next.episode}" else if (resuming) listOf("Resume", timeLeft(movieProgress!!)).filter { it.isNotEmpty() }.joinToString(" · ") else "Play"
    fun play(r: PlayRequest = main) = nav.go(Screen.Player(r))
    fun openEpisode(e: Episode) = nav.go(Screen.Episode(id, e.season, e.episode))
    fun choose(r: PlayRequest = main) = nav.go(Screen.Releases(r.copy(release = null)))
    /** Adding it to someone else's list, if the admin lets this profile. */
    val canAddForOthers = app.sections.value.others && !app.offline.value
    /** Whether More has anything in it. Phones reach the posters by tapping the one on the page. */
    val hasMore = canKeep || canAddForOthers || app.canHide || (BuildConfig.TV && d.posterPath != null)
    /** Holding My List, for those who can add to other people's too. */
    val holdList get() = if (canAddForOthers) openLists else null
    fun toggleList() = app.watch.toggleList(ListItem(id, type, d.label, poster, d.year))
    fun toggleWatched() = app.watch.markWatched(base.progressBase, !watched)

    private val seen = watch.progress.values.filter { it.type == "tv" && it.tmdbId == id && it.watched }.groupingBy { it.season }.eachCount()
    /** Episodes out so far in a season (specials aren't dated by the show, so all of them count). */
    fun aired(s: SeasonSummary) = if (s.number == 0) s.episodeCount else airedIn(s, d.lastEpisode)
    fun seenIn(s: SeasonSummary) = seen[s.number] ?: 0
    fun allSeen(s: SeasonSummary) = aired(s) > 0 && seenIn(s) >= aired(s)
    /** The seasons "whole series" means: real ones with something out. */
    val outSeasons = seasons.filter { it.number > 0 && aired(it) > 0 }
    val seriesSeen = outSeasons.isNotEmpty() && outSeasons.all { allSeen(it) }

    val credits = d.credits ?: d.aggregateCredits ?: Credits()
    val directors = credits.crew.filter { "Director" in it.allJobs }.distinctBy { it.id }
    val writers = credits.crew.filter { c -> c.allJobs.any { it in setOf("Writer", "Screenplay", "Story", "Teleplay") } }.distinctBy { it.id }
    val cast = credits.cast.distinctBy { it.id }.take(20)
    val streaming = d.watchProviders?.results?.get(region)?.let { it.flatrate + it.free + it.ads }.orEmpty().distinctBy { it.id }
    val keywords = d.keywords?.let { it.keywords + it.results }.orEmpty().map { it.name }
    val contentRating = contentRating(d, region)
    /** Something you can't watch at home yet. */
    val notice = cinemaNotice(d, movie, region, streaming.isNotEmpty())
}

/** "Only in theatres" / "Not out yet", above the Play button. */
@Composable
private fun CinemaCard(n: CinemaNotice, modifier: Modifier = Modifier) {
    val tv = LocalTv.current
    Row(
        modifier.clip(RoundedCornerShape(10.dp)).background(C.background.copy(alpha = 0.7f)).background(C.accent.copy(alpha = 0.18f)).border(1.dp, C.accent.copy(alpha = 0.6f), RoundedCornerShape(10.dp)).padding(horizontal = 14.dp, vertical = 9.dp),
        Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
    ) {
        Icon(if (n.title == "Not out yet") Ion.calendarOutline else Ion.filmOutline, if (tv) 24.dp else 22.dp, C.accent)
        val title = @Composable { Text(n.title, color = C.accent, fontSize = if (tv) 17.sp else 15.sp, lineHeight = 21.sp, fontWeight = FontWeight.ExtraBold) }
        val detail = @Composable { Text(n.detail, color = C.text, fontSize = if (tv) 15.sp else 13.sp, lineHeight = 18.sp) }
        // One line on TV, where the page has little height to spare.
        if (tv) { title(); detail() } else Column { title(); detail() }
    }
}

@Composable
fun DetailScreen(app: AppState, nav: Nav, type: String, id: Int, atSeason: Int? = null, atEpisode: Int? = null) {
    val watch by app.watch.state.collectAsState()
    var detail by keep("detail") { mutableStateOf(app.tmdb.peek(type, id)) }
    var related by keep("related") { mutableStateOf<List<TmdbItem>>(emptyList()) }
    var ratings by keep("ratings") { mutableStateOf<Ratings?>(null) }
    var reviews by keep("reviews") { mutableStateOf<List<Review>>(emptyList()) }
    var collection by keep("collection") { mutableStateOf<Franchise?>(null) }
    var season by rememberSaveable { mutableStateOf(atSeason) }
    val episodes = keep("episodes") { mutableStateMapOf<Int, List<Episode>>() }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var epMenu by remember { mutableStateOf<Episode?>(null) }
    var watchedMenu by remember { mutableStateOf(false) }
    var unmark by remember { mutableStateOf<List<SeasonSummary>?>(null) }
    var marking by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val region by app.prefs.region.collectAsState()
    var cardMenu by remember { mutableStateOf<CardMenuFor?>(null) }
    val keeping = rememberKeep(app, "$type:$id")
    var keepMenu by remember { mutableStateOf(false) }
    var keepOne by remember { mutableStateOf<Episode?>(null) }
    var playMenu by remember { mutableStateOf(false) }
    var others by remember { mutableStateOf(false) }
    var hide by remember { mutableStateOf(false) }
    var moreMenu by remember { mutableStateOf(false) }
    var listMenu by remember { mutableStateOf(false) }
    val here = rememberHere(app, type, id)
    /** Empty: the movie, or the season that's open. */
    var download by remember { mutableStateOf<List<Episode>?>(null) }

    LaunchedEffect(attempt) {
        error = null
        try { detail = app.tmdb.detail(type, id, full = true) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { if (detail == null) error = e.message ?: "Couldn’t load this title" ; return@LaunchedEffect }
        detail?.let { d -> if (type == "tv" && season == null) season = nextEpisode(id, d.seasons, app.watch.state.value.progress).season }
        launch { runCatching { related = app.tmdb.recommendations(type, id).filter { it.posterPath != null }.take(20) } }
        launch { runCatching { ratings = app.server.ratings(type, id, detail?.imdbId ?: detail?.externalIds?.imdbId) } }
        // Kids profiles without Franchises don't get this either: it opens the same page.
        if (app.profile.value?.goesWithout("franchises") != true) detail?.collection?.let { c -> launch { runCatching { collection = app.franchises.collection(c.id) } } }
        // Anyone can write these, so not for a kids profile.
        if (app.profile.value?.kids == null) launch { runCatching { reviews = app.tmdb.reviews(type, id) } }
    }
    LaunchedEffect(season) { season?.let { s ->
        // One that failed is asked for again when you come back to it.
        if (episodes[s].isNullOrEmpty()) episodes[s] = try { app.tmdb.season(id, s).episodes } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { emptyList() }
    } }

    val d = detail
    if (d == null) {
        if (error != null) Page("", { nav.back() }) { Problem(error!!) { attempt++ } } else Loading()
        return
    }
    val t = Title(app, nav, type, id, d, watch, related, ratings, reviews, season, { season = it }, season?.let { episodes[it] }, { epMenu = it }, { watchedMenu = true }, marking, region, atSeason?.let { it to atEpisode }, { cardMenu = it }, collection, keeping.info, { keepMenu = true }, here, { e -> download = e?.let { listOf(it) } ?: emptyList() }, { others = true }, { hide = true }, { moreMenu = true }, { listMenu = true }) { playMenu = true }
    if (listMenu) ListsMenu(t) { listMenu = false }
    if (moreMenu) MoreMenu(t) { moreMenu = false }
    if (playMenu) PlayMenu(d.label, { playMenu = false }) { t.choose() }
    if (others) OthersMenu(app, ListItem(id, type, d.label, t.poster, d.year)) { others = false }
    if (hide) HideMenu(app, ListItem(id, type, d.label, t.poster, d.year)) { hide = false }
    if (keepMenu) keeping.info?.let { KeepMenu(app, nav, it, "$type:$id", d.label, d.year?.toIntOrNull(), d.posterPath, season, close = { keepMenu = false }) { keeping.reload() } }
    keepOne?.let { e -> keeping.info?.let { KeepMenu(app, nav, it, "tv:$id", d.label, d.year?.toIntOrNull(), d.posterPath, e.season, e.episode, { keepOne = null }) { keeping.reload() } } }
    download?.let { l -> DownloadFor(t, l.firstOrNull()) { download = null } }
    if (LocalTv.current) TvDetail(t) else PhoneDetail(t)
    cardMenu?.let { CardMenu(app, nav, it) { cardMenu = null } }

    if (watchedMenu) Menu(d.label, { watchedMenu = false }) {
        // Finishes even if you leave the page while the episode lists load.
        val mark = { l: List<SeasonSummary> -> watchedMenu = false; marking = true; scope.launch(NonCancellable) { try { markSeasons(t, l) } finally { marking = false } }; Unit }
        t.seasons.find { it.number == season }?.takeIf { t.aired(it) > 0 || t.seenIn(it) > 0 }?.let { s ->
            if (!t.allSeen(s)) MenuItem("Mark ${seasonName(s)} watched", episodeCount(t.aired(s)) + if (t.aired(s) < s.episodeCount) " out so far" else "", icon = Ion.eye, feel = Haptics::done) { mark(listOf(s)) }
            if (t.seenIn(s) > 0) MenuItem("Mark ${seasonName(s)} unwatched", "${t.seenIn(s)} watched", icon = Ion.eyeOutline) { watchedMenu = false; unmark = listOf(s) }
        }
        if (!t.seriesSeen && t.outSeasons.isNotEmpty()) MenuItem("Mark whole series watched", "${seasonCount(t.outSeasons.size)}, ${episodeCount(t.outSeasons.sumOf { t.aired(it) })}", icon = Ion.eye, feel = Haptics::done) { mark(t.outSeasons) }
        if (t.seasons.any { t.seenIn(it) > 0 }) MenuItem("Mark whole series unwatched", "${t.seasons.sumOf { t.seenIn(it) }} watched", icon = Ion.eyeOutline) { watchedMenu = false; unmark = t.seasons }
    }
    unmark?.let { l ->
        val what = if (l.size == 1) seasonName(l[0]) else "the whole series"
        Confirm("Mark $what unwatched?", "This forgets that you watched ${episodeCount(l.sumOf { t.seenIn(it) })}, and when.", "Mark unwatched", { unmark = null }) { app.watch.unmarkSeasons(id, l.map { it.number }.toSet()) }
    }

    epMenu?.let { e ->
        val p = t.progressOf(e.season, e.episode)
        val base = t.request(e.season, e.episode, e).copy(release = null).progressBase
        val watched = p?.watched == true
        Menu("S${e.season} E${e.episode} · ${e.name}", { epMenu = null }) {
            e.overview?.takeIf { it.isNotBlank() && LocalTv.current }?.let { Text(it, color = C.textSecondary, fontSize = 13.sp, lineHeight = 18.sp, maxLines = 4, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 12.dp)) }
            MenuItem("Episode details", icon = Ion.informationCircleOutline) { epMenu = null; t.openEpisode(e) }
            MenuItem("Choose release", icon = Ion.list) { epMenu = null; t.choose(t.request(e.season, e.episode, e)) }
            if (p != null && !watched && p.position > 0) MenuItem("Start over", icon = Ion.refresh) { epMenu = null; t.play(t.request(e.season, e.episode, e).copy(startAt = 0.0)) }
            if (!LocalTv.current && isOut(e, d.lastEpisode, t.today)) t.downloadOf(e).let { x -> MenuItem(if (x == null) "Download" else "On this device", x?.let { downloadText(it) }, icon = Ion.downloadOutline, tint = downloadTint(x)) { epMenu = null; t.openDownload(e) } }
            MenuItem(if (watched) "Mark unwatched" else "Mark watched", icon = if (watched) Ion.eyeOutline else Ion.eye, feel = if (watched) Haptics::tap else Haptics::done) { app.watch.markWatched(base, !watched); epMenu = null }
            if (t.canKeep) MenuItem("Keep on server", t.keptItem(e)?.let { itemText(it) } ?: "Saves this episode to your drive", icon = Ion.serverOutline, tint = if (t.isSaved(e)) C.success else C.textSecondary) { epMenu = null; keepOne = e }
            if (e.episode > 1) MenuItem("Mark all up to here watched", icon = Ion.checkmark, feel = Haptics::done) {
                app.watch.markAllWatched(t.episodes.orEmpty().filter { it.episode <= e.episode }.map { x -> t.request(x.season, x.episode, x).progressBase })
                epMenu = null
            }
        }
    }
}

/** This title's downloads on this device, by season and episode. */
@Composable
private fun rememberHere(app: AppState, type: String, id: Int): Map<Pair<Int?, Int?>, Download> {
    val profile = app.profile.value?.id
    val flow = remember(type, id, profile) { app.downloads.list.map { l -> l.filter { it.type == type && it.tmdbId == id && app.downloads.isMine(it, profile) }.associateBy { it.season to it.episode } }.distinctUntilChanged() }
    return flow.collectAsState(emptyMap()).value
}

/** Download, for a movie, an episode, or (no episode) the season that's open. */
@Composable
private fun DownloadFor(t: Title, e: Episode?, close: () -> Unit) {
    val add = rememberDownloader(t.app)
    var picked by remember { mutableStateOf<Wanted?>(null) }
    fun wanted(x: Episode) = t.request(x.season, x.episode, x).copy(release = null, startAt = 0.0) to Img.still(x.stillPath)
    picked?.let { DownloadQuality(t.app, it, close) { l, q -> add(l, q) }; return }
    if (t.movie || e != null) {
        val d = if (e != null) t.downloadOf(e) else t.here[null to null]
        if (d != null) DownloadMenu(t.app, d, close) { t.play(if (e != null) t.request(e.season, e.episode, e) else t.main) }
        else DownloadQuality(t.app, listOf(if (e != null) wanted(e) else t.base to Img.still(t.d.backdropPath)), close) { l, q -> add(l, q) }
        return
    }
    val s = t.seasons.find { it.number == t.season } ?: return close()
    val eps = t.episodes ?: return Menu(seasonName(s), close) { Text("Still loading the episodes…", color = C.textSecondary, fontSize = 14.sp, modifier = Modifier.padding(14.dp)) }
    val here = t.here.values.filter { it.season == s.number }
    val rest = eps.filter { isOut(it, t.d.lastEpisode, t.today) && t.downloadOf(it) == null }
    val fresh = rest.filter { t.progressOf(it.season, it.episode)?.watched != true }
    Menu("Download ${seasonName(s)}", close) {
        if (here.isNotEmpty()) Text("${here.count { it.state == Dl.READY }} of ${here.size} on this device" + (here.find { it.state == Dl.GOING }?.let { " · E${it.episode} ${it.percent}%" } ?: ""), color = C.textSecondary, fontSize = 13.sp, modifier = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 12.dp))
        if (fresh.isNotEmpty() && fresh.size < rest.size) MenuItem("Not watched yet", episodeCount(fresh.size), icon = Ion.downloadOutline) { picked = fresh.map { wanted(it) } }
        if (rest.isNotEmpty()) MenuItem(if (here.isEmpty()) "Every episode" else "The rest", episodeCount(rest.size), icon = Ion.downloadOutline) { picked = rest.map { wanted(it) } }
        if (fresh.size > 3) MenuItem("The next 3", "S${fresh[0].season} E${fresh[0].episode} to E${fresh[2].episode}", icon = Ion.downloadOutline) { picked = fresh.take(3).map { wanted(it) } }
        if (here.any { it.active }) MenuItem("Pause", icon = Ion.pause) { t.app.downloads.pause(here.map { it.id }); close() }
        if (here.any { it.state == Dl.PAUSED || it.state == Dl.FAILED }) MenuItem("Carry on", icon = Ion.play) { t.app.downloads.start(here.map { it.id }); close() }
        if (here.isNotEmpty()) MenuItem("Delete from this device", "${episodeCount(here.size)}, ${gigabytes(here.sumOf { if (it.state == Dl.READY) it.size else it.done }.toDouble())}", icon = Ion.trashOutline, danger = true) { t.app.downloads.remove(here.map { it.id }); close() }
        if (rest.isEmpty() && here.isEmpty()) Text("Nothing is out yet.", color = C.textSecondary, fontSize = 14.sp, modifier = Modifier.padding(14.dp))
    }
}

/** Marks every episode that's out in these seasons, with their real numbers and names from TMDB. */
private suspend fun markSeasons(t: Title, seasons: List<SeasonSummary>) {
    val profile = t.app.profile.value?.id
    val gate = Semaphore(6)
    val all = coroutineScope {
        seasons.map { s ->
            async {
                val eps = gate.withPermit { runCatching { t.app.tmdb.season(t.id, s.number).episodes }.getOrDefault(emptyList()) }
                if (eps.isEmpty()) (1..t.aired(s)).map { t.base.copy(season = s.number, episode = it).progressBase }
                else eps.filter { isOut(it, t.d.lastEpisode, t.today) }.sortedBy { it.episode }.map { e -> t.base.copy(season = e.season, episode = e.episode, episodeTitle = e.name, runtimeMinutes = e.runtime ?: t.runtime).progressBase }
            }
        }.awaitAll()
    }
    // Someone else is watching now: this isn't theirs.
    if (t.app.profile.value?.id == profile) t.app.watch.markAllWatched(all.flatten())
}

private fun seasonName(s: SeasonSummary) = if (s.number == 0) "Specials" else "Season ${s.number}"
private fun episodeCount(n: Int) = if (n == 1) "1 episode" else "$n episodes"

private fun seasonDone(t: Title, s: SeasonSummary): Boolean = s.episodeCount > 0 && t.seenIn(s) >= s.episodeCount

@Composable
private fun SeasonTabs(t: Title, focus: FocusRequester = remember { FocusRequester() }) {
    val state = rememberLazyListState()
    LaunchedEffect(t.season != null) { val i = t.seasons.indexOfFirst { it.number == t.season }; if (i > 1) state.scrollToItem(i - 1) }
    val tv = LocalTv.current
    val haptics = rememberHaptics()
    val place = rememberRowPlace({ k -> t.seasons.any { "${it.number}" == k } }, t.season?.toString())
    CompositionLocalProvider(LocalBringIntoViewSpec provides if (tv) rememberRoomy() else LocalBringIntoViewSpec.current) { androidx.compose.foundation.lazy.LazyRow(Modifier.focusRequester(focus).then(place.row()), state, contentPadding = PaddingValues(horizontal = side(), vertical = if (tv) 6.dp else 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(t.seasons, key = { it.number }) { s ->
            val on = s.number == t.season
            place.Spot("${s.number}") { Focusable(shape = RoundedCornerShape(8.dp), zoom = 1.05f, memoryKey = "season-${s.number}", onLongClick = { t.setSeason(s.number); t.openWatched() }, onClick = { if (!on) haptics.tap(); t.setSeason(s.number) }) {
                Row(Modifier.background(if (on) C.brand else if (tv) C.surfaceAlt else C.surface).padding(horizontal = if (tv) 11.dp else 14.dp, vertical = if (tv) 5.dp else 8.dp), Arrangement.spacedBy(5.dp), Alignment.CenterVertically) {
                    Text(if (s.number == 0) "Specials" else "Season ${s.number}", color = if (on) Color.White else C.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                    if (seasonDone(t, s)) Icon(Ion.checkmarkCircle, if (tv) 14.dp else 15.dp, if (on) Color.White else C.success)
                    if (seasonSaved(t.keep?.title, s.number)) Icon(Ion.serverOutline, 13.dp, if (on) Color.White else C.success, label = "On the server")
                }
            } }
        }
    } }
}

/** `f` is null until it's loaded, and for a film that isn't part of one. */
private fun LazyListScope.collection(f: Franchise?, t: Title) { if (f != null) item(key = "collection") { CollectionBanner(f, t.watch, t.nav) } }

private fun LazyListScope.related(t: Title) {
    if (t.reviews.isNotEmpty()) item(key = "reviews") { ReviewRow(t.reviews) }
    if (t.related.isNotEmpty()) item(key = "related") {
        val marks = remember(t.watch) { Marks(t.watch) }
        MediaRow("More Like This", t.related, { "${it.id}" }, fromStart = true) { _, r -> TitleCard(r, r.typeOr(t.type), marks, t.nav, "related", onMenu = t.openCard) }
    }
}

// ---- TV ----

/** What it's about, in the few lines there's room for. When that isn't all of it, OK opens the rest. */
@Composable
private fun TvStory(title: String, story: String, lines: Int, size: TextUnit, line: TextUnit, modifier: Modifier, /** Takes up all its lines even when short, so what's below stays still as it changes. */ steady: Boolean = false) {
    var cut by remember(story) { mutableStateOf(false) }
    var whole by remember { mutableStateOf(false) }
    // Moved out by the room its outline takes, so the words line up with everything else.
    Focusable(modifier.offset(x = (-7).dp).widthIn(max = 514.dp), shape = RoundedCornerShape(8.dp), zoom = 1f, memoryKey = "story", enabled = cut, onClick = { whole = true }) { focused ->
        Text(
            story, color = if (focused) C.text else C.textSecondary, fontSize = size, lineHeight = line, minLines = if (steady) lines else 1, maxLines = lines, overflow = TextOverflow.Ellipsis,
            onTextLayout = { cut = it.hasVisualOverflow }, modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
        )
    }
    if (whole) Menu(title, { whole = false }) {
        Text(story, color = C.text, fontSize = 15.sp, lineHeight = 22.sp, modifier = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 14.dp))
        MenuItem("Close") { whole = false }
    }
}

/** The services it's on, as their logos. The ones with their app on this TV come first, and open it. */
@Composable
private fun StreamingOn(t: Title, label: String, color: Color, most: Int, modifier: Modifier) {
    if (t.streaming.isEmpty()) return
    val ctx = LocalContext.current
    // Not from a kids profile: what's in there isn't kept to its limits.
    val may = t.app.profile.value?.kids == null
    val apps by produceState(emptyMap<Int, StreamingApp>(), t.streaming, may) { value = if (may) withContext(Dispatchers.IO) { StreamingApps.on(ctx, t.streaming) } else emptyMap() }
    val shown = remember(t.streaming, apps) {
        // Two plans of one service open the same app.
        val (here, rest) = t.streaming.partition { it.id in apps }
        (here.distinctBy { apps[it.id]?.name } + rest).take(most)
    }
    var on by remember { mutableStateOf<Provider?>(null) }
    Row(modifier, Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        Text(label, color = color, fontSize = 13.sp, maxLines = 1)
        shown.forEach { p ->
            key(p.id) {
                val app = apps[p.id]
                Focusable(Modifier.size(34.dp).onFocusChanged { if (it.isFocused) on = p else if (on == p) on = null }, RoundedCornerShape(9.dp), zoom = 1.12f, memoryKey = "stream-${p.id}", enabled = app != null, onClick = {
                    if (app != null && runCatching { ctx.startActivity(app.open) }.isFailure) Toast.makeText(ctx, "Couldn’t open ${app.name}", Toast.LENGTH_SHORT).show()
                }) { AsyncImage(Img.badge(p.logoPath), p.name, Modifier.fillMaxSize().background(C.surfaceAlt)) }
            }
        }
        on?.let { apps[it.id] }?.let { Text("Open ${it.name}", color = C.text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1) }
    }
}

/** Nearly a whole screen tall? Then exactly one, so the next heading isn't sliced by the bottom edge. */
@Composable
private fun Modifier.noSliver(): Modifier {
    val screen = androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp
    return layout { m, c ->
        val p = m.measure(c)
        val all = screen.dp.roundToPx()
        layout(p.width, if (p.height in all - 36.dp.roundToPx()..all) all else p.height) { p.place(0, 0) }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun TvDetail(t: Title) {
    val d = t.d
    BoxWithConstraints(Modifier.fillMaxSize()) {
        HeroArt(d.backdropPath)
        val list = rememberLazyListState()
        // A show's title, buttons, seasons and episodes all share the first screenful.
        val show = !t.movie && t.seasons.isNotEmpty()
        /** The episode the remote is on: its story is shown instead of the show's. */
        val onEpisode = remember { mutableStateOf<Episode?>(null) }
        // Between the buttons and the episodes the seasons come first, even from further right than they reach.
        val tabs = remember { FocusRequester() }
        fun Modifier.toSeasons(way: FocusDirection) = focusProperties { onExit = { if (requestedFocusDirection == way) tabs.requestFocus() } }.focusGroup()
        CompositionLocalProvider(LocalBringIntoViewSpec provides rememberPageSnap(list, 56.dp)) {
            LazyColumn(Modifier.fillMaxSize().fadeEdges(list, top = false), list, contentPadding = PaddingValues(bottom = 28.dp)) {
                item(key = "top") { Column(if (show) Modifier.noSliver() else Modifier) {
                    Column(Modifier.padding(start = SIDE_TV, end = SIDE_TV, top = if (show) 24.dp else 44.dp, bottom = if (show) 4.dp else 14.dp)) {
                        Column {
                            val narrow = Modifier.widthIn(max = 500.dp) // all but the line of facts, which stays one line
                            TitleLogo(d.logo(), d.label, Modifier.width(300.dp).height(if (show) 72.dp else if (t.notice != null) 80.dp else 90.dp)) {
                                Text(d.label, color = C.text, fontSize = 30.sp, lineHeight = 34.sp, fontWeight = FontWeight.ExtraBold, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = narrow)
                            }
                            Row(Modifier.padding(top = 9.dp), Arrangement.spacedBy(13.dp), Alignment.CenterVertically) {
                                @Composable fun fact(s: String?) { if (s != null) Text(s, color = C.text, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold, maxLines = 1) }
                                fact(d.year)
                                t.contentRating?.let { AgeBadge(t.app, t.type, it, d.label, t.region) }
                                fact(if (t.movie) minutes(d.runtime) else seasonCount(d.numberOfSeasons))
                                if (!t.movie) fact(d.networks.firstOrNull()?.name)
                                scores(t).forEach { ScoreMark(it) }
                            }
                            val kind = d.genres.take(4).joinToString("  /  ") { it.name }
                            if (kind.isNotEmpty()) Text(kind, color = C.textSecondary, fontSize = 13.sp, lineHeight = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = narrow.padding(top = 3.dp))
                            val e = onEpisode.value?.takeIf { it.overview.orEmpty().isNotBlank() }
                            (e?.overview ?: d.overview ?: "").takeIf { it.isNotBlank() || (show && t.episodes?.any { x -> x.overview.orEmpty().isNotBlank() } == true) }
                                ?.let { TvStory(if (e != null) "S${e.season} E${e.episode} · ${e.name}" else d.label, it, (if (show) 3 else 4) - (if (t.notice != null) 1 else 0) - (if (t.savedNote != null && t.notice == null) 1 else 0), if (show) 13.sp else 14.sp, if (show) 18.sp else 19.sp, Modifier.padding(top = if (show) 5.dp else 9.dp), show) }
                        }
                        t.notice?.let { CinemaCard(it, Modifier.padding(top = if (show) 8.dp else 14.dp)) }
                        ServerNote(t.savedNote, Modifier.padding(top = if (show) 6.dp else 10.dp))
                        // Scrolls only if a long label needs it; moved out by the room its first highlight takes.
                        Box(if (show) Modifier.toSeasons(FocusDirection.Down) else Modifier) {
                            Row(Modifier.padding(top = if (show) 10.dp else if (t.notice != null) 12.dp else 18.dp).offset(x = (-4).dp).horizontalScroll(rememberScrollState()).padding(4.dp).focusRestorer().focusGroup(), Arrangement.spacedBy(10.dp)) {
                                ActionButton(t.mainLabel, Ion.play, primary = true, memoryKey = "play", initial = t.from == null, onLongClick = t.holdPlay) { t.play() }
                                t.again?.let { ActionButton("Start over", Ion.refresh, memoryKey = "again") { t.play(it) } }
                                if (t.canChoose) ActionButton("Choose release", Ion.list, memoryKey = "choose") { t.choose() }
                                if (t.canList) ActionButton(if (t.inList) "In My List" else "My List", if (t.inList) Ion.checkmark else Ion.add, memoryKey = "mylist", onLongClick = t.holdList) { t.toggleList() }
                                if (t.movie) ActionButton(if (t.watched) "Watched" else "Mark watched", if (t.watched) Ion.eye else Ion.eyeOutline, memoryKey = "watched") { t.toggleWatched() }
                                else if (t.seasons.isNotEmpty()) ActionButton(if (t.seriesSeen) "Watched" else "Mark watched", if (t.seriesSeen) Ion.eye else Ion.eyeOutline, busy = t.marking, memoryKey = "watched") { t.openWatched() }
                                if (t.hasMore) ActionButton("More", Ion.ellipsisHorizontal, memoryKey = "more") { t.openMore() }
                                // A show's page has no room for another line.
                                if (show) StreamingOn(t, "Also on", C.text, 4, Modifier.align(Alignment.CenterVertically).padding(start = 8.dp))
                            }
                        }
                        if (!show) StreamingOn(t, "Also streaming on", C.textSecondary, 6, Modifier.padding(top = 14.dp).focusRestorer().focusGroup())
                    }
                    if (show) {
                        SeasonTabs(t, tabs)
                        Box(Modifier.toSeasons(FocusDirection.Up)) { key(t.season) {
                            val eps = t.episodes
                            // As tall as the episodes will be, so nothing jumps when they arrive.
                            if (eps == null) Box(Modifier.fillMaxWidth().height(175.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = C.brand) }
                            else if (eps.isEmpty()) Text("No episodes listed.", color = C.textMuted, modifier = Modifier.padding(horizontal = SIDE_TV, vertical = 12.dp))
                            else {
                                val opened = t.from?.takeIf { it.first == t.season }
                                val at = eps.indexOfFirst { if (opened != null) it.episode == opened.second else it.season == t.next?.season && it.episode == t.next.episode }.coerceAtLeast(0)
                                MediaRow(null, eps, { "${it.id}" }, state = rememberLazyListState(at)) { i, e -> TvEpisode(t, e, opened != null && i == at) { on -> if (on) onEpisode.value = e else if (onEpisode.value?.id == e.id) onEpisode.value = null } }
                            }
                        } }
                    }
                } }
                val people = tvPeople(t.cast, t.directors, t.writers)
                if (people.isNotEmpty()) item(key = "people") {
                    MediaRow("Cast & Crew", people, { "${it.first.id}" }, fromStart = true) { _, (p, role) -> PosterCard(p.name, Img.poster(p.profilePath), role.ifEmpty { null }, memoryKey = "person-${p.id}") { t.nav.go(Screen.Person(p.id)) } }
                }
                collection(t.collection, t)
                if (panels(t).isNotEmpty() || t.keywords.isNotEmpty()) item(key = "facts") { TvFacts(t) }
                related(t)
            }
        }
    }
}

/** "5 Jan 2024", or "Airs 5 Jan 2027" when it isn't out yet. */
private fun airs(e: Episode, aired: Boolean): String? = longDate(e.airDate)?.let { if (aired) it else "Airs $it" }

@Composable
private fun TvEpisode(t: Title, e: Episode, initial: Boolean, onSelect: (Boolean) -> Unit) {
    val p = t.progressOf(e.season, e.episode)
    val aired = e.airDate == null || e.airDate <= t.today
    DisposableEffect(e.id) { onDispose { onSelect(false) } }
    Column(Modifier.width(200.dp).alpha(if (aired) 1f else 0.55f)) {
        Focusable(Modifier.fillMaxWidth().aspectRatio(16f / 9f).onFocusChanged { onSelect(it.hasFocus) }, memoryKey = "ep-${e.id}", initial = initial, onLongClick = { t.openMenu(e) }, onClick = { if (aired) t.play(t.request(e.season, e.episode, e)) else t.openEpisode(e) }) { focused ->
            Box(Modifier.fillMaxSize().background(C.surfaceAlt), contentAlignment = Alignment.Center) {
                if (e.stillPath != null) AsyncImage(Img.still(e.stillPath), e.name, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) else Icon(Ion.tvOutline, 30.dp, C.textMuted)
                if (p?.watched == true) RoundMark(Mark.Watched, Modifier.align(Alignment.TopEnd).padding(7.dp))
                if (t.isSaved(e)) Box(Modifier.align(Alignment.TopStart).padding(7.dp).size(22.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.7f)), contentAlignment = Alignment.Center) { Icon(Ion.serverOutline, 13.dp, C.success, label = "On the server") }
                if (p != null && !p.watched && p.duration > 0) CardProgress((p.position / p.duration).toFloat(), focused)
            }
        }
        Text("${e.episode}. ${e.name}", color = C.text, fontSize = 14.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 8.dp))
        val state = if (p?.watched == true) "Watched" else if (p != null && p.position > 0) timeLeft(p) else null
        val sub = listOfNotNull(if (t.isSaved(e)) "Saved" else null, state, airs(e, aired), if (state == null || p?.watched == true) minutes(e.runtime) else null).filter { it.isNotEmpty() }.joinToString(" · ")
        if (sub.isNotEmpty()) Text(sub, color = C.textSecondary, fontSize = 13.sp, lineHeight = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

private fun facts(t: Title): List<Triple<String, String, String>> {
    val d = t.d
    val language = d.originalLanguage?.let { languageName(it) }?.ifEmpty { null }
    val from = if (t.ratings?.mdblist == true) listOf(Triple(Ion.star, "Ratings", "Data via MDBList")) else emptyList()
    return from + if (t.movie) listOfNotNull(
        d.companies.firstOrNull()?.let { Triple(Ion.filmOutline, "Studio", it.name) },
        d.status?.let { Triple(Ion.informationCircleOutline, "Status", it) },
        language?.let { Triple(Ion.globeOutline, "Original Language", it) },
        d.countries.firstOrNull()?.let { Triple(Ion.flagOutline, "Production Country", it.name) },
        money(d.budget)?.let { Triple(Ion.cashOutline, "Budget", it) },
        money(d.revenue)?.let { Triple(Ion.ticketOutline, "Box Office", it) },
    ) else listOfNotNull(
        d.networks.firstOrNull()?.let { Triple(Ion.tvOutline, "Network", it.name) },
        d.companies.firstOrNull()?.let { Triple(Ion.filmOutline, "Studio", it.name) },
        d.status?.let { Triple(Ion.informationCircleOutline, "Status", it) },
        longDate(d.firstAirDate)?.let { Triple(Ion.calendarOutline, "First Aired", it) },
        longDate(d.lastAirDate)?.let { Triple(Ion.calendarOutline, if (d.status == "Ended" || d.status == "Canceled") "Last Aired" else "Latest Episode", it) },
        d.numberOfSeasons?.let { Triple(Ion.albumsOutline, "Seasons", "$it") },
        language?.let { Triple(Ion.globeOutline, "Original Language", it) },
        d.countries.firstOrNull()?.let { Triple(Ion.flagOutline, "Production Country", it.name) },
    )
}

/** Theaters / digital / physical dates: the US ones, else the first country listed. */
private fun releases(d: Detail): List<Triple<String, String, String>> {
    val all = d.releaseDates?.results.orEmpty()
    val dates = (all.find { it.country == "US" } ?: all.firstOrNull())?.dates.orEmpty()
    fun first(vararg types: Int) = dates.filter { it.type in types }.minOfOrNull { it.date }?.let { longDate(it) } ?: "Unknown"
    return listOf(Triple(Ion.filmOutline, "Theatres", first(2, 3)), Triple(Ion.cloudOutline, "Digital", first(4)), Triple(Ion.discOutline, "Physical", first(5)))
}

/** What isn't already at the top of the page, in panels side by side. The web app's is TvDetails in src/tv/TvTitle.tsx. */
private fun panels(t: Title): List<Pair<String, List<Triple<String, String, String>>>> {
    val d = t.d
    fun fact(icon: String, label: String, value: String?) = value?.ifBlank { null }?.let { Triple(icon, label, it) }
    val status = fact(Ion.informationCircleOutline, "Status", d.status)
    val about = listOfNotNull(
        fact(Ion.businessOutline, "Studio", d.companies.firstOrNull()?.name?.takeIf { t.movie || it != d.networks.firstOrNull()?.name }),
        fact(Ion.globeOutline, "Language", d.originalLanguage?.let { languageName(it) }),
        fact(Ion.flagOutline, "Country", d.countries.firstOrNull()?.name),
        fact(Ion.cashOutline, "Budget", money(d.budget)),
        fact(Ion.ticketOutline, "Box office", money(d.revenue)),
        // A film that's out says so with its dates.
        status?.takeIf { t.movie && d.status != "Released" },
    )
    val dates = if (t.movie) releases(d).filter { it.third != "Unknown" }.map { Triple(it.first, when (it.second) { "Theatres" -> "In cinemas"; "Physical" -> "Disc"; else -> it.second }, it.third) }
    else listOfNotNull(
        fact(Ion.calendarOutline, "First aired", longDate(d.firstAirDate)),
        fact(Ion.tvOutline, if (d.status == "Ended" || d.status == "Canceled") "Last aired" else "Latest episode", longDate(d.lastAirDate)),
        status,
    )
    return listOf((if (t.movie) "Release dates" else "On air") to dates, "About" to about).filter { it.second.isNotEmpty() }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TvFacts(t: Title) {
    val all = panels(t)
    // Focusable so the remote can scroll down to it.
    Focusable(Modifier.fillMaxWidth().padding(start = SIDE_TV - 10.dp, end = SIDE_TV - 10.dp, bottom = 14.dp), zoom = 1f, shape = RoundedCornerShape(18.dp), memoryKey = "facts", onClick = {}) {
        Column(Modifier.padding(10.dp), Arrangement.spacedBy(10.dp)) {
            Text("Details", color = C.text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
            Row(Modifier.height(IntrinsicSize.Min), Arrangement.spacedBy(14.dp)) {
                @Composable fun panel(title: String, inside: @Composable ColumnScope.() -> Unit) =
                    Column(Modifier.weight(1f, fill = false).widthIn(max = 400.dp).fillMaxWidth().fillMaxHeight().clip(RoundedCornerShape(14.dp)).background(C.surface).padding(14.dp), Arrangement.spacedBy(11.dp)) {
                        Text(title, color = C.text, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold)
                        inside()
                    }
                all.forEach { (title, facts) ->
                    panel(title) {
                        facts.forEach { (icon, label, value) ->
                            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                                Icon(icon, 16.dp, C.brand)
                                Text(label, color = C.textSecondary, fontSize = 13.sp, lineHeight = 17.sp, maxLines = 1)
                                Text(value, color = C.text, fontSize = 13.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.End, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                            }
                        }
                    }
                }
                if (t.keywords.isNotEmpty()) panel("Themes") {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        t.keywords.take(8).forEach { Text(it, color = C.textSecondary, fontSize = 12.sp, lineHeight = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(C.surfaceAlt).padding(horizontal = 9.dp, vertical = 4.dp)) }
                    }
                }
            }
            if (t.ratings?.mdblist == true) Text("Ratings data via MDBList", color = C.textMuted, fontSize = 12.sp, lineHeight = 16.sp)
        }
    }
}

// ---- Phone ----

@Composable
private fun Block(title: String?, content: @Composable ColumnScope.() -> Unit) = Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(C.surface).padding(16.dp)) {
    if (title != null) Text(title, color = C.text, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(bottom = 8.dp))
    content()
}

/** Holding Play. A menu, so the OK still being held can't press something on the next page. */
@Composable
private fun PlayMenu(title: String, onDismiss: () -> Unit, onChoose: () -> Unit) = Menu(title, onDismiss) { MenuItem("Choose release", icon = Ion.list) { onDismiss(); onChoose() } }

/** Play on a phone, with Start over beside it when you're part-way through. */
@Composable
private fun PlayRow(label: String, onHold: () -> Unit, startOver: (() -> Unit)?, modifier: Modifier = Modifier, onPlay: () -> Unit) = Row(modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
    ActionButton(label, Ion.play, primary = true, modifier = Modifier.weight(1f), onLongClick = onHold, onClick = onPlay)
    // No picture: a long "1h 57m left" needs the room.
    if (startOver != null) ActionButton("Start over", primary = true, fill = C.surface, textSize = 13.sp, onClick = startOver)
}

/**
 * The small buttons under Play, one row of them. On a phone the icon goes above a short label, so all
 * five fit; `full` is what it's called where there's room, and what's read aloud.
 */
@Composable
private fun PageButton(label: String, icon: String, modifier: Modifier, iconTint: Color? = null, busy: Boolean = false, full: String = label, onLongClick: (() -> Unit)? = null, onClick: () -> Unit) {
    val width = LocalConfiguration.current.screenWidthDp
    if (width >= 1000) return ActionButton(full.removeSuffix(" options"), icon, modifier = modifier, iconTint = iconTint, busy = busy, onLongClick = onLongClick, onClick = onClick)
    val roomy = width >= 680
    Focusable(modifier, enabled = !busy, shape = RoundedCornerShape(10.dp), onLongClick = onLongClick, onClick = onClick) {
        Column(Modifier.fillMaxWidth().background(C.surface).padding(horizontal = 2.dp, vertical = 9.dp), Arrangement.spacedBy(5.dp), Alignment.CenterHorizontally) {
            Box(Modifier.size(20.dp), contentAlignment = Alignment.Center) { if (busy) CircularProgressIndicator(Modifier.size(16.dp), color = C.text, strokeWidth = 2.dp) else Icon(icon, 19.dp, iconTint ?: C.text, label = full.takeIf { it != label && !roomy }) }
            Text(if (roomy) full.removeSuffix(" options") else label, color = C.text, fontSize = if (roomy) 13.sp else 11.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** Holding My List: yours, or someone else's. */
@Composable
private fun ListsMenu(t: Title, close: () -> Unit) = Menu(t.d.label, close) {
    MenuItem(if (t.inList) "Remove from My List" else "Add to My List", icon = if (t.inList) Ion.checkmark else Ion.add, feel = if (t.inList) Haptics::tap else Haptics::done) { close(); t.toggleList() }
    MenuItem("Add to someone else’s list", "Puts it in their My List", icon = Ion.personAddOutline) { close(); t.openOthers() }
}

/** What isn't needed often enough for a button of its own. */
@Composable
private fun MoreMenu(t: Title, close: () -> Unit) = Menu(t.d.label, close) {
    if (t.canKeep) MenuItem(if (t.keep!!.title == null) "Keep on server" else "Kept on the server", t.keep.title?.let { keepText(it) } ?: "Saves it to your drive, so it’s there even if Usenet loses it", icon = Ion.serverOutline, tint = if ((t.keep.title?.ready ?: 0) > 0) C.success else C.textSecondary) { close(); t.openKeep() }
    if (t.canAddForOthers) MenuItem("Add to someone else’s list", "Puts it in their My List", icon = Ion.personAddOutline) { close(); t.openOthers() }
    if (t.app.canHide) MenuItem("Hide from kids", "They won’t see it anywhere", icon = Ion.eyeOffOutline) { close(); t.openHide() }
    if (LocalTv.current && t.d.posterPath != null) MenuItem("Posters", icon = Ion.imageOutline) { close(); t.nav.go(Screen.Gallery(t.type, t.id, t.d.label)) }
}

@Composable
private fun PhoneDetail(t: Title) {
    val d = t.d
    var allCast by rememberSaveable { mutableStateOf(false) }
    LazyColumn(Modifier.fillMaxSize(), rememberLazyListState(if (t.from != null) 2 else 0), contentPadding = PaddingValues(bottom = LocalClearance.current)) {
        item(key = "hero") {
            Box(Modifier.fillMaxWidth()) {
                AsyncImage(Img.backdrop(d.backdropPath), null, Modifier.matchParentSize().drawWithContent { drawContent(); drawRect(Brush.verticalGradient(listOf(Color.Transparent, C.background))) }, contentScale = ContentScale.Crop)
                Column(Modifier.statusBarsPadding()) {
                    Focusable(Modifier.padding(start = 12.dp, top = 4.dp), shape = CircleShape, onClick = { t.nav.back() }) { Box(Modifier.size(38.dp).background(Color.Black.copy(alpha = 0.4f)), contentAlignment = Alignment.Center) { Icon(Ion.arrowBack, 22.dp, C.text, label = "Back") } }
                    Row(Modifier.padding(16.dp).padding(top = 56.dp), Arrangement.spacedBy(14.dp), Alignment.Bottom) {
                        Focusable(Modifier.width(92.dp).height(138.dp), enabled = d.posterPath != null, onClick = { t.nav.go(Screen.Gallery(t.type, t.id, d.label)) }) { AsyncImage(Img.poster(d.posterPath), "Posters", Modifier.fillMaxSize().background(C.surfaceAlt), contentScale = ContentScale.Crop) }
                        Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp)) {
                            Text(d.label, color = C.text, fontSize = 20.sp, lineHeight = 25.sp, fontWeight = FontWeight.ExtraBold)
                            Text(listOfNotNull(d.year, minutes(t.runtime), if (t.movie) null else seasonCount(d.numberOfSeasons)).joinToString(" · "), color = C.textSecondary, fontSize = 13.sp)
                            if (d.genres.isNotEmpty()) Text(d.genres.joinToString(" · ") { it.name }, color = C.textSecondary, fontSize = 13.sp, lineHeight = 17.sp)
                            FlowRow(Modifier.padding(top = 3.dp), Arrangement.spacedBy(11.dp), Arrangement.spacedBy(7.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                                val open = LocalUriHandler.current
                                t.contentRating?.let { AgeBadge(t.app, t.type, it, d.label, t.region) }
                                scores(t).forEach { s -> Focusable(zoom = 1f, shape = RoundedCornerShape(4.dp), enabled = t.grown, onClick = { SteppedOut.open { open.openUri(s.url) } }) { ScoreMark(s) } }
                            }
                        }
                    }
                }
            }
        }
        item(key = "actions") {
            val haptics = rememberHaptics()
            Column(Modifier.padding(16.dp), Arrangement.spacedBy(10.dp)) {
                t.notice?.let { CinemaCard(it, Modifier.fillMaxWidth()) }
                ServerNote(t.savedNote, onClick = if (t.canKeep) t.openKeep else null)
                PlayRow(t.mainLabel, t.holdPlay, t.again?.let { { t.play(it) } }) { t.play() }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    val each = Modifier.weight(1f)
                    if (t.canChoose) PageButton("Releases", Ion.list, each, full = "Choose release") { t.choose() }
                    if (t.canList) PageButton("My List", if (t.inList) Ion.checkmark else Ion.add, each, iconTint = if (t.inList) C.success else null, onLongClick = t.holdList) { if (t.inList) haptics.tap() else haptics.done(); t.toggleList() }
                    if (t.movie) PageButton("Watched", if (t.watched) Ion.eye else Ion.eyeOutline, each, iconTint = if (t.watched) C.success else null, full = if (t.watched) "Watched" else "Mark watched") { if (t.watched) haptics.tap() else haptics.done(); t.toggleWatched() }
                    else if (t.seasons.isNotEmpty()) PageButton("Watched", if (t.seriesSeen) Ion.eye else Ion.eyeOutline, each, iconTint = if (t.seriesSeen) C.success else null, busy = t.marking, full = if (t.seriesSeen) "Watched" else "Mark watched") { t.openWatched() }
                    val season = t.seasons.find { it.number == t.season }
                    if (t.movie || (season != null && t.aired(season) > 0)) {
                        val (words, tint) = downloadShort(if (t.movie) listOfNotNull(t.here[null to null]) else t.hereIn(season!!.number))
                        PageButton(words, if (tint == C.success) Ion.checkmarkCircle else Ion.downloadOutline, each, iconTint = tint, full = if (words != "Download") words else if (t.movie) "Download" else "Download ${seasonName(season!!)}") { t.openDownload(null) }
                    }
                    if (t.hasMore) PageButton("More", Ion.ellipsisHorizontal, each, full = "More options") { t.openMore() }
                }
                if (t.resuming && t.movieProgress!!.duration > 0) Box(Modifier.fillMaxWidth().height(4.dp).clip(CircleShape).background(C.surfaceAlt)) { Box(Modifier.fillMaxHeight().fillMaxWidth((t.movieProgress.position / t.movieProgress.duration).toFloat().coerceIn(0f, 1f)).background(C.brand)) }
            }
        }
        if (!t.movie && t.seasons.isNotEmpty()) {
            item(key = "seasons") { SeasonTabs(t) }
            val eps = t.episodes
            if (eps == null) item(key = "wait") { Box(Modifier.fillMaxWidth().padding(20.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = C.brand) } }
            else items(eps, key = { "ep-${it.id}" }) { e -> PhoneEpisode(t, e) }
        }
        d.overview?.takeIf { it.isNotBlank() }?.let { o -> item(key = "overview") { Block("Overview") { Text(o, color = C.textSecondary, fontSize = 14.sp, lineHeight = 20.sp) } } }
        item(key = "details") {
            Block("Details") {
                if (t.movie) Row(Modifier.padding(bottom = 12.dp)) {
                    releases(d).forEach { (icon, label, value) ->
                        Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp), Alignment.CenterHorizontally) { Icon(icon, 20.dp, C.brand); Text(label, color = C.textSecondary, fontSize = 12.sp); Text(value, color = C.text, fontSize = 13.sp, fontWeight = FontWeight.Bold) }
                    }
                }
                facts(t).forEach { (icon, label, value) ->
                    Hairline()
                    Row(Modifier.padding(vertical = 9.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
                        Icon(icon, 16.dp, C.brand)
                        Text(label, color = C.textSecondary, fontSize = 13.sp)
                        Text(value, color = C.text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
                    }
                }
                if (t.streaming.isNotEmpty()) {
                    Hairline()
                    Row(Modifier.padding(top = 9.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
                        Icon(Ion.playCircleOutline, 16.dp, C.brand)
                        Text("Streaming on", color = C.textSecondary, fontSize = 13.sp)
                        FlowRow(Modifier.weight(1f), Arrangement.spacedBy(8.dp, Alignment.End), Arrangement.spacedBy(8.dp)) { t.streaming.forEach { p -> AsyncImage(Img.badge(p.logoPath), p.name, Modifier.size(34.dp).clip(RoundedCornerShape(9.dp)).background(C.surfaceAlt)) } }
                    }
                }
            }
        }
        if (t.keywords.isNotEmpty()) item(key = "tags") { Block("Tags") { Text(t.keywords.joinToString("  ·  "), color = C.textSecondary, fontSize = 13.sp, lineHeight = 21.sp) } }
        if (t.cast.isNotEmpty() || t.directors.isNotEmpty() || t.writers.isNotEmpty()) item(key = "cast") {
            Block("Cast & Crew") {
                PeopleGroup(if (t.directors.size > 1) "Directors" else "Director", t.directors.take(6), t.nav) { null }
                PeopleGroup(if (t.writers.size > 1) "Writers" else "Writer", t.writers.take(6), t.nav) { null }
                PeopleGroup("Cast", if (allCast) t.cast else t.cast.take(6), t.nav) { it.part }
                if (t.cast.size > 6) Focusable(Modifier.align(Alignment.CenterHorizontally).padding(top = 8.dp), zoom = 1f, onClick = { allCast = !allCast }) { Text(if (allCast) "Show Less" else "Show All (${t.cast.size})", color = C.brand, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)) }
            }
        }
        collection(t.collection, t)
        item(key = "gap") { Spacer(Modifier.height(18.dp)) }
        related(t)
    }
}

@Composable
private fun PeopleGroup(label: String, people: List<Credit>, nav: Nav, part: (Credit) -> String?) {
    if (people.isEmpty()) return
    Text(label, color = C.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 10.dp, bottom = 8.dp))
    people.chunked(2).forEach { pair ->
        Row(Modifier.padding(bottom = 12.dp), Arrangement.spacedBy(12.dp)) {
            pair.forEach { p ->
                Focusable(Modifier.weight(1f), zoom = 1f, onClick = { nav.go(Screen.Person(p.id)) }) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        AsyncImage(Img.face(p.profilePath), null, Modifier.size(40.dp).clip(CircleShape).background(C.surfaceAlt), contentScale = ContentScale.Crop)
                        Column(Modifier.weight(1f)) {
                            Text(p.name, color = C.text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            part(p)?.takeIf { it.isNotEmpty() }?.let { Text(it, color = C.textSecondary, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        }
                    }
                }
            }
            if (pair.size == 1) Spacer(Modifier.weight(1f))
        }
    }
}

@Composable
private fun PhoneEpisode(t: Title, e: Episode) {
    val p = t.progressOf(e.season, e.episode)
    val watched = p?.watched == true
    val aired = e.airDate == null || e.airDate <= t.today
    Focusable(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 10.dp).fillMaxWidth().alpha(if (aired) 1f else 0.45f), shape = RoundedCornerShape(12.dp), onLongClick = { t.openMenu(e) }, onClick = { t.openEpisode(e) }) {
        Row(Modifier.fillMaxWidth().background(C.surface).padding(10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            // The picture plays; the rest of the row opens the episode's page.
            Focusable(Modifier.width(124.dp).height(70.dp), shape = RoundedCornerShape(8.dp), enabled = aired, onLongClick = { t.openMenu(e) }, onClick = { t.play(t.request(e.season, e.episode, e)) }) { Box(Modifier.fillMaxSize().background(C.surfaceAlt)) {
                AsyncImage(Img.still(e.stillPath), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                if (watched) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.55f)), contentAlignment = Alignment.Center) { Icon(Ion.checkmarkCircle, 26.dp, C.success) }
                if (aired && !watched) Box(Modifier.align(Alignment.Center).size(28.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.55f)), contentAlignment = Alignment.Center) { Icon(Ion.play, 14.dp, Color.White, label = "Play episode ${e.episode}") }
                if (p != null && !watched && p.duration > 0) ProgressLine((p.position / p.duration).toFloat(), Modifier.align(Alignment.BottomStart))
            } }
            Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
                Text("${e.episode}. ${e.name}", color = if (watched) C.textSecondary else C.text, fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val facts = listOfNotNull(airs(e, aired), minutes(e.runtime)).joinToString(" · ")
                    t.downloadOf(e)?.let { x -> if (x.state == Dl.READY || x.percent == 0) Icon(Ion.downloadOutline, 13.dp, downloadTint(x), Modifier.padding(end = 5.dp), label = if (x.state == Dl.READY) "On this device" else "Downloading") else Text("${x.percent}% · ", color = downloadTint(x), fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                    if (t.isSaved(e)) { Icon(Ion.serverOutline, 12.dp, C.success, Modifier.padding(end = 4.dp), label = "On the server"); Text("Saved · ", color = C.success, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                    if (watched) Text(if (facts.isNotEmpty()) "Watched · " else "Watched", color = C.success, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    Text(facts, color = C.textMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                e.overview?.takeIf { it.isNotBlank() }?.let { Text(it, color = C.textSecondary, fontSize = 12.sp, lineHeight = 16.sp, maxLines = 2, overflow = TextOverflow.Ellipsis) }
            }
            Focusable(shape = CircleShape, onClick = { t.openMenu(e) }) { Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) { Icon(Ion.ellipsisVertical, 20.dp, C.textSecondary, label = "Episode options") } }
        }
    }
}

private fun scores(t: Title) = scoresOf(t.ratings, t.d, t.type, t.id, t.base.imdbId)

// ---- One episode ----

/** Everything about an episode: the whole description, its rating, who made it and who guest-stars. */
@Composable
fun EpisodeScreen(app: AppState, nav: Nav, s: Screen.Episode) {
    val watch by app.watch.state.collectAsState()
    val region by app.prefs.region.collectAsState()
    var detail by keep("detail") { mutableStateOf(app.tmdb.peek("tv", s.show)) }
    var episodes by keep("episodes") { mutableStateOf<List<Episode>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(attempt) {
        error = null
        try {
            if (detail == null) detail = app.tmdb.detail("tv", s.show, full = true)
            if (episodes == null) episodes = app.tmdb.season(s.show, s.season).episodes
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Couldn’t load this episode" }
    }
    val d = detail
    val list = episodes
    val e = list?.find { it.episode == s.episode }
    if (d == null || e == null) {
        if (error != null) Page("", { nav.back() }) { Problem(error!!) { attempt++ } }
        else if (d != null && list != null) Page(d.label, { nav.back() }) { Text("No details for this episode yet.", color = C.textMuted, fontSize = 14.sp, modifier = Modifier.padding(horizontal = side(), vertical = 20.dp)) }
        else Loading()
        return
    }
    // The episode's own content rating and IMDb score; null until they've been looked for.
    val sections by app.sections.collectAsState()
    var own by keep("own") { mutableStateOf<EpisodeRatings?>(null) }
    val imdb = if (sections.isOn("omdb")) d.imdbId ?: d.externalIds?.imdbId else null
    LaunchedEffect(imdb) { own = if (imdb == null) EpisodeRatings() else app.server.episodeRatings(imdb, s.season, s.episode) }
    val here = rememberHere(app, "tv", s.show)
    var download by remember { mutableStateOf(false) }
    val keeping = rememberKeep(app, "tv:${s.show}")
    var keepMenu by remember { mutableStateOf(false) }
    val t = Title(app, nav, "tv", s.show, d, watch, emptyList(), null, emptyList(), s.season, {}, list, {}, {}, false, region, keep = keeping.info, here = here)
    val seasonName = if (s.season == 0) "Specials" else "Season ${s.season}"
    fun openSeason() = nav.go(Screen.Detail("tv", s.show, s.season, s.episode))
    if (keepMenu) keeping.info?.let { KeepMenu(app, nav, it, "tv:${s.show}", d.label, d.year?.toIntOrNull(), d.posterPath, s.season, s.episode, { keepMenu = false }) { keeping.reload() } }
    // My List is for whole shows, so it's on the show's page, which the season button opens.
    val saved = t.keptItem(e)
    if (download) DownloadFor(t, e) { download = false }
    val tv = LocalTv.current
    val aired = e.airDate == null || e.airDate <= t.today
    val p = t.progressOf(e.season, e.episode)
    val watched = p?.watched == true
    val begun = p != null && !watched && p.position > 0
    val directors = e.crew.filter { "Director" in it.allJobs }.distinctBy { it.id }
    val writers = e.crew.filter { c -> c.allJobs.any { it in setOf("Writer", "Screenplay", "Story", "Teleplay") } }.distinctBy { it.id }
    val guests = e.guests.distinctBy { it.id }
    val picture = e.stillPath ?: d.backdropPath
    var allGuests by rememberSaveable { mutableStateOf(false) }
    val marks = if (own == null) emptyList() else episodeScores(own?.imdb, e.voteAverage, s.show, e.season, e.episode, d.imdbId ?: d.externalIds?.imdbId)
    val request = t.request(e.season, e.episode, e)
    val playLabel = if (begun) "Resume" else "Play"
    val again = if (begun) request.copy(startAt = 0.0) else null
    var playMenu by remember { mutableStateOf(false) }
    if (playMenu) PlayMenu("S${e.season} E${e.episode} · ${e.name}", { playMenu = false }) { t.choose(request) }
    val haptics = rememberHaptics()
    fun mark() { if (watched) haptics.tap() else haptics.done(); app.watch.markWatched(request.copy(release = null).progressBase, !watched) }
    val at = list.indexOf(e)
    val before = list.getOrNull(at - 1)
    val after = list.getOrNull(at + 1)
    fun turn(x: Episode) = nav.swap(Screen.Episode(s.show, x.season, x.episode))
    val words: @Composable () -> Unit = {
        Text(d.label, color = C.textSecondary, fontSize = if (tv) 15.sp else 14.sp, fontWeight = FontWeight.SemiBold)
        Text(e.name, color = C.text, fontSize = if (tv) 30.sp else 22.sp, lineHeight = if (tv) 34.sp else 28.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(top = 4.dp))
        Text("$seasonName  ·  Episode ${e.episode}", color = C.brand, fontSize = if (tv) 14.sp else 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 6.dp))
        // The same line as the show's page.
        FlowRow(Modifier.padding(top = 9.dp), Arrangement.spacedBy(if (tv) 13.dp else 11.dp), Arrangement.spacedBy(7.dp), itemVerticalAlignment = Alignment.CenterVertically) {
            @Composable fun fact(s: String?) { if (s != null) Text(s, color = C.text, fontSize = if (tv) 14.sp else 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold, maxLines = 1) }
            val open = LocalUriHandler.current
            fact(airs(e, aired))
            own?.let { it.rated ?: contentRating(d, region) }?.let { AgeBadge(app, "tv", it, d.label, region) }
            fact(minutes(e.runtime))
            marks.forEach { m -> if (tv) ScoreMark(m) else Focusable(zoom = 1f, shape = RoundedCornerShape(4.dp), enabled = t.grown, onClick = { SteppedOut.open { open.openUri(m.url) } }) { ScoreMark(m) } }
            fact(if (watched) "Watched" else if (begun) timeLeft(p!!).ifEmpty { null } else null)
        }
    }
    val story = e.overview?.takeIf { it.isNotBlank() } ?: "No description yet."

    if (tv) BoxWithConstraints(Modifier.fillMaxSize()) {
        HeroArt(picture)
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 40.dp)) {
            item(key = "top") {
                Column(Modifier.padding(start = SIDE_TV, end = SIDE_TV, top = 48.dp, bottom = 22.dp)) {
                    Column(Modifier.widthIn(max = 560.dp)) {
                        words()
                        Text(story, color = C.textSecondary, fontSize = 14.sp, lineHeight = 19.sp, modifier = Modifier.padding(top = 10.dp))
                    }
                    if (saved != null && t.canChoose) ServerNote(serverNote(keeping.info?.title, saved), Modifier.padding(top = 10.dp))
                    // Scrolls only if it needs to; moved out by the room its first highlight takes.
                    Row(Modifier.padding(top = 14.dp).offset(x = (-4).dp).horizontalScroll(rememberScrollState()).padding(4.dp).focusRestorer().focusGroup(), Arrangement.spacedBy(10.dp)) {
                        if (aired) ActionButton(playLabel, Ion.play, primary = true, memoryKey = "play", initial = true, onLongClick = { playMenu = true }) { t.play(request) }
                        if (aired && again != null) ActionButton("Start over", Ion.refresh, memoryKey = "again") { t.play(again) }
                        if (aired && t.canChoose) ActionButton("Choose release", Ion.list, memoryKey = "choose") { t.choose(request) }
                        ActionButton("Go to $seasonName", Ion.albumsOutline, memoryKey = "season") { openSeason() }
                        ActionButton(if (watched) "Watched" else "Mark watched", if (watched) Ion.eye else Ion.eyeOutline, memoryKey = "watched", initial = !aired) { mark() }
                        if (before != null) ActionButton("Previous", Ion.chevronBack, memoryKey = "before") { turn(before) }
                        if (after != null) ActionButton("Next", Ion.chevronForward, memoryKey = "after") { turn(after) }
                        if (t.canKeep) ActionButton(if (saved == null) "Keep on server" else "On the server", Ion.serverOutline, memoryKey = "keep", iconTint = if (t.isSaved(e)) C.success else null) { keepMenu = true }
                    }
                }
            }
            val people = tvPeople(guests, directors, writers)
            if (people.isNotEmpty()) item(key = "people") {
                MediaRow(if (guests.isEmpty()) "Crew" else "Guest Stars & Crew", people, { "${it.first.id}" }, fromStart = true) { _, (x, role) -> PosterCard(x.name, Img.poster(x.profilePath), role.ifEmpty { null }, memoryKey = "person-${x.id}") { nav.go(Screen.Person(x.id)) } }
            }
        }
    }
    else LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalClearance.current)) {
        item(key = "picture") {
            Box(Modifier.fillMaxWidth()) {
                AsyncImage(
                    Img.backdrop(picture), null,
                    Modifier.fillMaxWidth().heightIn(max = 380.dp).aspectRatio(16f / 9f).background(C.surfaceAlt).drawWithContent { drawContent(); drawRect(Brush.verticalGradient(0.55f to Color.Transparent, 1f to C.background)) },
                    contentScale = ContentScale.Crop,
                )
                Focusable(Modifier.statusBarsPadding().padding(start = 12.dp, top = 4.dp), shape = CircleShape, onClick = { nav.back() }) { Box(Modifier.size(38.dp).background(Color.Black.copy(alpha = 0.4f)), contentAlignment = Alignment.Center) { Icon(Ion.arrowBack, 22.dp, C.text, label = "Back") } }
            }
        }
        item(key = "words") {
            Column(Modifier.padding(horizontal = 16.dp).padding(top = 6.dp)) {
                words()
                if (begun && p!!.duration > 0) Box(Modifier.padding(top = 12.dp).fillMaxWidth().height(4.dp).clip(CircleShape).background(C.surfaceAlt)) { Box(Modifier.fillMaxHeight().fillMaxWidth((p.position / p.duration).toFloat().coerceIn(0f, 1f)).background(C.brand)) }
                if (saved != null && t.canChoose) ServerNote(serverNote(keeping.info?.title, saved), Modifier.padding(top = 14.dp), if (t.canKeep) ({ keepMenu = true }) else null)
                if (aired) PlayRow(playLabel, { playMenu = true }, again?.let { { t.play(it) } }, Modifier.padding(top = 14.dp)) { t.play(request) }
                Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(6.dp)) {
                    val each = Modifier.weight(1f)
                    if (aired && t.canChoose) PageButton("Releases", Ion.list, each, full = "Choose release") { t.choose(request) }
                    PageButton("Watched", if (watched) Ion.eye else Ion.eyeOutline, each, if (watched) C.success else null, full = if (watched) "Watched" else "Mark watched") { mark() }
                    if (aired) t.downloadOf(e).let { x ->
                        val (words, tint) = downloadShort(listOfNotNull(x))
                        PageButton(words, if (tint == C.success) Ion.checkmarkCircle else Ion.downloadOutline, each, iconTint = tint) { download = true }
                    }
                    if (t.canKeep) PageButton(if (saved == null) "Keep" else "Kept", Ion.serverOutline, each, iconTint = if (t.isSaved(e)) C.success else null, full = if (saved == null) "Keep on server" else "Kept on the server") { keepMenu = true }
                }
                // Full width, so it's plain where the rest of the season is.
                ActionButton("Go to $seasonName", Ion.albumsOutline, modifier = Modifier.padding(top = 8.dp).fillMaxWidth()) { openSeason() }
            }
        }
        item(key = "overview") { Block("Overview") { Text(story, color = C.textSecondary, fontSize = 14.sp, lineHeight = 20.sp) } }
        if (directors.isNotEmpty() || writers.isNotEmpty() || guests.isNotEmpty()) item(key = "people") {
            Block(if (guests.isEmpty()) "Crew" else "Guest Stars & Crew") {
                PeopleGroup(if (directors.size > 1) "Directors" else "Director", directors, nav) { null }
                PeopleGroup(if (writers.size > 1) "Writers" else "Writer", writers, nav) { null }
                PeopleGroup("Guest stars", if (allGuests) guests else guests.take(6), nav) { it.part }
                if (guests.size > 6) Focusable(Modifier.align(Alignment.CenterHorizontally).padding(top = 8.dp), zoom = 1f, onClick = { allGuests = !allGuests }) { Text(if (allGuests) "Show Less" else "Show All (${guests.size})", color = C.brand, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)) }
            }
        }
        if (before != null || after != null) item(key = "turn") {
            Row(Modifier.padding(16.dp), Arrangement.spacedBy(8.dp)) {
                if (before != null) PageButton("Previous episode", Ion.chevronBack, Modifier.weight(1f)) { turn(before) }
                if (after != null) PageButton("Next episode", Ion.chevronForward, Modifier.weight(1f)) { turn(after) }
            }
        }
    }
}

/** The TV's row of people: the cast, then who directed and wrote it. Someone who did more than one is there once, with each. */
internal fun tvPeople(cast: List<Credit>, directors: List<Credit>, writers: List<Credit>): List<Pair<Credit, String>> =
    (cast.take(20).map { it to (it.part ?: "") } + directors.take(5).map { it to "Director" } + writers.take(5).map { it to "Writer" })
        .groupBy { it.first.id }.values.map { same -> same.first().first to same.map { it.second }.filter { it.isNotEmpty() }.distinct().joinToString(" · ") }
