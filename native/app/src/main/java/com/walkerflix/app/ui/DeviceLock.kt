package com.walkerflix.app.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.Profile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

// Keeping this device to one profile (a child's tablet). The server holds the lock, so nothing done here undoes
// it but the account's password, or the admin from another device. The web app's is src/components/DeviceLock.tsx.

@Composable
internal fun LockMenu(app: AppState, profiles: List<Profile>, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var who by remember { mutableStateOf<Profile?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val p = who
    if (error != null) Menu(null, onDismiss, cancel = false) { MenuItem("Couldn’t lock it", error, onClick = onDismiss) }
    else if (p == null) Menu("Lock this device to who?", onDismiss) { profiles.forEach { x -> MenuItem(x.name, if (x.kids != null) "Kids profile" else null, icon = Ion.personOutline) { who = x } } }
    else Menu("Lock to ${p.name}?", onDismiss) {
        Box(Modifier.padding(14.dp)) {
            Hint("WalkerFlix on this device will always open as ${p.name}. The other profiles and most settings are gone until someone enters your account’s password.${if (p.kids == null) " ${p.name} isn’t a kids profile, so it can still find everything." else ""}")
        }
        MenuItem("Lock this device", icon = Ion.lockClosedOutline) { scope.launch { try { app.lockTo(p.id); onDismiss() } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Something went wrong." } } }
    }
}

@Composable
internal fun UnlockPrompt(app: AppState, nav: Nav, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    Prompt("Unlock this device", listOf(PromptField(placeholder = "Your account’s password", secret = true)), "Unlock", onDismiss, error, busy) { v ->
        if (v[0].isNotEmpty() && !busy) {
            busy = true
            scope.launch { try { app.unlock(v[0]); nav.forgetSections(); nav.replace(Screen.Who()) } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Something went wrong."; busy = false } }
        }
    }
}
