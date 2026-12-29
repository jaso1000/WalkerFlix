package com.walkerflix.app.ui

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.Newer
import com.walkerflix.app.data.Updates.State
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Release notes are Markdown on GitHub; here they're read as plain text. */
internal fun plainNotes(s: String) = s.lines().map { l -> l.trim().replace(Regex("^#+ *"), "").replace(Regex("^[-*] +"), "• ").replace("**", "").replace("`", "").replace(Regex("\\[([^\\]]+)]\\([^)]*\\)"), "$1") }.joinToString("\n").replace(Regex("\n{3,}"), "\n\n").trim()

@Composable
fun UpdatesPage(app: AppState, back: () -> Unit) {
    val updates = app.updates
    val scope = rememberCoroutineScope()
    val newer by updates.newer.collectAsState()
    val state by updates.state.collectAsState()
    var busy by remember { mutableStateOf(false) }
    var said by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var allowed by remember { mutableStateOf(updates.allowed) }
    /** Went off to allow it: carry on when they're back. */
    var waiting by remember { mutableStateOf<Newer?>(null) }
    fun check() {
        if (busy) return
        busy = true; said = null
        scope.launch {
            said = try { if (updates.check() == null) true to "You have the newest version." else null } catch (e: CancellationException) { throw e } catch (e: Exception) { false to ((e.message ?: "").takeIf { it.startsWith("GitHub") } ?: "Couldn’t reach GitHub. Check your connection and try again.") }
            busy = false
        }
    }
    LaunchedEffect(Unit) { check() }
    LifecycleResumeEffect(Unit) {
        allowed = updates.allowed
        waiting?.let { if (allowed) { waiting = null; updates.install(it) } }
        onPauseOrDispose {}
    }
    Page("App Updates", back) {
        Body {
            CardBlock {
                ListRow("This version", value = updates.current, divider = false) {}
                ListRow("Newest version", value = newer?.version ?: if (busy) "Checking…" else if (said?.first == true) updates.current else "Not known") {}
            }
            val n = newer
            val s = state
            if (n == null) {
                said?.let { (ok, m) -> Hint(m, if (ok) C.success else C.danger) }
                ActionButton("Check again", Ion.refresh, busy = busy, modifier = Modifier.fillMaxWidth(), initial = true) { check() }
            } else {
                when (s) {
                    is State.Fetching -> ActionButton("Cancel (${(s.done * 100).toInt()}% downloaded)", Ion.close, modifier = Modifier.fillMaxWidth(), initial = true) { updates.cancel() }
                    else -> ActionButton(if (s is State.Failed) "Try again" else "Update to ${n.version}", Ion.arrowDownCircle, primary = true, modifier = Modifier.fillMaxWidth(), initial = true) {
                        if (updates.allowed) updates.install(n) else { waiting = n; updates.askToAllow() }
                    }
                }
                if (s is State.Failed) Hint(s.why, C.danger)
                Hint(
                    if (s == State.Installing) "Android will ask if you want to update. WalkerFlix closes while it’s put in: open it again afterwards."
                    else if (!allowed) "Android first asks you to let WalkerFlix install updates. Turn that on, then come back here."
                    else "Downloads ${"%.0f".format(n.size / 1e6)} MB from GitHub. You stay signed in, and nothing you’ve saved is lost.",
                )
                if (n.notes.isNotEmpty()) { GroupLabel("WHAT’S NEW IN ${n.version}"); Hint(plainNotes(n.notes)) }
            }
        }
    }
}
