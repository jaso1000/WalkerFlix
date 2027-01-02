package com.walkerflix.app.ui

import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.walkerflix.app.data.AdminDevice
import com.walkerflix.app.data.AdminState
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.SessionState
import com.walkerflix.app.data.json
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.encodeToJsonElement

private fun dots(vararg s: String?) = s.filterNot { it.isNullOrEmpty() }.joinToString(" · ")
private fun lines(vararg s: String?) = s.filterNot { it.isNullOrEmpty() }.joinToString("\n")
private const val OWN = "Up to the device"
private val OWN_QUALITIES = listOf(0 to OWN, 2160 to "4K") + QUALITIES.drop(1)
private val OWN_SPEEDS = listOf(0 to OWN) + SPEEDS.drop(1)
private val AWAY_QUALITIES = listOf(0 to "Same as at home") + OWN_QUALITIES.drop(1)
private val AWAY_SPEEDS = listOf(0 to "Same as at home") + SPEEDS.drop(1)
/** What it goes by itself, when we know. */
private fun own(v: String?) = v?.let { "$it (its own)" } ?: OWN
private fun heightName(h: Int) = if (h >= 2160) "4K" else "${h}p"
private val PREFER = listOf(true to "Play it anyway", false to "Shrink it to fit")
private const val WEEK = 7 * 86_400_000L

/** Not used for a week, so out of the way. */
private fun old(d: AdminDevice) = !d.here && System.currentTimeMillis() - d.seen > WEEK
private fun seen(d: AdminDevice): String {
    val min = (System.currentTimeMillis() - d.seen) / 60_000
    return when { d.seen == 0L -> "Not used lately"; min < 2 -> "Active now"; min < 60 -> "Last used ${min}m ago"; min < 24 * 60 -> "Last used ${min / 60}hr ago"; else -> "Last used ${min / 1440}d ago" }
}
/** What the admin set for it. */
private fun rules(d: AdminDevice) = dots(if (d.blocked) "Playing is off" else null, d.lock?.let { "Locked to ${it.name}" }, d.limitText.takeIf { it.isNotEmpty() }?.let { "${if (d.prefer) "Prefers" else "Limited to"} $it" }, when (d.noDts) { true -> "Avoids DTS"; false -> "DTS allowed"; null -> null })
private fun look(d: AdminDevice) = when (d.kind) { "tv" -> Ion.tvOutline; "phone", "tablet" -> Ion.phonePortraitOutline; else -> Ion.globeOutline }

/** Settings > Admin: who's watching, the devices that are signed in and what each may do, and the rest only the admin looks after. The web app's is app/settings/admin.tsx. */
@Composable
internal fun AdminPage(app: AppState, nav: Nav, back: () -> Unit) {
    var state by keep("admin") { mutableStateOf<AdminState?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var open by keep("device") { mutableStateOf<String?>(null) }
    var all by keep("all") { mutableStateOf(false) }
    var clearing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val profile by app.profile.collectAsState()
    LaunchedEffect(Unit) { while (true) { try { state = app.server.admin(); error = null } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message }; delay(10_000) } }
    val device = state?.devices?.find { it.id == open }
    // The list remembers where you were in it; a device's page starts at its top.
    val listFocus = LocalFocusMemory.current
    fun close(gone: Boolean = false) { listFocus.restore = !gone; listFocus.settled = false; open = null }
    androidx.activity.compose.BackHandler(device != null) { close() }
    CompositionLocalProvider(LocalFocusMemory provides if (device == null) listFocus else remember(open) { FocusMemory() }) {
        if (device != null) return@CompositionLocalProvider DevicePage(app, device, { l -> state = state?.copy(devices = l); if (l.none { it.id == device.id }) close(gone = true) }) { close() }
        Page("Admin", back) {
            Body {
                error?.let { Hint(it, C.danger) }
                val s = state
                val own = ownsStats(SessionState(role = "admin"), profile)
                if (s == null) { if (error == null) CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally), color = C.brand) }
                else {
                    GroupLabel("WATCHING NOW")
                    if (s.watching.isEmpty()) Hint("Nobody’s watching.")
                    else CardBlock {
                        s.watching.forEachIndexed { i, w ->
                            val paused = w.state == "paused"
                            ListRow(
                                if (w.type == "tv") "${w.title} · S${w.season} E${w.episode}" else w.title, dots(w.who, w.device, if (w.away) "Away" else null), if (paused) "Paused" else "${w.percent}%",
                                icon = if (paused) Ion.pause else Ion.play, tint = C.success, chevron = own, divider = i > 0, memoryKey = "watching-${w.key}",
                            ) { if (own) nav.section("stats") }
                        }
                    }
                    // The rest signed in before 0.3.81 and haven't said what they are.
                    val known = s.devices.filter { it.here || it.seen > 0 }
                    val shown = known.filter { all || !old(it) }
                    GroupLabel("DEVICES (${known.size})")
                    CardBlock {
                        shown.forEachIndexed { i, d ->
                            val set = rules(d)
                            ListRow(
                                d.name, lines(dots(if (d.here) "This device" else seen(d), d.account, d.profile, if (d.away == true) "Away" else null), set), icon = look(d),
                                tint = if (d.blocked) C.danger else if (d.watching != null) C.success else if (set.isNotEmpty()) C.accent else C.brand,
                                chevron = true, divider = i > 0, memoryKey = "device-${d.id}", initial = i == 0,
                            ) { open = d.id }
                        }
                    }
                    val more = known.size - shown.size
                    if (more > 0) ActionButton("Show $more not used this week", wide = true) { all = true }
                    val stale = s.devices.count { it.old && it.watching == null }
                    val clear = "Sign out $stale old ${if (stale == 1) "sign-in" else "sign-ins"}"
                    if (stale > 0) ActionButton(clear, Ion.logOutOutline, wide = true) { clearing = true }
                    if (clearing && stale > 0) Confirm("$clear?", "Any still in use will need the password again.", "Sign out", { clearing = false }) {
                        clearing = false
                        scope.launch { try { val l = app.server.signOutOld(); state = state?.copy(devices = l) } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message } }
                    }
                }
                GroupLabel("PEOPLE")
                val k = s?.kept
                val stuck = (k?.stuck ?: 0) > 0
                CardBlock {
                    ListRow("Accounts", "Sign-ins and limits", s?.accounts?.toString(), icon = Ion.personAddOutline, tint = C.brand, chevron = true, divider = false) { nav.go(Screen.Settings("users")) }
                    if (own) ListRow("Who Can See Stats", icon = Ion.statsChartOutline, tint = C.brand, chevron = true) { nav.go(Screen.Settings("stats")) }
                    if (own) ListRow("Add to Others’ Lists", icon = Ion.personAddOutline, tint = C.brand, chevron = true) { nav.go(Screen.Settings("lists")) }
                }
                GroupLabel("STORAGE")
                CardBlock {
                    ListRow(
                        "Kept on Server",
                        if (k == null) "Shows and movies saved to your drive" else dots(if (k.titles == 1) "1 title" else "${k.titles} titles", if (k.size > 0) "${gigabytes(k.free)} free" else null, if (k.saving > 0) "${k.saving} to save" else null, if (stuck) "${k.stuck} stuck" else null),
                        icon = if (stuck) Ion.warningOutline else Ion.serverOutline, tint = if (stuck) C.danger else C.brand, chevron = true, divider = false,
                    ) { nav.go(Screen.Settings("kept")) }
                    ListRow("Backups", "Accounts, lists, history and settings", icon = Ion.archiveOutline, tint = C.brand, chevron = true) { nav.go(Screen.Settings("backups")) }
                }
                s?.server?.let { u -> WindowsServer(app, u, s.watching.size) { n -> state = state?.copy(server = n) } }
            }
        }
    }
}

@Composable
private fun DevicePage(app: AppState, d: AdminDevice, changed: (List<AdminDevice>) -> Unit, done: () -> Unit) {
    var menu by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    fun run(go: suspend () -> List<AdminDevice>) { menu = null; scope.launch { try { changed(go()); error = null } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Couldn’t save that" } } }
    fun change(what: String, to: JsonElement) = run { app.server.changeDevice(d.id, what to to) }
    fun <T> label(l: List<Pair<T, String>>, v: T) = l.find { it.first == v }?.second ?: "$v"
    Page(d.name, done) {
        Body {
            Hint(lines(
                d.model.takeIf { it != d.name }, dots("Signed in as ${d.account}", d.profile?.let { "last watched as $it" }),
                dots(seen(d), d.away?.let { if (it) "Away from home" else "At home" }, d.version?.let { "App $it" }), d.watching?.let { "Watching $it" },
            ))
            error?.let { Hint(it, C.danger) }
            CardBlock { ListRow("Name", value = d.name, icon = Ion.pencil, tint = C.brand, chevron = true, divider = false, initial = true) { menu = "name" } }
            val now = d.own?.now
            GroupLabel("QUALITY")
            CardBlock {
                ListRow("Highest quality", value = if (d.limits.maxHeight == 0) own(now?.maxHeight?.let { if (it > 0) heightName(it) else "Best for its screen" }) else label(OWN_QUALITIES, d.limits.maxHeight), chevron = true, divider = false) { menu = "quality" }
                ListRow("Bandwidth", value = if (d.limits.maxMbps == 0) own(now?.maxMbps?.let { if (it > 0) "$it Mbps" else "No limit" }) else label(OWN_SPEEDS, d.limits.maxMbps), chevron = true) { menu = "speed" }
                if (d.limitText.isNotEmpty()) ListRow("If only bigger is found", value = label(PREFER, d.prefer), chevron = true) { menu = "prefer" }
            }
            if (d.kind != "tv") {
                GroupLabel("AWAY FROM HOME")
                CardBlock {
                    val height = now?.cellHeight?.takeIf { it >= 0 && d.awayLimits.maxHeight == 0 }?.let { "${if (it > 0) heightName(it) else "Best"} on mobile data (its own)" }
                    val mbps = now?.cellMbps?.takeIf { it >= 0 && d.awayLimits.maxMbps == 0 }?.let { "${if (it > 0) "$it Mbps" else "No limit"} on mobile data (its own)" }
                    ListRow("Highest quality", memoryKey = "away-quality", value = height ?: label(AWAY_QUALITIES, d.awayLimits.maxHeight), chevron = true, divider = false) { menu = "awayQuality" }
                    ListRow("Bandwidth", memoryKey = "away-bandwidth", value = mbps ?: label(AWAY_SPEEDS, d.awayLimits.maxMbps), chevron = true) { menu = "awaySpeed" }
                }
            }
            if (" app" in d.model) {
                GroupLabel("SOUND")
                CardBlock { ListRow("Avoid DTS", "If the soundbar or TV can’t play it", when (d.noDts) { null -> own(d.own?.takeIf { it.known }?.let { if (it.noDts) "On" else "Off" }); true -> "On"; false -> "Off" }, chevron = true, divider = false) { menu = "dts" } }
            }
            GroupLabel("SET ON THE DEVICE")
            val theirs = d.own?.profiles.orEmpty()
            if (theirs.isNotEmpty()) CardBlock { theirs.forEachIndexed { i, p -> ListRow(p.name, p.text, if (p.only) "This device" else "All devices", divider = i > 0, memoryKey = "own-${p.id}") {} } }
            if (theirs.isEmpty()) Hint(if (d.own?.known == true) "Nothing set." else "Shows once the updated app is opened on it.")
            if (d.here) Hint("You’re using this one, so it can’t be locked or signed out here.")
            else {
                GroupLabel("ACCESS")
                CardBlock {
                    ListRow("Turn off playing", "It stays signed in, but nothing plays", toggle = d.blocked, divider = false) { change("blocked", JsonPrimitive(!d.blocked)) }
                    ListRow("Lock to a profile", "Until it’s unlocked here", d.lock?.name ?: "Off", icon = Ion.lockClosed, tint = C.brand, chevron = true) { menu = "lock" }
                    ListRow("Sign out", "For a lost or old device", icon = Ion.logOutOutline, tint = C.danger, labelColor = C.danger) { menu = "out" }
                }
            }
        }
    }
    @Composable
    fun <T> pick(title: String, options: List<Pair<T, String>>, current: T, set: (T) -> Unit) = Menu(title, { menu = null }) { options.forEach { (v, l) -> MenuItem(l, selected = v == current) { set(v) } } }
    when (menu) {
        "name" -> Prompt("Name this device", listOf(PromptField(placeholder = d.model, initial = if (d.name == d.model) "" else d.name)), "Save", { menu = null }) { v -> change("name", JsonPrimitive(v[0])) }
        "quality" -> pick("Highest quality", OWN_QUALITIES, d.limits.maxHeight) { change("limits", json.encodeToJsonElement(d.limits.copy(maxHeight = it))) }
        "speed" -> pick("Bandwidth", OWN_SPEEDS, d.limits.maxMbps) { change("limits", json.encodeToJsonElement(d.limits.copy(maxMbps = it))) }
        "awayQuality" -> pick("Quality away from home", AWAY_QUALITIES, d.awayLimits.maxHeight) { change("awayLimits", json.encodeToJsonElement(d.awayLimits.copy(maxHeight = it))) }
        "awaySpeed" -> pick("Bandwidth away from home", AWAY_SPEEDS, d.awayLimits.maxMbps) { change("awayLimits", json.encodeToJsonElement(d.awayLimits.copy(maxMbps = it))) }
        "dts" -> pick("Avoid DTS", listOf(null to OWN, true to "On", false to "Off"), d.noDts) { change("noDts", it?.let(::JsonPrimitive) ?: JsonNull) }
        "prefer" -> pick("If only bigger is found", PREFER, d.prefer) { change("prefer", JsonPrimitive(it)) }
        "lock" -> pick("Lock to a profile", listOf<Pair<String?, String>>(null to "Off") + d.profiles.map { it.id to it.name }, d.lock?.id) { change("lock", it?.let(::JsonPrimitive) ?: JsonNull) }
        "out" -> Confirm("Sign out ${d.name}?", "Anything playing on it stops. Its name and limits here are forgotten.", "Sign out", { menu = null }) { run { app.server.signOutDevice(d.id) } }
    }
}
