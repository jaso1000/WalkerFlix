package com.walkerflix.app.ui

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.Limits
import com.walkerflix.app.data.ServerUser
import kotlinx.coroutines.launch

// The same choices as the web app (src/lib/users.ts).
internal val QUALITIES = listOf(0 to "No limit", 1080 to "1080p", 720 to "720p", 480 to "480p")
internal val SPEEDS = listOf(0 to "No limit") + listOf(40, 25, 15, 10, 8, 5, 3).map { it to "$it Mbps" }
private val DEVICES = listOf(0 to "No limit") + (1..5).map { it to if (it == 1) "1 device" else "$it devices" }

/** Settings > Accounts: people with their own sign-in and profiles, and what each may use. */
@Composable
internal fun UsersPage(app: AppState, back: () -> Unit) {
    var users by remember { mutableStateOf<List<ServerUser>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var open by keep("user") { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    fun load() { scope.launch { try { users = app.server.users(); error = null } catch (e: Exception) { error = e.message } } }
    LaunchedEffect(Unit) { load() }
    val done = { open = null; load() }
    val user = users?.find { it.id == open }
    androidx.activity.compose.BackHandler(open != null) { done() }
    // Each page finds its own first focus.
    CompositionLocalProvider(LocalFocusMemory provides remember(open) { FocusMemory() }) { when {
        open == "new" -> AddUser(app, done)
        user != null -> EditUser(app, user, { u -> users = users?.map { if (it.id == u.id) u else it } }, done)
        else -> Page("Accounts", back) {
            Body {
                Hint("For people outside your home. At home, add a profile instead.")
                val l = users
                if (l == null) { if (error == null) CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally), color = C.brand) }
                else CardBlock {
                    l.forEachIndexed { i, u ->
                        if (u.role == "admin") ListRow(u.username, "Admin", icon = Ion.personOutline, tint = C.brand, divider = i > 0) {}
                        else ListRow(u.username, "${if (u.shared) "Uses your services" else "Has their own services"} · ${u.limits.text.ifEmpty { "No limits" }}", icon = Ion.personOutline, chevron = true, divider = i > 0) { open = u.id }
                    }
                }
                error?.let { Hint(it, C.danger) }
                ActionButton("Add account", Ion.personAddOutline, wide = true, initial = true) { open = "new" }
            }
        }
    } }
}

/** What an account may use. */
@Composable
private fun ColumnScope.Allow(shared: Boolean, home: Boolean, limits: Limits, onShared: (Boolean) -> Unit, onHome: (Boolean) -> Unit, onLimits: (Limits) -> Unit, first: Boolean) {
    var menu by remember { mutableStateOf<String?>(null) }
    fun label(l: List<Pair<Int, String>>, v: Int, unit: String) = l.find { it.first == v }?.second ?: "$v $unit"
    GroupLabel("SERVICES")
    CardBlock {
        ListRow("Use my services", "They won’t see your keys", toggle = shared, divider = false, initial = first) { onShared(!shared) }
        ListRow("Can reach my home network", "For services they run there", toggle = home) { onHome(!home) }
    }
    if (!shared) Hint("They’ll need their own InfiniDysk and indexers.")
    GroupLabel("LIMITS")
    CardBlock {
        ListRow("Highest quality", value = label(QUALITIES, limits.maxHeight, "p"), chevron = true, divider = false) { menu = "quality" }
        ListRow("Bandwidth for each device", value = label(SPEEDS, limits.maxMbps, "Mbps"), chevron = true) { menu = "speed" }
        ListRow("Playing at once", value = label(DEVICES, limits.maxStreams, "devices"), chevron = true) { menu = "devices" }
    }
    Hint("Covers every profile on the account.")
    @Composable
    fun pick(title: String, options: List<Pair<Int, String>>, current: Int, set: (Int) -> Unit) = Menu(title, { menu = null }) { options.forEach { (v, l) -> MenuItem(l, selected = v == current) { menu = null; set(v) } } }
    when (menu) {
        "quality" -> pick("Highest quality", QUALITIES, limits.maxHeight) { onLimits(limits.copy(maxHeight = it)) }
        "speed" -> pick("Bandwidth for each device", SPEEDS, limits.maxMbps) { onLimits(limits.copy(maxMbps = it)) }
        "devices" -> pick("Playing at once", DEVICES, limits.maxStreams) { onLimits(limits.copy(maxStreams = it)) }
    }
}

@Composable
private fun AddUser(app: AppState, done: () -> Unit) {
    var name by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var shared by remember { mutableStateOf(true) }
    var home by remember { mutableStateOf(false) }
    var limits by remember { mutableStateOf(Limits()) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    Page("Add account", done) {
        Body {
            Field(name, { name = it }, Modifier.fillMaxWidth(), label = "Username", background = C.surface)
            Field(password, { password = it }, Modifier.fillMaxWidth(), label = "Password (at least 8 characters)", secret = true, background = C.surface)
            Allow(shared, home, limits, { shared = it }, { home = it }, { limits = it }, true)
            error?.let { Hint(it, C.danger) }
            ActionButton("Add account", Ion.personAddOutline, primary = true, busy = busy, enabled = name.isNotBlank() && password.length >= 8, modifier = Modifier.fillMaxWidth()) {
                busy = true
                scope.launch { try { app.server.addUser(name, password, shared, home, limits); done() } catch (e: Exception) { error = e.message ?: "Couldn’t add them"; busy = false } }
            }
            Hint("They can make their own profiles.")
        }
    }
}

@Composable
private fun EditUser(app: AppState, user: ServerUser, changed: (ServerUser) -> Unit, done: () -> Unit) {
    var password by remember { mutableStateOf<String?>(null) }
    var removing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var note by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    fun change(go: suspend () -> ServerUser) { scope.launch { try { changed(go()); error = null } catch (e: Exception) { error = e.message ?: "Couldn’t save that" } } }
    Page(user.username, done) {
        Body {
            Allow(user.shared, user.home, user.limits, { v -> change { app.server.changeUser(user.id, shared = v) } }, { v -> change { app.server.changeUser(user.id, home = v) } }, { v -> change { app.server.changeUser(user.id, limits = v) } }, true)
            GroupLabel("ACCOUNT")
            CardBlock {
                ListRow("Change password", "Signs them out on every device", icon = Ion.keyOutline, chevron = true, divider = false) { error = null; note = null; password = "" }
                ListRow("Delete account", icon = Ion.trashOutline, tint = C.danger, labelColor = C.danger) { removing = true }
            }
            note?.let { Hint(it, C.success) }
            error?.let { Hint(it, C.danger) }
        }
    }
    if (password != null) Prompt("New password for ${user.username}", listOf(PromptField("At least 8 characters", secret = true)), "Change password", { password = null }, error) { v ->
        change { app.server.changeUser(user.id, password = v[0]).also { password = null; note = "Password changed." } }
    }
    if (removing) Confirm("Delete ${user.username}?", "Their sign-in, profiles, lists and history are removed from the server. This can’t be undone.", "Delete account", { removing = false }) {
        scope.launch { try { app.server.deleteUser(user.id); done() } catch (e: Exception) { error = e.message } }
    }
}
