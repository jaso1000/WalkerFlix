package com.walkerflix.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.walkerflix.app.data.*
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private fun bytes(b: Double) = when { b >= 1e12 -> "%.2f TB".format(b / 1e12); b >= 1e9 -> "%.1f GB".format(b / 1e9); b >= 1e6 -> "%.0f MB".format(b / 1e6); else -> "%.0f KB".format(b / 1e3) }
private fun rate(bytesPerSecond: Double) = (bytesPerSecond * 8 / 1e6).let { if (it >= 10) "%.0f Mbps".format(it) else "%.1f Mbps".format(it) }
private fun fileTitle(path: String) = path.trimEnd('/').substringAfterLast('/').replace(Regex("\\.[A-Za-z0-9]{2,4}$"), "").replace(Regex("[._]+"), " ").trim()
private fun folder(path: String) = path.trimEnd('/').substringBeforeLast('/', "").substringAfterLast('/')

private val HEALTH = mapOf("healthy" to "Healthy", "unchecked" to "Not checked yet", "degraded" to "Degraded", "suspect" to "Suspect", "repairing" to "Repairing", "hidden" to "Hidden", "action_needed" to "Needs action", "ignored" to "Ignored")
private val PROVIDER = mapOf("connected" to "Connected", "waiting" to "Waiting", "paused" to "Paused", "failing" to "Failing", "login_rejected" to "Login rejected")
private fun words(m: Map<String, String>, s: String) = m[s] ?: s.replace('_', ' ').replaceFirstChar { it.uppercase() }

/** What InfiniDysk is streaming, has streamed, and how it's doing. Read-only. */
@Composable
fun InfiniDyskScreen(app: AppState, nav: Nav) {
    val sections by app.sections.collectAsState()
    val tabs = listOf("now" to "Now", "recent" to "Recent", "health" to "Health", "server" to "Server")
    // What each tab last showed, so swiping back to one doesn't start from a spinner.
    val seen = remember { mutableStateMapOf<String, Any>() }
    val clearance = LocalClearance.current
    val body: @Composable (String) -> Unit = { id ->
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = side(), vertical = 10.dp).padding(bottom = clearance), Arrangement.spacedBy(12.dp)) {
            when (id) {
                "now" -> Loaded(seen, id, 3_000, { app.server.dyskLive() }) { Now(it) }
                "recent" -> Loaded(seen, id, 30_000, { coroutineScope { val o = async { app.server.dyskOverview() }; val q = async { runCatching { app.server.dyskQueue() }.getOrDefault(emptyList()) }; o.await() to q.await() } }) { (o, q) -> Recent(o, q) }
                "health" -> Loaded(seen, id, 60_000, { coroutineScope { val h = async { app.server.dyskHealth() }; val p = async { app.server.dyskProblems() }; h.await() to p.await() } }) { (h, p) -> Health(h, p) }
                else -> Loaded(seen, id, 15_000, { coroutineScope { val s = async { app.server.dyskStatus() }; val p = async { app.server.dyskProviders() }; val o = async { runCatching { app.server.dyskOverview() }.getOrNull() }; Triple(s.await(), p.await(), o.await()) } }) { (s, p, o) -> Server(s, p, o) }
            }
        }
    }
    Page(sections.name("infinidysk"), null, Ion.infinite, C.infinidysk) {
        if (LocalTv.current) {
            var tab by rememberSaveable { mutableStateOf("now") }
            Tabs(tabs, tab, C.infinidysk) { tab = it }
            key(tab) { body(tab) }
        } else {
            val pager = rememberPagerState { tabs.size }
            val scope = rememberCoroutineScope()
            PagerHaptics(pager)
            Tabs(tabs, tabs[pager.targetPage].first, C.infinidysk) { id -> scope.launch { pager.animateScrollToPage(tabs.indexOfFirst { it.first == id }) } }
            HorizontalPager(pager, Modifier.weight(1f).fillMaxWidth(), key = { tabs[it].first }) { body(tabs[it].first) }
        }
    }
}

/** Loads, shows, and loads again every so often while it's on screen. */
@Composable
private fun <T : Any> Loaded(seen: MutableMap<String, Any>, id: String, every: Long, load: suspend () -> T, content: @Composable (T) -> Unit) {
    @Suppress("UNCHECKED_CAST") val data = seen[id] as T?
    var error by remember { mutableStateOf<String?>(null) }
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(Unit) {
        owner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                try { seen[id] = load(); error = null } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Couldn’t reach InfiniDysk" }
                delay(every)
            }
        }
    }
    error?.let { Text(it, color = C.danger, fontSize = 14.sp) }
    if (data != null) content(data) else if (error == null) androidx.compose.material3.CircularProgressIndicator(Modifier.padding(32.dp), color = C.infinidysk)
}

@Composable
private fun Tiles(vararg tiles: Pair<String, String>) = FlowRow(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp), Arrangement.spacedBy(10.dp), maxItemsInEachRow = if (LocalTv.current) 4 else 3) {
    tiles.forEach { (label, value) ->
        Column(Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(C.surface).padding(14.dp), Arrangement.spacedBy(4.dp)) {
            Text(value, color = C.infinidysk, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1)
            Text(label, color = C.textSecondary, fontSize = 12.sp)
        }
    }
}

/** A card the remote can land on, so the page scrolls on TV. */
@Composable
private fun Card(content: @Composable ColumnScope.() -> Unit) = Focusable(Modifier.fillMaxWidth(), zoom = 1f, shape = RoundedCornerShape(14.dp), enabled = LocalTv.current, onClick = {}) {
    Column(Modifier.fillMaxWidth().background(C.surface).padding(14.dp), Arrangement.spacedBy(5.dp), content = content)
}

@Composable
private fun Line(label: String, value: String, color: Color = C.text) = Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
    Text(label, color = C.textSecondary, fontSize = 14.sp, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
    Text(value, color = color, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
}

@Composable
private fun Head(title: String, detail: String? = null) {
    Text(title, color = C.text, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
    if (!detail.isNullOrEmpty()) Text(detail, color = C.textMuted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
}

@Composable
private fun Now(l: DyskLive) {
    Tiles("Streaming now" to "${l.reads.size}", "From Usenet" to rate(l.fetchBps), "Connections" to "${l.providers.sumOf { it.live }}/${l.providers.sumOf { it.max }}")
    if (l.reads.isEmpty()) Text("Nothing is streaming right now.", color = C.textMuted, fontSize = 14.sp)
    l.reads.forEach { r ->
        Card {
            Head(fileTitle(r.path), folder(r.path))
            Text(listOfNotNull(rate(r.bps), if (r.size > 0) "${bytes(r.position)} of ${bytes(r.size)}" else null, if (r.stalls > 0) "${r.stalls} stalls" else null).joinToString(" · "), color = C.textSecondary, fontSize = 13.sp)
            if (r.size > 0) ProgressLine((r.position / r.size).toFloat(), Modifier.clip(RoundedCornerShape(2.dp)), C.infinidysk)
        }
    }
    if (l.providers.isNotEmpty()) Card { Head("Providers"); l.providers.forEach { p -> Line(p.name.ifEmpty { p.key }, "${p.live}/${p.max} · ${rate(p.bps)}", if (p.failures > 0) C.accent else C.text) } }
    if (l.imports.isNotEmpty()) Card { Head("Importing"); l.imports.forEach { i -> Line(i.name ?: i.id, listOfNotNull(i.step, i.percent?.let { "%.0f%%".format(it) }).joinToString(" · ")) } }
}

@Composable
private fun Recent(o: DyskOverview, queue: List<DyskQueueItem>) {
    if (queue.isNotEmpty()) Card { Head("Queue"); queue.take(20).forEach { q -> Line(q.name, q.lastError ?: listOf(words(emptyMap(), q.status), bytes(q.totalBytes)).joinToString(" · "), if (q.lastError != null) C.danger else C.text) } }
    o.totals?.let { Tiles("Streamed (24 h)" to bytes(it.served), "Plays" to "${it.reads}", "Stalls" to "${it.stalls}") }
    if (o.reads.isEmpty()) Text("Nothing streamed in the last 24 hours.", color = C.textMuted, fontSize = 14.sp)
    o.reads.take(40).forEach { r -> Card { Head(fileTitle(r.path), folder(r.path)); Text(listOfNotNull(bytes(r.served), r.firstByteMs?.let { "started in %.1f s".format(it / 1000) }, if (r.stalls > 0) "${r.stalls} stalls" else null).joinToString(" · "), color = C.textSecondary, fontSize = 13.sp) } }
}

@Composable
private fun Health(h: List<DyskHealthCount>, p: DyskProblems) {
    Card { Head("Files"); if (h.isEmpty()) Line("No files yet", "") ; h.filter { it.files > 0 }.forEach { s -> Line(words(HEALTH, s.state), "%,d".format(s.files), if (s.state == "healthy") C.success else if (s.state in setOf("degraded", "action_needed")) C.danger else C.text) } }
    if (p.files.isEmpty()) Text("Nothing needs attention.", color = C.success, fontSize = 14.sp)
    else Text("${p.total} need attention", color = C.accent, fontSize = 15.sp, fontWeight = FontWeight.Bold)
    p.files.forEach { f -> Card { Head(fileTitle(f.path.ifEmpty { f.name }), folder(f.path)); Text(listOfNotNull(f.reason, if (f.size > 0) bytes(f.size) else null).joinToString(" · "), color = C.textSecondary, fontSize = 13.sp) } }
}

@Composable
private fun Server(s: DyskStatus, providers: List<DyskProviderStatus>, o: DyskOverview?) {
    Card {
        Head("InfiniDysk")
        Line("Version", s.version + (s.update?.version?.let { " ($it available)" } ?: ""))
        if (s.startedMs > 0) Line("Running for", ((System.currentTimeMillis() - s.startedMs) / 3_600_000).toLong().coerceAtLeast(0).let { if (it >= 48) "${it / 24} days" else "$it h" })
        s.mount?.let { Line("Folder", if (it.mounted) "Mounted" else it.reason ?: "Not mounted", if (it.mounted) C.success else C.danger) }
        s.cache?.let { Line("Disk cache", if (it.limit > 0) "${bytes(it.used)} of ${bytes(it.limit)}" else bytes(it.used)) }
    }
    if (providers.isNotEmpty()) Card { Head("Usenet providers"); providers.forEach { p -> val label = words(PROVIDER, p.state); Line(p.name ?: p.id, p.error ?: label, if (label == "Connected") C.success else if (p.error != null || label == "Failing" || label == "Login rejected") C.danger else C.text) } }
    o?.lifetime?.let { t -> Card { Head("All time"); Line("Streamed", bytes(t.served)); Line("From Usenet", bytes(t.fetched)); Line("Plays", "%,d".format(t.reads)); Line("Fastest", rate(t.peakBps)); Line("Imports", "${t.imports}" + if (t.importFailures > 0) " (${t.importFailures} failed)" else "") } }
}
