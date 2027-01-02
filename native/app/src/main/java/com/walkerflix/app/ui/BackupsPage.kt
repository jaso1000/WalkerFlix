package com.walkerflix.app.ui

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.Backup
import com.walkerflix.app.data.Backups
import com.walkerflix.app.data.ServerUpdate
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.ceil

private const val MIN_PASSWORD = 8
private val KIND = mapOf("auto" to "Nightly", "manual" to "Made by you", "update" to "Before an update", "restore" to "Before a restore", "upload" to "Uploaded")
private fun look(kind: String) = when (kind) { "auto" -> Ion.moonOutline; "update" -> Ion.arrowUpCircleOutline; "restore" -> Ion.arrowUndoOutline; "upload" -> Ion.cloudUploadOutline; else -> Ion.archiveOutline }
private fun whenAt(at: Long) = SimpleDateFormat("EEE d MMM, h:mm a", Locale.ENGLISH).format(Date(at))
private fun size(n: Double) = when { n < 1048576 -> "${ceil(n / 1024).toInt()} KB"; n < 1073741824 -> "${(n / 1048576).toInt()} MB"; else -> String.format(Locale.ENGLISH, "%.1f GB", n / 1073741824) }

/** What a password is wanted for. `first`: a new one, once typed. It's asked for twice, as a slip would make the backup useless. */
private data class Asking(val what: String, val b: Backup? = null, val first: String? = null)

/** Settings > Admin > Backups: the ones there are, making one, taking one away and putting one back. The web app's is app/settings/backups.tsx. */
@Composable
internal fun BackupsPage(app: AppState, nav: Nav, back: () -> Unit) {
    val tv = LocalTv.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var all by keep("backups") { mutableStateOf<Backups?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf<String?>(null) }
    var asking by remember { mutableStateOf<Asking?>(null) }
    var open by remember { mutableStateOf<Backup?>(null) }
    var restoring by remember { mutableStateOf<Backup?>(null) }
    var deleting by remember { mutableStateOf<Backup?>(null) }
    var second by remember { mutableStateOf(false) }
    /** The one being saved to this device, and its password. */
    var saving by remember { mutableStateOf<Pair<Backup, String?>?>(null) }

    /** One thing at a time. */
    fun run(what: String, then: (Backups) -> Unit = {}, go: suspend () -> Backups?) {
        if (busy != null) return
        busy = what; error = null
        scope.launch {
            try { go()?.let { all = it.copy(id = null); busy = null; then(it) } } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Something went wrong." }
            busy = null
        }
    }
    LaunchedEffect(Unit) { run("load") { app.server.backups() } }

    fun putBack(b: Backup, password: String? = null) = run("restore") {
        app.server.restoreBackup(b.id, password)
        // Nobody's signed in any more, and everything here is from before.
        app.forget(); nav.replace(Screen.Login); null
    }
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri: Uri? ->
        val (b, password) = saving ?: return@rememberLauncherForActivityResult
        saving = null
        if (uri != null) run("download") {
            withContext(Dispatchers.IO) { (ctx.contentResolver.openOutputStream(uri) ?: throw IOException("Couldn’t save it there.")).use { app.server.downloadBackup(b.id, password, it) } }
            null
        }
    }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) run("upload", { r -> restoring = r.list.find { it.id == r.id } }) {
            app.server.uploadBackup(withContext(Dispatchers.IO) { ctx.contentResolver.openInputStream(uri)?.use { it.readBytes() } } ?: throw IOException("Couldn’t open that file."))
        }
    }
    fun download(b: Backup, password: String? = null) { saving = b to password; save.launch(b.id) }
    fun answer(a: Asking, typed: String) {
        if (a.what != "restore") {
            if (typed.length < MIN_PASSWORD) { error = "Use a password of at least $MIN_PASSWORD characters."; asking = null; return }
            if (a.first == null) { error = null; asking = a.copy(first = typed); return }
            if (a.first != typed) { error = "Those passwords weren’t the same. Try again."; asking = null; return }
        }
        asking = null
        when (a.what) { "second" -> run("second") { app.server.setSecondPassword(typed) }; "download" -> download(a.b!!, typed); else -> putBack(a.b!!, typed) }
    }

    Page("Backups", back) {
        Body {
            (error ?: all?.wrong)?.let { Hint(it, C.danger) }
            mapOf("now" to "Backing up…", "restore" to "Restoring…", "upload" to "Uploading…", "download" to "Saving it…", "second" to "Saving…", "delete" to "Deleting…")[busy]?.let { Hint(it) }
            val l = all
            if (l == null) { if (error == null) CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally), color = C.brand); return@Body }
            CardBlock {
                ListRow("Back up every night", "Keeps the last 7", icon = Ion.moonOutline, tint = C.brand, toggle = l.auto, divider = false, initial = true) { run("auto") { app.server.setNightly(!l.auto) } }
                if (l.second.ready || l.second.on) ListRow("Save a copy in the second folder", if (l.second.on) "Locked with your password" else "Set a password to turn it on", if (l.second.on) "On" else "Off", Ion.serverOutline, if (l.second.wrong != null) C.danger else C.brand) {
                    if (l.second.on) second = true else asking = Asking("second")
                }
            }
            if (l.second.on) l.second.wrong?.let { Hint(it, C.danger) }
            ActionButton("Back up now", Ion.archiveOutline, primary = true, wide = true, busy = busy == "now", memoryKey = "backup-now") { run("now") { app.server.backUpNow() } }
            GroupLabel("BACKUPS (${l.list.size})")
            if (l.list.isEmpty()) Hint("None yet.")
            else CardBlock {
                l.list.forEachIndexed { i, b ->
                    val about = listOfNotNull(KIND[b.kind], size(b.size), if (b.there) if (b.here) "Copied" else "Second folder" else null, if (b.locked) "Needs its password" else null)
                    ListRow(whenAt(b.at), about.joinToString(" · "), icon = look(b.kind), tint = C.brand, chevron = true, divider = i > 0, memoryKey = "backup-${b.id}") { if (busy == null) open = b }
                }
            }
            // A TV has nowhere to keep a file, or to pick one from.
            if (!tv) ActionButton("Restore from a file", Ion.cloudUploadOutline, wide = true) { if (busy == null) pick.launch(arrayOf("*/*")) }
            Hint("Not included: videos kept on the server, and InfiniDysk’s own settings.")
        }
    }

    open?.let { b ->
        Menu(whenAt(b.at), { open = null }) {
            MenuItem("Restore", "${KIND[b.kind] ?: "Backup"} · WalkerFlix ${b.version}", icon = Ion.arrowUndoOutline) { open = null; restoring = b }
            if (!tv) MenuItem("Save to this device", icon = Ion.downloadOutline) { open = null; if (b.locked) download(b) else asking = Asking("download", b) }
            MenuItem("Delete", icon = Ion.trashOutline, danger = true) { open = null; deleting = b }
        }
    }
    restoring?.let { b ->
        Confirm("Go back to ${whenAt(b.at)}?", "Lists, history, accounts and settings go back to how they were then. How things are now is saved first.\n\nEveryone has to sign in again, and anything playing stops.", "Restore", { restoring = null }) {
            if (b.locked) asking = Asking("restore", b) else putBack(b)
        }
    }
    deleting?.let { b ->
        Confirm("Delete this backup?", if (b.here && b.there) "The copy in the second folder goes too. This can’t be undone." else "This can’t be undone.", "Delete", { deleting = null }) { run("delete") { app.server.deleteBackup(b.id) } }
    }
    if (second) Menu("Second folder", { second = false }) {
        MenuItem("Change the password", "Copies already there keep the old one", icon = Ion.keyOutline) { second = false; asking = Asking("second") }
        MenuItem("Stop saving copies", icon = Ion.close, danger = true) { second = false; run("second") { app.server.setSecondPassword(null) } }
    }
    asking?.let { a ->
        key(a.first != null) {
            val new = a.what != "restore"
            Prompt(
                if (!new) "This backup’s password" else if (a.first != null) "Type it again" else "Choose a password",
                listOf(PromptField(placeholder = if (new && a.first == null) "You’ll need it to restore" else "Password", secret = true)),
                if (new && a.first == null) "Next" else when (a.what) { "second" -> "Turn on"; "download" -> "Save"; else -> "Restore" }, { asking = null },
            ) { answer(a, it[0]) }
        }
    }
}

/** On Admin, when the server is the Windows one: its version, and updating it. */
@Composable
internal fun WindowsServer(app: AppState, u: ServerUpdate, watching: Int, changed: (ServerUpdate) -> Unit) {
    val scope = rememberCoroutineScope()
    var error by remember { mutableStateOf<String?>(null) }
    var waiting by remember { mutableStateOf(false) }
    var asked by remember { mutableStateOf(false) }
    var sure by remember { mutableStateOf(false) }
    fun run(go: suspend () -> ServerUpdate) {
        if (waiting) return
        waiting = true
        scope.launch { try { changed(go()); error = null } catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message ?: "Something went wrong." } finally { waiting = false } }
    }
    val note = error ?: u.failed ?: u.wrong
    GroupLabel("WINDOWS SERVER (BETA)")
    CardBlock {
        ListRow("Version", if (u.newest != null) "${u.newest} is out" else if (asked && !waiting && note == null) "Up to date" else null, u.version, Ion.logoWindows, if (u.newest != null) C.accent else C.brand, divider = false) {}
        ListRow("Update by itself", "At night, when nobody’s watching", toggle = u.auto) { run { app.server.setAutoUpdate(!u.auto) } }
    }
    if (u.busy) Hint(if (u.step == "installing") "Installing. This page comes back by itself." else "Downloading the update…") else note?.let { Hint(it, C.danger) }
    if (!u.busy) {
        if (u.newest != null) ActionButton("Update to ${u.newest}", Ion.downloadOutline, wide = true, memoryKey = "server-update") { sure = true }
        else ActionButton(if (waiting) "Checking…" else "Check for updates", wide = true, memoryKey = "server-update") { asked = true; run { app.server.lookForUpdate() } }
    }
    if (sure) Confirm("Update to ${u.newest}?", if (watching > 0) "${if (watching == 1) "Someone is" else "$watching people are"} watching, and it will stop for them." else "The server is away for a minute or two.", "Update", { sure = false }) { run { app.server.updateServer() } }
}
