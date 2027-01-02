@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.walkerflix.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.ListItem
import com.walkerflix.app.data.Img
import com.walkerflix.app.data.Found
import com.walkerflix.app.data.TmdbItem
import kotlinx.coroutines.delay

private val NOTHING = Found(emptyList(), emptyList(), false)
private class Answer(val query: String, val found: Found, val error: String?)
/** `found` is null while it's still looking. */
class Search(val mine: List<ListItem>, val found: Found?, val error: String?)

/** Titles in My List that match, then everything TMDB finds. Searches a moment after typing stops. */
@Composable
fun rememberSearch(app: AppState, query: String): Search {
    var found by keep("found") { mutableStateOf(Answer("", NOTHING, null)) }
    val q = query.trim()
    LaunchedEffect(q) {
        if (q.isEmpty() || q == found.query) return@LaunchedEffect
        delay(350)
        found = try { Answer(q, app.tmdb.searchAll(q), null) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { Answer(q, NOTHING, e.message ?: "Search failed") }
    }
    val list = app.watch.state.collectAsState().value.list
    val mine = remember(list, q) { if (q.isEmpty()) emptyList() else list.filter { it.title.contains(q, true) } }
    val ids = mine.map { "${it.type}:${it.tmdbId}" }.toSet()
    if (found.query != q) return Search(mine, null, null)
    return Search(mine, found.found.run { Found(titles.filter { "${it.typeOr("movie")}:${it.id}" !in ids }, people, peopleFirst) }, found.error)
}

/** The people a search found, in a row. */
@Composable
private fun People(found: Found, nav: Nav, initial: Boolean = false) =
    MediaRow("People", found.people, { "${it.id}" }, fromStart = true) { i, p ->
        // Round and smaller on a phone, as on the web: more room for the titles.
        if (!LocalTv.current) Column(Modifier.width(100.dp).clickable { nav.go(Screen.Person(p.id)) }, horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(100.dp).clip(CircleShape).background(C.surfaceAlt)) { AsyncImage(Img.poster(p.profilePath), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
            Text(p.name, color = C.text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
            if (p.knownFor.isNotEmpty()) Text(p.knownFor, color = C.textMuted, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        else PosterCard(p.name, Img.poster(p.profilePath), p.knownFor.ifEmpty { null }, memoryKey = "person-${p.id}", initial = initial && i == 0) { nav.go(Screen.Person(p.id)) }
    }

/** Home's search, in place of its rows while there's something typed. */
@Composable
fun SearchResults(app: AppState, nav: Nav, query: String, onMenu: (CardMenuFor) -> Unit) {
    val s = rememberSearch(app, query)
    val (mine, found, error) = Triple(s.mine, s.found, s.error)
    val w by app.watch.state.collectAsState()
    val marks = remember(w) { Marks(w) }
    BoxWithConstraints {
        val fit = gridFit(maxWidth, false)
        Column {
            if (mine.isNotEmpty()) RowTitle("My List", mine.size)
            mine.chunked(fit.columns).forEach { line ->
                GridLine(line, fit) { x -> PosterCard(x.title, Img.any(x.poster), x.year, width = fit.width, onLongClick = { onMenu(CardMenuFor(x.type, x.tmdbId, x.title, x.poster, x.year)) }) { nav.go(Screen.Detail(x.type, x.tmdbId)) } }
            }
            if (found == null) Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = C.brand) }
            else if (found.titles.isEmpty() && found.people.isEmpty()) { if (mine.isEmpty() || error != null) Text(error ?: "No results for “${query.trim()}”.", color = C.textMuted, fontSize = 14.sp, modifier = Modifier.padding(16.dp)) }
            else {
                if (found.peopleFirst) People(found, nav)
                if (found.titles.isNotEmpty()) RowTitle("Movies & TV Shows")
                found.titles.chunked(fit.columns).forEach { line -> GridLine(line, fit) { t -> TitleCard(t, t.typeOr("movie"), marks, nav, "found", kindYear(t), width = fit.width, onMenu = onMenu) } }
                if (!found.peopleFirst) People(found, nav)
            }
        }
    }
}

private fun kindYear(t: TmdbItem) = listOfNotNull(if (t.typeOr("movie") == "tv") "TV" else "Movie", t.date?.take(4)?.ifEmpty { null }).joinToString(" · ")

/** The TV's search page (phones search on Home); also where voice and system search land. */
@Composable
fun SearchScreen(app: AppState, nav: Nav, s: Screen.Search) {
    val tv = LocalTv.current
    var q by rememberSaveable { mutableStateOf(s.query) }
    val field = remember { FocusRequester() }
    val memory = LocalFocusMemory.current
    LaunchedEffect(Unit) { if (!s.voice && s.query.isEmpty() && !memory.restore) { delay(60); runCatching { field.requestFocus() } } }
    val search = rememberSearch(app, q)
    val found = search.found
    val w by app.watch.state.collectAsState()
    val marks = remember(w) { Marks(w) }
    var menu by remember { mutableStateOf<CardMenuFor?>(null) }
    Page("Search", { nav.back() }) {
        Row(Modifier.padding(horizontal = side(), vertical = 8.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
            Field(q, { q = it }, Modifier.weight(1f), "Search movies, TV shows & people", Ion.search, imeAction = ImeAction.Search, focusRequester = field)
            VoiceButton(s.voice) { q = it }
        }
        val people = found?.people.orEmpty()
        val items = search.mine.map { TmdbItem(it.tmdbId, title = it.title, mediaType = it.type, posterPath = null, releaseDate = it.year) to it.poster } + found?.titles.orEmpty().map { it to Img.poster(it.posterPath) }
        when {
            q.isBlank() -> Unit
            items.isEmpty() && found == null -> Loading()
            items.isEmpty() && people.isEmpty() -> Text(search.error ?: "No results for “${q.trim()}”.", color = C.textMuted, fontSize = 15.sp, modifier = Modifier.padding(horizontal = side(), vertical = 16.dp))
            else -> BoxWithConstraints {
                val fit = gridFit(maxWidth, tv)
                val list = rememberLazyListState()
                CompositionLocalProvider(LocalBringIntoViewSpec provides if (tv) rememberSnap(if (people.isEmpty()) 16.dp else 52.dp) /* room for their headings */ else LocalBringIntoViewSpec.current) { LazyColumn(Modifier.fadeEdges(list), list, contentPadding = PaddingValues(top = 10.dp, bottom = LocalClearance.current + 40.dp)) {
                    val first = found?.peopleFirst == true
                    if (first) item(key = "people") { People(found!!, nav, s.query.isNotEmpty()) }
                    if (people.isNotEmpty() && items.isNotEmpty()) item(key = "titles") { RowTitle("Movies & TV Shows") }
                    itemsIndexed(items.chunked(fit.columns)) { row, line ->
                        GridLine(line, fit) { (t, poster) ->
                            val type = t.typeOr("movie")
                            PosterCard(t.label, Img.any(poster), kindYear(t), mark = marks.of(type, t.id), width = fit.width, memoryKey = "found-$type-${t.id}", initial = s.query.isNotEmpty() && !first && row == 0 && t === line.first().first,
                                onLongClick = { menu = CardMenuFor(type, t.id, t.label, Img.any(poster), t.date?.take(4)) }) { nav.go(Screen.Detail(type, t.id)) }
                        }
                    }
                } }
            }
        }
    }
    menu?.let { m -> CardMenu(app, nav, m) { menu = null } }
}
