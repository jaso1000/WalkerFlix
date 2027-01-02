package com.walkerflix.app.ui

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.Img
import com.walkerflix.app.data.Profile
import com.walkerflix.app.data.TitleMove
import com.walkerflix.app.data.WatchState
import com.walkerflix.app.data.json
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

/** Who a title belongs to; `done` once applied. */
@Serializable
private data class Pick(val to: List<String>, val done: Boolean = false)
private class Sorting(val type: String, val id: Int, val title: String, val year: String?, val poster: String?) {
    var seen = 0
    var started = false
    val key = "$type:$id"
    val standing get() = if (type == "tv") if (seen > 0) "$seen ${if (seen == 1) "episode" else "episodes"} watched" else if (started) "Started" else "Not watched" else if (seen > 0) "Watched" else if (started) "Part watched" else "Not watched"
}
private fun titles(w: WatchState): List<Sorting> {
    val m = LinkedHashMap<String, Sorting>()
    w.list.forEach { i -> m["${i.type}:${i.tmdbId}"] = Sorting(i.type, i.tmdbId, i.title, i.year, i.poster) }
    w.progress.values.forEach { p -> m.getOrPut("${p.type}:${p.tmdbId}") { Sorting(p.type, p.tmdbId, p.title, p.year?.toString(), p.poster) }.let { if (p.watched) it.seen++ else if (p.position > 0) it.started = true } }
    return m.values.sortedBy { sortTitle(it.title) }
}

/**
 * Sort titles into profiles: everything in this profile's My List and watch history, with the profiles to tick
 * for each. Ticks are only notes, kept on this device, until Apply; then the server moves the list entry and
 * history together, keeping a copy first. The web app's is app/settings/sort.tsx.
 */
@Composable
internal fun SortPage(app: AppState, back: () -> Unit) {
    val scope = rememberCoroutineScope()
    val w by app.watch.state.collectAsState()
    val profiles by app.profiles.collectAsState()
    val me = app.profile.collectAsState().value ?: return
    val store = remember { app.context.getSharedPreferences("sort", Context.MODE_PRIVATE) }
    val kept = "${app.session.username}|${me.id}"
    var picks by remember(me.id) { mutableStateOf(store.getString(kept, null)?.let { runCatching { json.decodeFromString<Map<String, Pick>>(it) }.getOrNull() }.orEmpty()) }
    var view by remember { mutableStateOf("all") }
    // Which titles a view shows is settled when it's opened, so one doesn't jump away as you tick it.
    var within by remember { mutableStateOf<Set<String>?>(null) }
    var query by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var sure by remember { mutableStateOf(false) }
    var said by remember { mutableStateOf<Pair<String, Boolean>?>(null) }
    val list = remember(w) { titles(w) }
    val ids = profiles.map { it.id }.toSet()
    // A profile deleted since doesn't count.
    fun pickOf(t: Sorting) = picks[t.key]?.to.orEmpty().filter { it in ids }
    fun save(next: Map<String, Pick>) { picks = next; store.edit().putString(kept, json.encodeToString(next)).apply() }
    val picked = list.filter { pickOf(it).isNotEmpty() }
    val waiting = picked.filter { picks[it.key]?.done != true }
    val shown = list.filter { t -> within?.contains(t.key) != false && t.title.contains(query.trim(), ignoreCase = true) }
    val apply = {
        busy = true; said = null
        scope.launch {
            try {
                app.watch.refresh()
                val (moved, copied) = app.server.moveTitles(waiting.map { TitleMove(it.type, it.id, pickOf(it)) })
                save(picks + waiting.associate { it.key to Pick(pickOf(it), done = true) })
                app.watch.refresh()
                said = "$moved moved, and $copied kept in ${me.name} too." to false
            } catch (e: CancellationException) { throw e } catch (e: Exception) { said = "Nothing was moved. ${e.message ?: "The server couldn’t be reached."}" to true } finally { busy = false }
        }
    }

    Page("Sort titles into profiles", back) {
        val scroll = rememberLazyListState()
        LazyColumn(Modifier.fillMaxSize().imePadding().fadeEdges(scroll), scroll, PaddingValues(start = side(), end = side(), top = 10.dp, bottom = LocalClearance.current + 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item(key = "top") {
                Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp)) {
                    Hint("Pick who each title belongs to. Nothing moves until you press Apply.")
                    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                        Text("${picked.size} of ${list.size} picked", color = C.text, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                        ActionButton(if (waiting.isEmpty()) "Apply" else "Apply ${waiting.size}", Ion.checkmark, primary = true, busy = busy, enabled = waiting.isNotEmpty(), memoryKey = "sort-apply") { sure = true }
                    }
                    said?.let { (text, bad) -> Hint(text, if (bad) C.danger else C.success) }
                    Field(query, { query = it }, placeholder = "Search titles", icon = Ion.search, background = C.surface)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf("all" to "All", "todo" to "Still to do", "picked" to "Picked").forEach { (id, label) ->
                            Chip(label, view == id, "sort-$id", initial = id == "all") { view = id; within = if (id == "all") null else list.filter { pickOf(it).isNotEmpty() == (id == "picked") }.map { it.key }.toSet() }
                        }
                    }
                }
            }
            if (shown.isEmpty()) item(key = "none") { Hint(if (query.isNotBlank()) "No titles match." else if (view == "todo") "All done." else "Nothing here.") }
            items(shown, key = { it.key }) { t ->
                val to = pickOf(t)
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(C.surface).padding(12.dp), Arrangement.spacedBy(12.dp)) {
                    AsyncImage(Img.any(t.poster), null, Modifier.size(56.dp, 84.dp).clip(RoundedCornerShape(6.dp)).background(C.surfaceAlt), contentScale = ContentScale.Crop)
                    Column(Modifier.weight(1f), Arrangement.spacedBy(8.dp)) {
                        Column {
                            Text(t.title, color = C.text, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(listOfNotNull(if (t.type == "tv") "Show" else "Movie", t.year, t.standing, if (picks[t.key]?.done == true) "Sorted" else null).joinToString(" · "), color = C.textSecondary, fontSize = 12.sp, modifier = Modifier.padding(top = 2.dp))
                        }
                        @OptIn(ExperimentalLayoutApi::class)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            profiles.forEachIndexed { i, p ->
                                Chip(p.name, p.id in to, "sort-${t.key}-${p.id}", p to i, says = "${t.title}: ${p.name}") {
                                    if (!busy) { val next = if (p.id in to) to - p.id else to + p.id; save(if (next.isEmpty()) picks - t.key else picks + (t.key to Pick(next))) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if (sure) {
        val each = profiles.mapNotNull { p -> waiting.count { p.id in pickOf(it) }.takeIf { it > 0 }?.let { "${p.name}: $it" } }
        val leaving = waiting.count { me.id !in pickOf(it) }
        Confirm("Sort ${waiting.size} ${if (waiting.size == 1) "title" else "titles"}?", "${each.joinToString("\n")}\n\n${if (leaving > 0) "$leaving will leave ${me.name}." else "Nothing leaves ${me.name}."} Anything you haven’t picked stays as it is.", "Apply", { sure = false }) { apply() }
    }
}

@Composable
private fun Chip(label: String, on: Boolean, key: String, who: Pair<Profile, Int>? = null, says: String? = null, initial: Boolean = false, onClick: () -> Unit) {
    Focusable(Modifier.semantics { if (says != null) contentDescription = says; stateDescription = if (on) "On" else "Off" }, shape = RoundedCornerShape(8.dp), memoryKey = key, initial = initial, onClick = onClick) {
        Row(Modifier.background(if (on) C.brand else C.surfaceAlt).heightIn(min = 36.dp).padding(horizontal = 10.dp, vertical = 6.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
            who?.let { (p, i) -> Avatar(p, i, 20.dp) }
            Text(label, color = if (on) androidx.compose.ui.graphics.Color.White else C.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        }
    }
}
