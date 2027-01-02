package com.walkerflix.app.ui

import kotlinx.coroutines.launch
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.walkerflix.app.data.*

fun Progress.toRequest() = PlayRequest(type, tmdbId, title, poster, year, imdbId, tvdbId, season, episode, episodeTitle, runtimeMinutes, startAt = position, release = release)

/** What's in My List and watched, for the marks on Discover posters. */
class Marks(w: WatchState) {
    private val listed = w.list.map { "${it.type}:${it.tmdbId}" }.toSet()
    private val watched = w.progress.values.filter { it.watched && it.type == "movie" }.map { it.tmdbId }.toSet()
    fun of(type: String, id: Int): Mark? = when {
        type == "movie" && id in watched -> Mark.Watched
        "$type:$id" in listed -> Mark.Listed
        else -> null
    }
}

/** Long-press (hold OK) on a poster. `season` and `episode` are where the card is up to, for shows. */
data class CardMenuFor(val type: String, val id: Int, val title: String, val poster: String?, val year: String? = null, val resume: Progress? = null, val season: Int? = null, val episode: Int? = null)

/** What to search for from a card's menu. A New Episodes card doesn't know the show's other ids, which searching goes by. */
private suspend fun CardMenuFor.request(app: AppState): PlayRequest {
    if (resume != null) return resume.toRequest().copy(release = null)
    val d = try { app.tmdb.detail(type, id, full = true) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { null }
    val ep = if (season != null) try { app.tmdb.season(id, season).episodes.find { it.episode == episode } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { null } else null
    val begun = app.watch.state.value.progress["$type:$id:$season:$episode"]?.takeIf { !it.watched }
    return PlayRequest(
        type, id, title, poster, year?.toIntOrNull(), d?.imdbId ?: d?.externalIds?.imdbId, d?.externalIds?.tvdbId, season, episode, ep?.name,
        ep?.runtime ?: d?.runtime ?: d?.episodeRunTime?.firstOrNull(), startAt = begun?.position ?: 0.0,
    )
}

@Composable
fun CardMenu(app: AppState, nav: Nav, c: CardMenuFor, onDismiss: () -> Unit) {
    val inList = app.watch.inList(c.type, c.id)
    val tv = LocalTv.current
    val scope = rememberCoroutineScope()
    var finding by remember { mutableStateOf(false) }
    var others by remember { mutableStateOf(false) }
    var hide by remember { mutableStateOf(false) }
    if (hide) return HideMenu(app, ListItem(c.id, c.type, c.title, c.poster, c.year), onDismiss)
    if (others) return OthersMenu(app, ListItem(c.id, c.type, c.title, c.poster, c.year), onDismiss)
    Menu(c.title, onDismiss) {
        // Phones play from the card itself.
        if (tv && c.resume != null) MenuItem(if (c.resume.position > 0) "Resume" else "Play", icon = Ion.play) { onDismiss(); nav.go(Screen.Player(c.resume.toRequest())) }
        if (c.season != null && c.episode != null) {
            MenuItem(if (c.season == 0) "Go to Specials" else "Go to Season ${c.season}", icon = Ion.list) { onDismiss(); nav.go(Screen.Detail(c.type, c.id, c.season, c.episode)) }
            MenuItem("Episode details", "S${c.season} E${c.episode}", icon = Ion.informationCircleOutline) { onDismiss(); nav.go(Screen.Episode(c.id, c.season, c.episode)) }
        }
        // The card's own episode (or the film you're partway through), not whatever the show is up to.
        if (c.resume != null || c.episode != null) MenuItem("Choose release", if (finding) "Loading…" else null, icon = Ion.list) {
            if (!finding) { finding = true; scope.launch { val r = c.request(app); onDismiss(); nav.go(Screen.Releases(r)) } }
        }
        MenuItem(if (c.season != null) "Open show" else "Open", icon = if (c.season != null) Ion.tvOutline else Ion.informationCircleOutline) { onDismiss(); nav.go(Screen.Detail(c.type, c.id)) }
        if (inList || app.profile.value?.onlyList != true) MenuItem(if (inList) "Remove from My List" else "Add to My List", icon = if (inList) Ion.close else Ion.add, feel = if (inList) Haptics::tap else Haptics::done) {
            app.watch.toggleList(ListItem(c.id, c.type, c.title, c.poster, c.year))
            onDismiss()
        }
        if (app.sections.value.others && !app.offline.value) MenuItem("Add to someone else’s list", icon = Ion.personAddOutline) { others = true }
        if (app.canHide) MenuItem("Hide from kids", icon = Ion.eyeOffOutline) { hide = true }
        val p = c.resume
        if (p != null) MenuItem("Remove from Continue Watching", icon = Ion.trashOutline, tint = C.danger, danger = true) {
            // An Up next card hides just that episode; a part-watched title loses its place.
            if (p.position > 0) app.watch.clear(c.type, c.id) else app.library.hide(p)
            onDismiss()
        }
    }
}

/** A Discover title as a poster. */
@Composable
fun TitleCard(t: TmdbItem, type: String, marks: Marks, nav: Nav, rowKey: String, subtitle: String? = null, initial: Boolean = false, width: Dp = posterWidth(LocalTv.current), onHero: (HeroTarget) -> Unit = {}, onMenu: ((CardMenuFor) -> Unit)? = null) {
    val poster = Img.poster(t.posterPath)
    PosterCard(
        t.label, poster, subtitle, rating = t.voteAverage, mark = marks.of(type, t.id), width = width, memoryKey = "$rowKey-$type-${t.id}", initial = initial,
        onFocus = { onHero(HeroTarget(type, t.id)) },
        onLongClick = onMenu?.let { m -> { m(CardMenuFor(type, t.id, t.label, poster, t.date?.take(4))) } },
    ) { nav.go(Screen.Detail(type, t.id)) }
}

/** Continue Watching: a wide card with a play mark, and how far through along the bottom. */
@Composable
fun ContinueCard(app: AppState, p: Progress, nav: Nav, initial: Boolean, onHero: (HeroTarget) -> Unit, onMenu: (CardMenuFor) -> Unit) {
    val label = continueLabel(p)
    // A wide picture for a wide card. The poster (cropped) only when there isn't one, not while it's looked up.
    val art by produceState(app.tmdb.peek(p.type, p.tmdbId)?.wide()?.let(Img::wide), p.type, p.tmdbId) {
        if (value == null) value = Img.wide(runCatching { app.tmdb.detail(p.type, p.tmdbId) }.getOrNull()?.wide()) ?: Img.any(p.poster)
    }
    val fraction = if (p.duration > 0) (p.position / p.duration).toFloat() else null
    val menu = { onMenu(CardMenuFor(p.type, p.tmdbId, p.title, p.poster, p.year?.toString(), p, p.season, p.episode)) }
    val tv = LocalTv.current
    // The remote opens the title's page, with the episode (or Resume) highlighted, rather than playing at once.
    val press = { nav.go(if (!tv) Screen.Player(p.toRequest()) else if (p.type == "tv") Screen.Detail("tv", p.tmdbId, p.season, p.episode) else Screen.Detail(p.type, p.tmdbId)) }
    Column(Modifier.width(200.dp).wholeCard(press, menu)) {
        Focusable(
            Modifier.fillMaxWidth().height(112.dp), memoryKey = "cont-${p.type}-${p.tmdbId}", initial = initial,
            onFocus = { onHero(HeroTarget(p.type, p.tmdbId, label.ifEmpty { null })) }, onLongClick = menu, onClick = press,
        ) { focused ->
            AsyncImage(art, p.title, Modifier.fillMaxSize().background(C.surfaceAlt), contentScale = ContentScale.Crop)
            Box(Modifier.align(Alignment.BottomEnd).padding(end = if (tv) 10.dp else 8.dp, bottom = if (tv) 18.dp else 8.dp).size(28.dp).clip(CircleShape).background(C.brand), contentAlignment = Alignment.Center) { Icon(Ion.play, 16.dp, Color.White) }
            if (tv && fraction != null && fraction > 0f) CardProgress(fraction, focused)
        }
        if (!tv) Box(Modifier.padding(top = 6.dp).fillMaxWidth().height(3.dp).clip(CircleShape).background(C.surfaceAlt)) { Box(Modifier.fillMaxHeight().fillMaxWidth(fraction?.coerceIn(0f, 1f) ?: 0f).background(C.brand)) }
        Text(p.title, color = C.text, fontSize = if (tv) 14.sp else 13.sp, fontWeight = FontWeight.SemiBold, lineHeight = if (tv) 17.sp else TextUnit.Unspecified, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = if (tv) 8.dp else 6.dp))
        Text(label, color = if (tv) C.textSecondary else C.textMuted, fontSize = if (tv) 13.sp else 11.sp, lineHeight = if (tv) 16.sp else TextUnit.Unspecified, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = if (tv) 0.dp else 2.dp))
    }
}

/** A new episode or release from My List. */
@Composable
fun ReleasedCard(app: AppState, r: Released, w: WatchState, nav: Nav, initial: Boolean, onHero: (HeroTarget) -> Unit, onMenu: (CardMenuFor) -> Unit) {
    val i = r.item
    val e = r.episode
    // Behind? Say where you're up to, so "New S3 E8" isn't misleading.
    val upTo = if (e != null) app.library.info("tv", i.tmdbId)?.let { nextEpisode(i.tmdbId, it.seasons, w.progress) }?.takeIf { it.season > 0 && it.season * 10_000 + it.episode < e.season * 10_000 + e.episode && w.progress.values.any { p -> p.type == "tv" && p.tmdbId == i.tmdbId } } else null
    PosterCard(
        i.title, Img.any(i.poster), listOf(if (e != null) "S${e.season} E${e.episode}" else "Out", releasedLabel(r.date)).joinToString(" · "),
        note = upTo?.let { "You’re on S${it.season} E${it.episode}" }, memoryKey = "new-${i.type}-${i.tmdbId}", initial = initial,
        onFocus = { onHero(HeroTarget(i.type, i.tmdbId, e?.let { "New: S${it.season} E${it.episode}${it.name?.let { n -> " · $n" } ?: ""}" })) },
        onLongClick = { onMenu(CardMenuFor(i.type, i.tmdbId, i.title, i.poster, i.year, season = e?.season, episode = e?.episode)) },
    ) { nav.go(Screen.Detail(i.type, i.tmdbId)) }
}

/** Scrolls so the focused card sits a set distance from the start (rows glide under the remote). */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun rememberSnap(before: Dp): BringIntoViewSpec {
    val px = with(LocalDensity.current) { before.toPx() }
    return remember(px) {
        object : BringIntoViewSpec {
            override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float =
                // Anything taller than the list just goes to the top.
                if (size + px > containerSize) offset else offset - px
        }
    }
}

/**
 * For TV pages with a title at the top: whatever fits on the first screenful (with the words under it)
 * keeps the page at its very start, so the title stays in view. Below that, what has focus sits
 * `before` from the top.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun rememberPageSnap(list: LazyListState, before: Dp): BringIntoViewSpec {
    val density = LocalDensity.current
    return remember(list, density) {
        val px = with(density) { before.toPx() }
        val words = with(density) { 60.dp.toPx() }
        object : BringIntoViewSpec {
            override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float {
                val info = list.layoutInfo
                val first = info.visibleItemsInfo.firstOrNull()?.takeIf { it.index == 0 }
                if (first != null) {
                    val scrolled = -first.offset
                    val at = offset + scrolled // where it is on the page
                    if (at + size + words <= containerSize) return -scrolled.toFloat()
                    // A top too tall for the screen: only as far down as it takes.
                    if (at < info.beforeContentPadding + first.size) return minOf(at + size + words - containerSize, at) - scrolled
                }
                return if (size + px > containerSize) offset else offset - px
            }
        }
    }
}

/**
 * TV's usual way of scrolling: only as far as needed, but leaving room for the words under a card
 * (only its picture takes focus) and a little of what comes before.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun rememberRoomy(): BringIntoViewSpec {
    val density = LocalDensity.current
    return remember(density) {
        val before = with(density) { 40.dp.toPx() }
        val after = with(density) { 84.dp.toPx() }
        object : BringIntoViewSpec {
            override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float = when {
                before + size + after > containerSize || offset < before -> offset - before
                offset + size + after > containerSize -> offset + size + after - containerSize
                else -> 0f
            }
        }
    }
}

/** How many posters fit across, and how wide each is. Fixed size on TV, stretched to fit elsewhere. */
data class GridFit(val columns: Int, val width: Dp, val gap: Dp)
fun gridFit(available: Dp, tv: Boolean): GridFit {
    val gap = if (tv) 18.dp else 12.dp
    val inner = available - (if (tv) SIDE_TV else SIDE_PHONE) * 2
    val n = if (tv) ((inner + gap) / (posterWidth(true) + gap)).toInt().coerceAtLeast(1) else ((inner + gap) / (108.dp + gap)).toInt().coerceAtLeast(3)
    return GridFit(n, if (tv) posterWidth(true) else (inner - gap * (n - 1)) / n, gap)
}

/** One line of a poster grid. */
@Composable
fun <T> GridLine(items: List<T>, fit: GridFit, cell: @Composable (T) -> Unit) {
    val tv = LocalTv.current
    Row((if (tv) Modifier.stopsRight(true).focusGroup() else Modifier).padding(start = side(), end = side(), bottom = if (tv) 20.dp else 16.dp), Arrangement.spacedBy(fit.gap)) { items.forEach { cell(it) } }
}
