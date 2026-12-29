package com.walkerflix.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkerflix.app.data.*
import kotlinx.coroutines.launch

/** The line under a title in TV Shows and Movies: how long a show is, or how far through a film you are. */
fun libraryLine(app: AppState, x: ListItem, s: WatchSummary): String? =
    if (x.type == "tv") seasonCount(app.library.info("tv", x.tmdbId)?.seasons?.size) ?: x.year else s.label ?: x.year

private val STRIP = 26.dp

/**
 * TV Shows and Movies on phones and tablets: every title of yours as posters, with the alphabet down
 * the right to tap or slide along.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PhoneLibrary(
    app: AppState, items: List<ListItem>, alphabetical: Boolean, order: Any, summary: (ListItem) -> WatchSummary, nav: Nav,
    onMenu: (ListItem) -> Unit, onRefresh: suspend () -> Unit, empty: @Composable () -> Unit, header: @Composable () -> Unit,
) {
    val list = rememberLazyListState()
    // Another sort, filter or search starts from the top.
    val shown = remember { arrayOf(order) }
    if (shown[0] != order) { shown[0] = order; list.requestScrollToItem(0) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        header()
        if (items.isEmpty()) { empty(); return@Column }
        BoxWithConstraints(Modifier.fillMaxSize()) {
            val clear = LocalClearance.current
            // Too short for the letters to be told apart (a phone on its side): just the posters.
            val strip = alphabetical && maxHeight - clear >= 11.dp * 27
            val fit = gridFit(maxWidth - if (strip) STRIP - 10.dp else 0.dp, false)
            PullToRefreshBox(busy, { haptics.tap(); scope.launch { busy = true; try { onRefresh() } finally { busy = false } } }, Modifier.fillMaxSize()) {
                LazyColumn(Modifier.fillMaxSize(), list, contentPadding = PaddingValues(bottom = clear)) {
                    itemsIndexed(items.chunked(fit.columns), key = { i, _ -> i }) { _, line ->
                        GridLine(line, fit) { x ->
                            val s = summary(x)
                            key(x.tmdbId) {
                                PosterCard(x.title, Img.any(x.poster), libraryLine(app, x, s), left = s.left, progress = s.fraction, done = s.done, width = fit.width, onLongClick = { onMenu(x) }) { nav.go(Screen.Detail(x.type, x.tmdbId)) }
                            }
                        }
                    }
                }
            }
            if (strip) {
                val letters = remember(items) { items.map { titleLetter(it.title) } }
                val here by remember(letters, fit.columns) { derivedStateOf { letters.getOrNull(list.firstVisibleItemIndex * fit.columns) } }
                var held by remember { mutableStateOf<Char?>(null) }
                fun jump(l: Char) {
                    if (held == l) return
                    held = l
                    haptics.tick()
                    // Nothing under this letter: the next one that has something, else the last.
                    val i = letters.indexOfFirst { LETTERS.indexOf(it) >= LETTERS.indexOf(l) }.let { if (it < 0) letters.lastIndex else it }
                    list.requestScrollToItem(i / fit.columns)
                }
                val go by rememberUpdatedState(::jump)
                Column(
                    Modifier.align(Alignment.TopEnd).width(STRIP).fillMaxHeight().padding(bottom = clear).testTag("letters").pointerInput(Unit) {
                        awaitEachGesture {
                            fun at(y: Float) = LETTERS[(y / size.height * LETTERS.size).toInt().coerceIn(0, LETTERS.lastIndex)]
                            val down = awaitFirstDown()
                            down.consume(); go(at(down.position.y))
                            try {
                                while (true) {
                                    val c = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                                    c.consume()
                                    if (!c.pressed) break
                                    go(at(c.position.y))
                                }
                            } finally { held = null }
                        }
                    },
                ) {
                    LETTERS.forEach { l ->
                        val on = l == (held ?: here)
                        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                            Text("$l", color = if (on) C.brand else if (l in letters) C.textSecondary else C.textMuted.copy(alpha = 0.45f), fontSize = 10.sp, lineHeight = 11.sp, fontWeight = if (on) FontWeight.ExtraBold else FontWeight.SemiBold)
                        }
                    }
                }
                // Big enough to read past your thumb.
                held?.let { l ->
                    Box(Modifier.align(Alignment.Center).size(72.dp).clip(RoundedCornerShape(16.dp)).background(C.surfaceAlt), contentAlignment = Alignment.Center) { Text("$l", color = Color.White, fontSize = 34.sp, fontWeight = FontWeight.ExtraBold) }
                }
            }
        }
    }
}
