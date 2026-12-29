@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.walkerflix.app.ui

import android.app.Activity
import android.content.Intent
import android.speech.RecognizerIntent
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.ListItem
import com.walkerflix.app.data.Img
import com.walkerflix.app.data.TmdbItem
import kotlinx.coroutines.delay

/** A microphone button using the device's own speech recognition. */
@Composable
fun VoiceButton(auto: Boolean = false, onText: (String) -> Unit) {
    val ctx = LocalContext.current
    val voice = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == Activity.RESULT_OK) r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let(onText)
    }
    val listen = {
        SteppedOut.open {
            voice.launch(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_PROMPT, "Search WalkerFlix"))
        }.onFailure { Toast.makeText(ctx, "Voice search isn’t available on this device", Toast.LENGTH_SHORT).show() }
        Unit
    }
    var asked by rememberSaveable { mutableStateOf(false) }
    if (auto) LaunchedEffect(Unit) { if (!asked) { asked = true; listen() } }
    Focusable(shape = RoundedCornerShape(10.dp), memoryKey = "mic", initial = auto, onClick = listen) {
        Box(Modifier.size(46.dp).background(C.surfaceAlt), contentAlignment = Alignment.Center) { Icon(Ion.mic, 20.dp, C.text, label = "Voice search") }
    }
}

private class Found(val query: String, val items: List<TmdbItem>, val error: String?)

/** Titles in My List that match, then everything TMDB finds. Searches a moment after typing stops. */
@Composable
fun rememberSearch(app: AppState, query: String): Triple<List<ListItem>, List<TmdbItem>?, String?> {
    var found by keep("found") { mutableStateOf(Found("", emptyList(), null)) }
    val q = query.trim()
    LaunchedEffect(q) {
        if (q.isEmpty() || q == found.query) return@LaunchedEffect
        delay(350)
        found = try { Found(q, app.tmdb.search(q), null) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { Found(q, emptyList(), e.message ?: "Search failed") }
    }
    val list = app.watch.state.collectAsState().value.list
    val mine = remember(list, q) { if (q.isEmpty()) emptyList() else list.filter { it.title.contains(q, true) } }
    val ids = mine.map { "${it.type}:${it.tmdbId}" }.toSet()
    return Triple(mine, if (found.query == q) found.items.filter { "${it.typeOr("movie")}:${it.id}" !in ids } else null, if (found.query == q) found.error else null)
}

/** Home's search, in place of its rows while there's something typed. */
@Composable
fun SearchResults(app: AppState, nav: Nav, query: String, onMenu: (CardMenuFor) -> Unit) {
    val (mine, found, error) = rememberSearch(app, query)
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
            else if (found.isEmpty()) { if (mine.isEmpty() || error != null) Text(error ?: "No results for “${query.trim()}”.", color = C.textMuted, fontSize = 14.sp, modifier = Modifier.padding(16.dp)) }
            else {
                RowTitle("Movies & TV Shows")
                found.chunked(fit.columns).forEach { line -> GridLine(line, fit) { t -> TitleCard(t, t.typeOr("movie"), marks, nav, "found", kindYear(t), width = fit.width, onMenu = onMenu) } }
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
    val (mine, found, error) = rememberSearch(app, q)
    val w by app.watch.state.collectAsState()
    val marks = remember(w) { Marks(w) }
    var menu by remember { mutableStateOf<CardMenuFor?>(null) }
    Page("Search", { nav.back() }) {
        Row(Modifier.padding(horizontal = side(), vertical = 8.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
            Field(q, { q = it }, Modifier.weight(1f), "Search movies & TV shows", Ion.search, imeAction = ImeAction.Search, focusRequester = field)
            VoiceButton(s.voice) { q = it }
        }
        val items = mine.map { TmdbItem(it.tmdbId, title = it.title, mediaType = it.type, posterPath = null, releaseDate = it.year) to it.poster } + found.orEmpty().map { it to Img.poster(it.posterPath) }
        when {
            q.isBlank() -> Unit
            items.isEmpty() && found == null -> Loading()
            items.isEmpty() -> Text(error ?: "No results for “${q.trim()}”.", color = C.textMuted, fontSize = 15.sp, modifier = Modifier.padding(horizontal = side(), vertical = 16.dp))
            else -> BoxWithConstraints {
                val fit = gridFit(maxWidth, tv)
                val list = rememberLazyListState()
                CompositionLocalProvider(LocalBringIntoViewSpec provides if (tv) rememberSnap(16.dp) else LocalBringIntoViewSpec.current) { LazyColumn(Modifier.fadeEdges(list), list, contentPadding = PaddingValues(top = 10.dp, bottom = LocalClearance.current + 40.dp)) {
                    itemsIndexed(items.chunked(fit.columns)) { row, line ->
                        GridLine(line, fit) { (t, poster) ->
                            val type = t.typeOr("movie")
                            PosterCard(t.label, Img.any(poster), kindYear(t), mark = marks.of(type, t.id), width = fit.width, memoryKey = "found-$type-${t.id}", initial = s.query.isNotEmpty() && row == 0 && t === line.first().first,
                                onLongClick = { menu = CardMenuFor(type, t.id, t.label, Img.any(poster), t.date?.take(4)) }) { nav.go(Screen.Detail(type, t.id)) }
                        }
                    }
                } }
            }
        }
    }
    menu?.let { m -> CardMenu(app, nav, m) { menu = null } }
}
