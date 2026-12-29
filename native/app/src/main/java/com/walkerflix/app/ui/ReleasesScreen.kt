package com.walkerflix.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.KeepFor
import com.walkerflix.app.data.PlayRequest
import com.walkerflix.app.data.Release
import com.walkerflix.app.data.ReleasesResult
import kotlinx.coroutines.launch

private fun age(posted: Long?): String? {
    val days = ((System.currentTimeMillis() - (posted ?: return null)) / 86_400_000).coerceAtLeast(0)
    return when { days < 1 -> "today"; days < 365 -> "${days}d"; else -> "%.1fy".format(days / 365.0) }
}

/** Choose release: every version the indexers have, best for this screen first. */
@Composable
fun ReleasesScreen(app: AppState, nav: Nav, req: PlayRequest, keep: KeepFor? = null) {
    var saving by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val haptics = rememberHaptics()
    var result by remember { mutableStateOf<ReleasesResult?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    LaunchedEffect(attempt) {
        error = null
        result = null
        try { result = if (keep != null) app.server.keepReleases(keep) else app.releases(req) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Search failed" }
    }
    fun save(r: Release) {
        if (saving) return
        saving = true
        scope.launch { try { app.server.chooseKeep(keep!!, r); haptics.done(); nav.back() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Couldn’t save it"; saving = false } }
    }
    val pack = keep?.season != null && keep.episode == null
    val name = if (keep?.season == 0) "Specials" else "Season ${keep?.season}"
    Page(if (keep != null) "Choose a release to keep" else "Choose release", { nav.back() }) {
        Text(req.title + (if (pack) " · $name" else req.season?.let { " · S$it E${req.episode}" } ?: "") + (req.episodeTitle?.let { " · $it" } ?: ""), color = C.textSecondary, fontSize = 14.sp, modifier = Modifier.padding(horizontal = side()).padding(bottom = 10.dp))
        val r = result
        when {
            error != null -> Problem(error!!) { attempt++ }
            r == null -> Centered { CircularProgressIndicator(color = C.brand); Text("Searching your indexers…", color = C.textSecondary, fontSize = 14.sp) }
            r.releases.isEmpty() -> Centered {
                Text((listOf(if (pack) "Nobody has the whole season in one release. Choose one episode at a time instead, from the episode’s own menu." else "Nothing found.") + r.errors).joinToString("\n"), color = C.textSecondary, fontSize = 15.sp, textAlign = TextAlign.Center)
                ActionButton("Search again", Ion.refresh, initial = true) { attempt++ }
            }
            else -> LazyColumn(contentPadding = PaddingValues(start = side(), end = side(), top = 4.dp, bottom = LocalClearance.current + 30.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (r.errors.isNotEmpty()) item(key = "errors") { Text(r.errors.joinToString("\n"), color = C.accent, fontSize = 13.sp) }
                if (keep != null) item(key = "what") { Text("Choose the one to save on the server.${if (pack) " These have the whole season in one release." else ""}", color = C.textSecondary, fontSize = 13.sp) }
                val best = if (keep != null) -1 else r.releases.indexOfFirst { it.problems.isEmpty() && it.failed == null }
                itemsIndexed(r.releases, key = { i, _ -> i }) { i, x ->
                    val bad = x.problems.isNotEmpty() || x.failed != null
                    Focusable(Modifier.fillMaxWidth(), zoom = 1.01f, shape = RoundedCornerShape(12.dp), initial = i == 0, onClick = { if (keep != null) save(x.release) else nav.swap(Screen.Player(req.copy(release = x.release, chosen = true))) }) { focused ->
                        Column(Modifier.fillMaxWidth().background(if (focused) C.surfaceAlt else C.surface).padding(14.dp), Arrangement.spacedBy(5.dp)) {
                            x.failed?.let { f -> Text("✕ Didn’t work ${age(f.at)?.let { if (it == "today") it else "$it ago" } ?: ""}: ${f.reason}", color = C.danger, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                            if (i == best) Text("Best for this device", color = C.success, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            Text(x.tags.joinToString(" · ").ifEmpty { "Unknown quality" }, color = if (bad) C.textMuted else C.brand, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                            Text(x.release.title, color = if (bad) C.textMuted else C.text, fontSize = 13.sp, lineHeight = 18.sp)
                            Text(
                                listOfNotNull(
                                    if (x.release.size > 0) "%.1f GB".format(x.release.size / 1e9) else null, x.mbps?.let { "~%.0f Mbps".format(it) }, age(x.release.pubDate),
                                    x.release.indexerName.ifEmpty { null }, x.release.grabs?.let { "%,d grabs".format(it) },
                                ).joinToString(" · "),
                                color = C.textSecondary, fontSize = 12.sp,
                            )
                            x.problems.forEach { Text("✕ $it", color = C.danger, fontSize = 12.sp) }
                            x.notes.forEach { Text("! $it", color = C.accent, fontSize = 12.sp) }
                        }
                    }
                }
            }
        }
    }
}
