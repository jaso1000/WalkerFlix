@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.walkerflix.app.ui

import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.walkerflix.app.data.*
import kotlinx.coroutines.launch

@Composable
fun PersonScreen(app: AppState, nav: Nav, id: Int) {
    val tv = LocalTv.current
    var person by keep("person") { mutableStateOf<Person?>(null) }
    var films by keep("films") { mutableStateOf<List<PersonCredit>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var wholeBio by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf<CardMenuFor?>(null) }
    LaunchedEffect(attempt) {
        if (person != null && films != null) return@LaunchedEffect
        error = null
        try { person = app.tmdb.person(id); films = app.tmdb.filmography(id) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Couldn’t load this person" }
    }
    val w by app.watch.state.collectAsState()
    val marks = remember(w) { Marks(w) }
    menu?.let { CardMenu(app, nav, it) { menu = null } }
    // TV: the name goes beside the photo, so the first row fits on the screen with its captions.
    val frame: @Composable (@Composable () -> Unit) -> Unit = { body -> if (tv) Box(Modifier.fillMaxSize().background(C.background)) { body() } else Page(person?.name ?: "", { nav.back() }) { body() } }
    frame {
        val p = person
        if (p == null) { if (error != null) Problem(error!!) { attempt++ } else Loading(); return@frame }
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val fit = gridFit(maxWidth, tv)
            val list = rememberLazyListState()
            CompositionLocalProvider(LocalBringIntoViewSpec provides if (tv) rememberPageSnap(list, 16.dp) else LocalBringIntoViewSpec.current) { LazyColumn(Modifier.fillMaxSize().fadeEdges(list), list, contentPadding = PaddingValues(top = if (tv) 28.dp else 8.dp, bottom = LocalClearance.current + 30.dp)) {
                item(key = "about") {
                    Row(Modifier.padding(horizontal = side()).padding(bottom = if (tv) 8.dp else 18.dp), Arrangement.spacedBy(if (tv) 22.dp else 16.dp)) {
                        Focusable(Modifier.width(if (tv) 120.dp else 104.dp).aspectRatio(2f / 3f), memoryKey = "photo", initial = true, enabled = p.profilePath != null, onClick = { nav.go(Screen.Gallery("person", id, p.name)) }) {
                            AsyncImage(Img.poster(p.profilePath), p.name, Modifier.fillMaxSize().background(C.surfaceAlt), contentScale = ContentScale.Crop)
                        }
                        Column(Modifier.weight(1f), Arrangement.spacedBy(6.dp)) {
                            if (tv) Text(p.name, color = C.text, fontSize = 24.sp, lineHeight = 30.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            p.department?.let { Text(it, color = C.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
                            val bio = p.biography?.takeIf { it.isNotBlank() }
                            if (bio != null) Focusable(zoom = 1f, shape = RoundedCornerShape(8.dp), memoryKey = "bio", onClick = { wholeBio = !wholeBio }) {
                                Text(bio, color = C.textSecondary, fontSize = 14.sp, lineHeight = 20.sp, maxLines = if (wholeBio) Int.MAX_VALUE else if (tv) 4 else 5, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(if (tv) 3.dp else 0.dp))
                            }
                            ToolButton("Sort & filter", Ion.optionsOutline, false) { nav.go(Screen.Category("popular", "movie", p.name, Filters(actors = listOf(Named(id, p.name))))) }
                        }
                    }
                }
                val l = films
                if (l == null) item(key = "wait") { Box(Modifier.fillMaxWidth().height(120.dp)) { Loading() } }
                else {
                    item(key = "known") { RowTitle("Known for", l.size) }
                    itemsIndexed(l.chunked(fit.columns), key = { i, _ -> i }) { _, line ->
                        GridLine(line, fit) { c ->
                            val t = TmdbItem(c.id, c.title, c.name, c.mediaType, c.posterPath, voteAverage = c.voteAverage)
                            TitleCard(t, c.mediaType, marks, nav, "person", listOfNotNull(c.job ?: c.character?.ifEmpty { null }, (c.releaseDate ?: c.firstAirDate)?.take(4)?.ifEmpty { null }).joinToString(" · ").ifEmpty { null }, width = fit.width) { menu = it }
                        }
                    }
                }
            } }
        }
    }
}

/** Every poster (or photo) of a title or person: swipe, or Left/Right on the remote. */
@Composable
fun GalleryScreen(app: AppState, nav: Nav, s: Screen.Gallery) {
    val tv = LocalTv.current
    var images by keep("images") { mutableStateOf<List<String>?>(null) }
    LaunchedEffect(Unit) { if (images == null) images = runCatching { app.tmdb.posters(s.type, s.id) }.getOrDefault(emptyList()) }
    val focus = remember { FocusRequester() }
    val scope = rememberCoroutineScope()
    BackHandler { nav.back() }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        val l = images
        if (l == null) Loading()
        else if (l.isEmpty()) Problem(if (s.type == "person") "No photos available." else "No posters available.")
        else {
            val pager = rememberPagerState { l.size }
            val thumbs = rememberLazyListState()
            val haptics = rememberHaptics()
            PagerHaptics(pager)
            LaunchedEffect(pager.currentPage) { thumbs.animateScrollToItem((pager.currentPage - 2).coerceAtLeast(0)) }
            if (tv) LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
            Column(
                Modifier.fillMaxSize().systemBarsPadding().focusRequester(focus)
                    .onKeyEvent { e ->
                        val by = when (e.key) { Key.DirectionLeft -> -1; Key.DirectionRight -> 1; else -> return@onKeyEvent false }
                        if (e.type == KeyEventType.KeyDown) scope.launch { pager.animateScrollToPage((pager.currentPage + by).coerceIn(0, l.lastIndex)) }
                        true
                    }.focusable(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text("${pager.currentPage + 1} / ${l.size}", color = C.text, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(16.dp))
                HorizontalPager(pager, Modifier.weight(1f).fillMaxWidth(), beyondViewportPageCount = 1) { i -> AsyncImage(Img.posterLarge(l[i]), "${s.title} ${i + 1}", Modifier.fillMaxSize().padding(horizontal = 12.dp), contentScale = ContentScale.Fit) }
                LazyRow(state = thumbs, contentPadding = PaddingValues(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    itemsIndexed(l) { i, path ->
                        AsyncImage(
                            Img.face(path), null, contentScale = ContentScale.Crop, alpha = if (i == pager.currentPage) 1f else 0.45f,
                            modifier = Modifier.width(44.dp).aspectRatio(2f / 3f).clip(RoundedCornerShape(5.dp)).background(C.surfaceAlt)
                                .then(if (tv) Modifier else Modifier.clickable { if (i != pager.currentPage) haptics.tap(); scope.launch { pager.scrollToPage(i) } }),
                        )
                    }
                }
            }
        }
        if (!tv) Focusable(Modifier.statusBarsPadding().padding(10.dp), shape = CircleShape, onClick = { nav.back() }) { Box(Modifier.size(40.dp).background(C.surface.copy(alpha = 0.8f)), contentAlignment = Alignment.Center) { Icon(Ion.close, 22.dp, C.text, label = "Close") } }
    }
}
