@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)

package com.walkerflix.app.ui

import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.sp
import com.walkerflix.app.data.ApiError
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.Filters
import com.walkerflix.app.data.Named
import com.walkerflix.app.data.PlayRequest
import kotlinx.coroutines.launch

/** Where you are in the app. A plain back stack - Back pops it. */
sealed interface Screen {
    data object Login : Screen
    /** Who's watching. `again`: asked on opening the app or coming back to it, so even the last profile's PIN is wanted. */
    data class Who(val manage: Boolean = false, val again: Boolean = false) : Screen
    /** A nav section: library (Home), shows, movies, spin, stats, franchises, infinidysk or settings. */
    data class Section(val id: String) : Screen
    /** A title; with a season (and episode) it opens there instead of at the top. */
    data class Detail(val type: String, val id: Int, val season: Int? = null, val episode: Int? = null) : Screen
    data class Episode(val show: Int, val season: Int, val episode: Int) : Screen
    data class Person(val id: Int) : Screen
    /** A See all page; a streaming service, studio or person narrows it from the start. */
    data class Category(val category: String, val media: String = "all", val title: String? = null, val preset: Filters = Filters()) : Screen
    data class Gallery(val type: String, val id: Int, val title: String) : Screen
    data class Search(val query: String = "", val voice: Boolean = false) : Screen
    data class Player(val request: PlayRequest) : Screen
    /** Choose release: to play it, or (`keep`) to save it on the server. */
    data class Releases(val request: PlayRequest, val keep: com.walkerflix.app.data.KeepFor? = null) : Screen
    data class Settings(val page: String, val arg: String = "") : Screen
    /** Spinning a saved wheel, and making or changing one. */
    data class Wheel(val id: String) : Screen
    data class WheelEdit(val id: String? = null) : Screen
    /** One franchise, in watch order. */
    data class Franchise(val id: String) : Screen
}

/** A page on the stack. `kept` holds what it has loaded, so coming Back shows it as you left it. */
class Entry(val key: String, val screen: Screen, val kept: HashMap<String, Any> = HashMap())

val LocalKept = staticCompositionLocalOf { HashMap<String, Any>() }

/** Like remember, but survives opening another page on top and coming back. */
@Suppress("UNCHECKED_CAST")
@Composable
fun <T : Any> keep(key: String, init: () -> T): T {
    val kept = LocalKept.current
    return remember(kept, key) { kept.getOrPut(key, init) as T }
}

class Nav(start: Screen) {
    private var n = 0
    private val sections = HashMap<String, Entry>()
    private fun entry(s: Screen) = if (s is Screen.Section) sections.getOrPut(s.id) { Entry("section-${s.id}", s) } else Entry("${n++}", s)
    /** Another profile: nothing the sections remembered applies any more. */
    fun forgetSections() = sections.clear()
    val stack = mutableStateListOf(entry(start))
    val top get() = stack.last()
    /** The nav section you're in, whatever is open on top of it. */
    val section get() = (stack.lastOrNull { it.screen is Screen.Section }?.screen as? Screen.Section)?.id
    fun go(s: Screen) { stack.add(entry(s)) }
    /** Swaps the page you're on for another (Choose release -> player), so Back skips it. */
    fun swap(s: Screen) { stack[stack.lastIndex] = entry(s) }
    /** In one go: anything drawn in between would find no page at all. */
    fun replace(s: Screen) { val e = entry(s); androidx.compose.runtime.snapshots.Snapshot.withMutableSnapshot { stack.clear(); stack.add(e) } }
    fun back(): Boolean = if (stack.size > 1) { stack.removeAt(stack.lastIndex); true } else false
    /** How often Home was tapped in the nav bar: each time empties its search box. */
    var homeTaps by mutableIntStateOf(0)
        private set
    /** A section's button in the nav bar. */
    fun tapped(id: String) { if (id == "library") homeTaps++; section(id) }
    /** Sections are siblings: switching replaces the section instead of stacking them. */
    fun section(id: String) {
        // Downloads is a side trip from wherever you are (Settings, a title), so Back returns there.
        if (id == "downloads" && stack.first().screen.let { it is Screen.Section && it.id != id }) { if (top.screen != Screen.Section(id)) go(Screen.Section(id)) }
        else if (section != id || stack.size > 1) replace(Screen.Section(id))
    }
}

@Composable
fun Root(app: AppState) {
    MaterialTheme(colorScheme = darkColorScheme(primary = C.brand, background = C.background, surface = C.surface, onSurface = C.text)) {
        var ready by remember { mutableStateOf(false) }
        var offline by remember { mutableStateOf<String?>(null) }
        var attempt by remember { mutableIntStateOf(0) }
        val nav = remember { Nav(if (app.session.signedIn) Screen.Who(again = true) else Screen.Login) }
        val scope = rememberCoroutineScope()
        val enter = { nav.forgetSections(); nav.replace(Screen.Section(if (app.offline.value) "downloads" else app.sections.value.let { s -> s.startup.takeIf { it in s.visible(app.profile.value) } ?: "library" })) }

        val tv = LocalTv.current
        // A TV is shared, so it asks who's watching every time (unless there's nobody to choose between).
        fun asks() = app.profiles.value.let { p -> tv && (p.size > 1 || p.any { it.pin != null }) }
        // Closed with Home, or the TV was turned off: ask again on coming back. Not after a screensaver.
        if (tv) WhenTvStops(paused = { true }, once = false) {
            if (app.profile.value != null && asks() && (nav.top.screen as? Screen.Who)?.again != true) nav.replace(Screen.Who(again = true))
        }

        // Signed in already: a phone goes straight to its last profile, unless that has a PIN.
        LaunchedEffect(attempt) {
            if (app.session.signedIn && app.profile.value == null) {
                offline = null
                ready = false
                try {
                    val last = app.loadProfiles().find { it.id == app.session.activeProfile }
                    if (last != null && last.pin == null && !asks()) { app.switchTo(last); enter() }
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Exception) {
                    if ((e as? ApiError)?.status != 401) offline = "Can’t reach your WalkerFlix server at ${app.routes.now}.\n${e.message ?: ""}"
                }
            } else if (tv && app.session.signedIn && app.profile.value != null && !asks() && nav.section == null) enter()
            ready = true
        }
        // The server ended this session (password changed, signed out elsewhere).
        val signedOut by app.signedOut.collectAsState()
        LaunchedEffect(signedOut) { if (signedOut > 0 && app.session.token != null) { app.forget(); offline = null; nav.replace(Screen.Login) } }

        // The admin locked this device to a profile meanwhile: start again as that one.
        val lockedOut by app.lockedOut.collectAsState()
        LaunchedEffect(lockedOut) { if (lockedOut > 0) { app.relock(); nav.forgetSections(); nav.replace(Screen.Who(again = true)); attempt++ } }

        // Started with no connection: look for it now and then. A change of network looks at once.
        val noServer by app.offline.collectAsState()
        androidx.lifecycle.compose.LifecycleResumeEffect(noServer) {
            val job = scope.launch { while (noServer) { kotlinx.coroutines.delay(45_000); runCatching { app.reconnect() } } }
            onPauseOrDispose { job.cancel() }
        }

        // Notifications say so on a phone that has them on. A TV has none, so a word once it's open.
        val ctx = androidx.compose.ui.platform.LocalContext.current
        LaunchedEffect(nav.section != null) {
            if (nav.section == null) return@LaunchedEffect
            app.notices.plan()
            app.updates.look()
            app.updates.sayOnce()?.let { kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) { android.widget.Toast.makeText(ctx, "WalkerFlix $it is ready: Settings > App Updates", android.widget.Toast.LENGTH_LONG).show() } }
        }

        // Android TV search and voice: open what was asked for once someone's watching.
        val ask by app.external.collectAsState()
        LaunchedEffect(ask, nav.section) {
            val a = ask ?: return@LaunchedEffect
            if (nav.section == null) return@LaunchedEffect
            app.external.value = null
            if (a is Screen.Search && app.profile.value?.onlyList == true) return@LaunchedEffect
            if (nav.top.screen is Screen.Player) nav.back()
            if (a is Screen.Section) nav.section(a.id) else nav.go(a)
        }

        BackHandler(enabled = nav.stack.size > 1) { nav.back() }
        // Back from another section goes Home before leaving the app.
        val home = app.sections.collectAsState().value.order.firstOrNull() ?: "library"
        BackHandler(enabled = nav.stack.size == 1 && nav.section != null && nav.section != home) { nav.section(home) }

        val holder = rememberSaveableStateHolder()
        val live = nav.stack.map { it.key }.toSet()
        val known = remember { mutableSetOf<String>() }
        LaunchedEffect(live) {
            (known - live).filterNot { it.startsWith("section-") }.forEach { holder.removeState(it); known.remove(it) }
            known.addAll(live)
        }
        val profileId = app.profile.collectAsState().value?.id
        LaunchedEffect(profileId) { listOf("library", "shows", "movies", "spin", "stats", "franchises", "infinidysk", "settings", "downloads").forEach { if ("section-$it" != nav.top.key) holder.removeState("section-$it") } }

        Box(Modifier.fillMaxSize().background(C.background)) {
            val down = offline
            if (!ready) Loading()
            else if (down != null) Centered {
                Text(down, color = C.textSecondary, fontSize = 15.sp, textAlign = TextAlign.Center)
                ActionButton("Try again", Ion.refresh, primary = true, initial = true) { attempt++ }
                ActionButton("Sign in to another server") { scope.launch { app.forget(); offline = null; nav.replace(Screen.Login) } }
            }
            else CompositionLocalProvider(LocalBringIntoViewSpec provides if (LocalTv.current) rememberRoomy() else LocalBringIntoViewSpec.current) {
                val top = nav.top
                Chrome(app, nav, top.screen) {
                    key(top.key) {
                        holder.SaveableStateProvider(top.key) {
                            CompositionLocalProvider(LocalFocusMemory provides rememberFocusMemory(), LocalKept provides top.kept) {
                                when (val s = top.screen) {
                                    Screen.Login -> LoginScreen(app) { nav.replace(Screen.Who()) }
                                    is Screen.Who -> WhoScreen(app, s.manage, s.again, if (nav.stack.size > 1) ({ nav.back() }) else null) { enter() }
                                    is Screen.Section -> when (s.id) {
                                        "infinidysk" -> InfiniDyskScreen(app, nav)
                                        "downloads" -> DownloadsScreen(app, nav)
                                        "spin" -> SpinScreen(app, nav)
                                        "stats" -> StatsScreen(app, nav)
                                        "franchises" -> FranchisesScreen(app, nav)
                                        "settings" -> SettingsScreen(app, nav)
                                        "shows" -> LibraryScreen(app, nav, "tv")
                                        "movies" -> LibraryScreen(app, nav, "movie")
                                        else -> HomeScreen(app, nav)
                                    }
                                    is Screen.Detail -> DetailScreen(app, nav, s.type, s.id, s.season, s.episode)
                                    is Screen.Episode -> EpisodeScreen(app, nav, s)
                                    is Screen.Person -> PersonScreen(app, nav, s.id)
                                    is Screen.Category -> CategoryScreen(app, nav, s)
                                    is Screen.Gallery -> GalleryScreen(app, nav, s)
                                    is Screen.Search -> SearchScreen(app, nav, s)
                                    is Screen.Player -> PlayerScreen(app, nav, s.request)
                                    is Screen.Releases -> ReleasesScreen(app, nav, s.request, s.keep)
                                    is Screen.Settings -> SettingsPage(app, nav, s.page, s.arg)
                                    is Screen.Wheel -> WheelScreen(app, nav, s.id)
                                    is Screen.Franchise -> FranchiseScreen(app, nav, s.id)
                                    is Screen.WheelEdit -> WheelEditScreen(app, nav, s.id)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
