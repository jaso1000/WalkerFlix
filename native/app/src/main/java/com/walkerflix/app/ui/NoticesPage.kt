package com.walkerflix.app.ui

import android.Manifest
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.NoticePrefs
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Settings > Notifications. The web app's is app/settings/notifications.tsx. */
@Composable
fun NoticesPage(app: AppState, back: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val profile by app.profile.collectAsState()
    val id = profile?.id ?: return
    val notices = app.notices
    var prefs by remember { mutableStateOf<NoticePrefs?>(null) }
    var on by remember { mutableStateOf(notices.isOn(id)) }
    var versions by remember { mutableStateOf(notices.versions) }
    var busy by remember { mutableStateOf(false) }
    var said by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    fun work(f: suspend () -> Unit) {
        if (busy) return
        busy = true; said = null
        scope.launch {
            try { f() } catch (e: CancellationException) { throw e } catch (e: Exception) { said = false to (e.message ?: "That didn’t work. Try again.") }
            busy = false
        }
    }
    fun turnOn() = work { notices.turnOn(id, prefs ?: notices.load(id)); on = notices.isOn(id) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        // Android stops asking after two noes: its own page is the only way then.
        if (notices.allowed) turnOn() else said = false to "Android is blocking notifications from WalkerFlix. Allow them in Android’s settings, then turn this on."
    }
    LaunchedEffect(id) { work { prefs = notices.load(id) } }
    LifecycleResumeEffect(id) { on = notices.isOn(id); onPauseOrDispose {} }
    fun change(p: NoticePrefs) { val was = prefs; prefs = p; scope.launch { runCatching { notices.save(id, p) }.onFailure { if (it is CancellationException) throw it; prefs = was; said = false to (it.message ?: "That didn’t save.") } } }

    Page("Notifications", back) {
        Body {
            Hint("Hear when something on ${profile?.name}’s My List comes out, even with WalkerFlix closed.")
            GroupLabel("THIS PHONE")
            CardBlock {
                ListRow("Notifications on this phone", "Checked about once an hour", toggle = on, divider = false, initial = true) {
                    if (on) work { notices.turnOff(id); on = false }
                    else if (notices.allowed) turnOn()
                    else if (Build.VERSION.SDK_INT >= 33) runCatching { ask.launch(Manifest.permission.POST_NOTIFICATIONS) }
                    else said = false to "Android is blocking notifications from WalkerFlix. Allow them in Android’s settings, then turn this on."
                }
                if (on) ListRow("Send a test", icon = Ion.notificationsOutline, tint = C.accent) { notices.test() }
                if (!notices.allowed && said?.first == false) ListRow("Open Android’s settings", icon = Ion.settingsOutline, chevron = true) {
                    runCatching { ctx.startActivity(if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName) else Intent(Settings.ACTION_SETTINGS)) }
                }
            }
            if (on) Hint("With this on for more than one profile, each notification says whose list it’s from.")
            said?.let { (ok, m) -> Hint(m, if (ok) C.success else C.danger) }
            val p = prefs ?: return@Body
            GroupLabel("TELL ME ABOUT")
            CardBlock {
                ListRow("New episodes", "Of the shows on your list", toggle = p.episodes, divider = false) { change(p.copy(episodes = !p.episodes)) }
                ListRow("New seasons", "When one starts, or comes out all at once", toggle = p.seasons) { change(p.copy(seasons = !p.seasons)) }
                ListRow("Digital releases", "When a movie can be watched at home", toggle = p.home) { change(p.copy(home = !p.home)) }
                ListRow("Cinema releases", "When a movie opens in your region", toggle = p.cinema) { change(p.copy(cinema = !p.cinema)) }
            }
            Hint("These follow your profile onto every device. Episodes are announced once they’ve really aired, and ones you’ve already watched aren’t.")
            if (on) {
                CardBlock { ListRow("New versions of WalkerFlix", "When there’s an update for this app", toggle = versions, divider = false) { versions = !versions; notices.versions = versions } }
            }
        }
    }
}
