package com.walkerflix.app.ui

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.KIDS_LEVELS
import com.walkerflix.app.data.KidHidden
import com.walkerflix.app.data.ListItem
import com.walkerflix.app.data.OtherList
import com.walkerflix.app.data.Profile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * Adds a title to another profile's My List (on the same account), for the admin's own profile and any the admin turned it on
 * for. Stays open so it can go on more than one. The web app's is src/lib/othersLists.ts.
 */
@Composable
fun OthersMenu(app: AppState, item: ListItem, onDismiss: () -> Unit) {
    var list by remember { mutableStateOf<List<OtherList>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var adding by remember { mutableStateOf<String?>(null) }
    var above by remember { mutableStateOf<OtherList?>(null) } // rated above this one: sure?
    val scope = rememberCoroutineScope()
    suspend fun run(go: suspend () -> List<OtherList>) {
        try { list = go(); error = null } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Something went wrong" }
    }
    fun level(o: OtherList) = KIDS_LEVELS.find { it.id == o.kids }?.label ?: "Kids"
    fun add(o: OtherList, over: Boolean = false) {
        if (o.has || adding != null) return
        adding = o.key
        scope.launch {
            run {
                if (o.kids != null && !over && !app.kids.suits(o.kids, item.type, item.tmdbId, app.tmdb)) { above = o; list.orEmpty() }
                else app.server.addToOther(o.key, item, over)
            }
            adding = null
        }
    }
    LaunchedEffect(Unit) { run { app.server.others(item.type, item.tmdbId) } }
    above?.let { o ->
        val at = KIDS_LEVELS.find { it.id == o.kids }
        return Confirm("Add it for ${o.name} anyway?", "${item.title} is rated above what ${o.name} can watch, or has no rating. They’re set to ${level(o)}${at?.let { " (${it.detail})" }.orEmpty()}. They’ll be able to find and play this one.", "Add anyway", { above = null }) { add(o, over = true) }
    }
    Menu("Add ${item.title} to whose list?", onDismiss) {
        val all = list
        error?.let { Text(it, color = C.danger, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.padding(14.dp)) }
        if (all == null && error == null) Text("Loading…", color = C.textSecondary, fontSize = 14.sp, modifier = Modifier.padding(14.dp))
        if (all?.isEmpty() == true) Text("There are no other profiles on this account.", color = C.textSecondary, fontSize = 14.sp, modifier = Modifier.padding(14.dp))
        all?.forEach { o ->
            MenuItem(o.name, if (adding == o.key) "Adding…" else if (o.has) "On their list" else if (o.kids != null) "Kids: ${level(o)}" else null, selected = o.has, icon = Ion.personOutline) { add(o) }
        }
        // On a TV there's no Cancel, and something has to take the remote while the list loads.
        if (LocalTv.current) MenuItem("Done", icon = Ion.checkmark, onClick = onDismiss)
    }
}

/** Whether there's a kids profile to hide things from, and this isn't one. */
val AppState.canHide get() = !offline.value && profile.value?.kids == null && profiles.value.any { it.kids != null }

/** Hiding a title from the kids, whatever its rating. Stays open so it can be more than one. The web app's is src/lib/hideTitles.ts. */
@Composable
fun HideMenu(app: AppState, item: ListItem, onDismiss: () -> Unit) = HiddenList(app, "Hide ${item.title} from who?", onDismiss) { kids, busy, set ->
    kids.forEach { k ->
        val on = k.has(item)
        MenuItem(k.name, if (busy) "Saving…" else if (on) "Hidden. ${press()} to show it again" else KIDS_LEVELS.find { it.id == k.kids }?.label, selected = on, icon = if (on) Ion.eyeOffOutline else Ion.personOutline) { set(k, item, !on) }
    }
}

/** Everything hidden from one of them, to show again. */
@Composable
fun HiddenFrom(app: AppState, p: Profile, onDismiss: () -> Unit) = HiddenList(app, "Hidden from ${p.name}", onDismiss) { kids, busy, set ->
    val k = kids.find { it.id == p.id }
    if (k == null || k.titles.isEmpty()) Text("Nothing. To hide something from ${p.name}, open it on your own profile and choose Hide from kids under More.", color = C.textSecondary, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.padding(14.dp))
    else k.titles.forEach { t -> MenuItem(t.title, if (busy) "Saving…" else listOfNotNull(t.year, "${press()} to show it again").joinToString(" · "), icon = if (t.type == "tv") Ion.tvOutline else Ion.filmOutline) { set(k, t, false) } }
}

/** Lets a kids profile open everything on its list now, whatever the rating (its level was lowered since, say). */
@Composable
fun AllowList(app: AppState, p: Profile, onDismiss: () -> Unit) {
    var said by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    Menu(if (said == null) "Allow everything on ${p.name}’s list?" else "${p.name}’s list", onDismiss, cancel = said == null) {
        Text(said ?: "${p.name} will be able to open and play what’s on their My List now, even if it’s rated above what they can watch. Their rating stays the same for everything else.", color = C.textSecondary, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.padding(14.dp))
        if (said != null) MenuItem("OK", icon = Ion.checkmark, onClick = onDismiss)
        else {
            if (LocalTv.current) MenuItem("Cancel", onClick = onDismiss)
            MenuItem(if (busy) "Saving…" else "Allow it all") {
                if (!busy) {
                    busy = true
                    scope.launch {
                        said = try {
                            when (val n = app.server.allowList(p.id)) { 0 -> "There’s nothing on ${p.name}’s list yet."; 1 -> "${p.name} can open and play the one title on their list."; else -> "${p.name} can open and play all $n titles on their list." }
                        } catch (e: CancellationException) { throw e } catch (e: Exception) { e.message ?: "Something went wrong" }
                        busy = false
                    }
                }
            }
        }
    }
}

@Composable
private fun press() = if (LocalTv.current) "Press" else "Tap"

@Composable
private fun HiddenList(app: AppState, title: String, onDismiss: () -> Unit, rows: @Composable (List<KidHidden>, Boolean, (KidHidden, ListItem, Boolean) -> Unit) -> Unit) {
    var kids by remember { mutableStateOf<List<KidHidden>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    suspend fun run(go: suspend () -> List<KidHidden>) {
        try { kids = go(); error = null } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Something went wrong" }
    }
    LaunchedEffect(Unit) { run { app.server.hidden() } }
    Menu(title, onDismiss) {
        error?.let { Text(it, color = C.danger, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.padding(14.dp)) }
        if (kids == null && error == null) Text("Loading…", color = C.textSecondary, fontSize = 14.sp, modifier = Modifier.padding(14.dp))
        kids?.let { rows(it, busy) { k, t, on -> if (!busy) { busy = true; scope.launch { run { app.server.setHidden(k.id, t, on) }; busy = false } } } }
        // On a TV there's no Cancel, and something has to take the remote while the list loads.
        if (LocalTv.current) MenuItem("Done", icon = Ion.checkmark, onClick = onDismiss)
    }
}
