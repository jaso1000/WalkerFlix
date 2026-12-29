package com.walkerflix.app.ui

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkerflix.app.BuildConfig
import com.walkerflix.app.data.*
import kotlinx.coroutines.launch
import java.util.Locale

private fun serviceLook(id: String): Pair<String, Color> = when (id) {
    "infinidysk" -> Ion.infinite to C.infinidysk
    "tmdb" -> Ion.film to C.green
    "omdb" -> Ion.star to C.accent
    else -> Ion.search to C.info
}

/** The scrolling body all settings pages share. */
@Composable
internal fun Body(scroll: ScrollState = rememberScrollState(), max: androidx.compose.ui.unit.Dp = 720.dp, content: @Composable ColumnScope.() -> Unit) = Column(
    Modifier.fillMaxSize().imePadding().fadeEdges(scroll).verticalScroll(scroll).padding(horizontal = side(), vertical = 10.dp).padding(bottom = LocalClearance.current).widthIn(max = max),
    Arrangement.spacedBy(10.dp), content = content,
)

@Composable
internal fun Hint(text: String, color: Color = C.textSecondary) = Text(text, color = color, fontSize = 13.sp, lineHeight = 18.sp)

@Composable
fun SettingsScreen(app: AppState, nav: Nav) {
    val profile by app.profile.collectAsState()
    val sections by app.sections.collectAsState()
    var me by keep("me") { mutableStateOf<SessionState?>(null) }
    val configs = keep("configs") { mutableStateMapOf<String, ServiceConfig>() }
    var leaving by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { app.updates.look() }
    LaunchedEffect(Unit) {
        runCatching { me = app.server.me() }
        SERVICES.forEach { s -> launch { runCatching { configs[s.id] = app.server.config(s.id) } } }
    }
    Page(sections.name("settings"), null, Ion.settings) {
        Body {
            GroupLabel("PROFILES")
            CardBlock {
                ListRow("Switch profile", "Watching as ${profile?.name ?: ""}", icon = Ion.peopleOutline, tint = C.brand, chevron = true, divider = false, initial = true) { nav.go(Screen.Who()) }
                ListRow("Manage profiles", "Names, pictures, kids profiles and PINs", icon = Ion.personAddOutline, tint = C.brand, chevron = true) { nav.go(Screen.Who(manage = true)) }
            }
            GroupLabel("YOUR PROFILE")
            CardBlock {
                ListRow("Playback & Quality", "Resolution, next episode and subtitles" + (me?.limits?.text?.takeIf { it.isNotEmpty() }?.let { ". This account: $it" } ?: ""), icon = Ion.playCircleOutline, tint = C.success, chevron = true, divider = false) { nav.go(Screen.Settings("playback")) }
                if (!BuildConfig.TV) ListRow("Notifications", "New episodes, seasons and releases on your list", icon = Ion.notificationsOutline, tint = C.accent, chevron = true) { nav.go(Screen.Settings("notices")) }
                ListRow("Section Order", "What the nav bar shows first", icon = Ion.reorderFourOutline, tint = C.info, chevron = true) { nav.go(Screen.Settings("order")) }
                ListRow("Import My List & History", "From Radarr, Sonarr and Plex", icon = Ion.cloudDownloadOutline, tint = C.accent, chevron = true) { nav.go(Screen.Settings("import")) }
            }
            GroupLabel("THIS DEVICE")
            val atHome by app.routes.atHome.collectAsState()
            val newer by app.updates.newer.collectAsState()
            CardBlock {
                ListRow("Connection", if (atHome) "Local address" else app.session.server, icon = Ion.serverOutline, chevron = true, divider = false) { nav.go(Screen.Settings("connection")) }
                if (!BuildConfig.TV) ListRow("Downloads", "Movies and episodes saved on this phone", icon = Ion.downloadOutline, tint = C.green, chevron = true) { nav.section("downloads") }
                ListRow("App Updates", newer?.let { "${it.version} is ready to install" } ?: "You have ${BuildConfig.VERSION_NAME}", icon = Ion.arrowDownCircle, tint = if (newer != null) C.accent else C.textSecondary, chevron = true) { nav.go(Screen.Settings("updates")) }
            }
            if (me?.shared != true) {
            GroupLabel("SERVICES")
            profile?.servicesFrom?.let { from -> app.profiles.value.find { it.id == from }?.let { Hint("Shared with ${it.name}’s profile: a change here changes it for both.") } }
            CardBlock {
                SERVICES.forEachIndexed { i, s ->
                    val (icon, tint) = serviceLook(s.id)
                    val c = configs[s.id]
                    ListRow(s.label, if (c == null) null else if (!c.isConfigured) "Not set up" else if (!sections.isOn(s.id)) "Off" else "Connected", icon = icon, tint = tint, chevron = true, divider = i > 0) { nav.go(Screen.Settings("service", s.id)) }
                }
            }
            }
            if (me?.role == "admin") {
                GroupLabel("SERVER")
                CardBlock {
                    ListRow("Accounts", "Other people’s sign-ins, and what they can use", icon = Ion.personAddOutline, tint = C.brand, chevron = true, divider = false) { nav.go(Screen.Settings("users")) }
                    ListRow("Kept on Server", "Shows and movies saved to your drive", icon = Ion.serverOutline, tint = C.brand, chevron = true) { nav.go(Screen.Settings("kept")) }
                    if (ownsStats(me, profile)) ListRow("Who Can See Stats", "Show the Stats section on other profiles", icon = Ion.statsChartOutline, tint = C.brand, chevron = true) { nav.go(Screen.Settings("stats")) }
                    if (ownsStats(me, profile)) ListRow("Add to Others’ Lists", "Who can add to other people’s My List", icon = Ion.personAddOutline, tint = C.brand, chevron = true) { nav.go(Screen.Settings("lists")) }
                }
            }
            GroupLabel("ACCOUNT")
            CardBlock {
                ListRow("Change Password", me?.username ?: app.session.username, icon = Ion.keyOutline, chevron = true, divider = false) { nav.go(Screen.Settings("password")) }
                ListRow("Log out", icon = Ion.logOutOutline, tint = C.danger, labelColor = C.danger) { leaving = true }
            }
            Hint("WalkerFlix ${BuildConfig.VERSION_NAME}${if (BuildConfig.TV) " for Android TV" else ""}", C.textMuted)
        }
    }
    if (leaving) Confirm("Log out?", "You’ll need your password to sign in on this device again.", "Log out", { leaving = false }) { scope.launch { app.logout(); nav.replace(Screen.Login) } }
}

@Composable
fun SettingsPage(app: AppState, nav: Nav, page: String, arg: String) {
    val back = { nav.back(); Unit }
    when (page) {
        "service" -> SERVICES.find { it.id == arg }?.let { ServicePage(app, it, back) }
        "order" -> OrderPage(app, back)
        "playback" -> PlaybackPage(app, back)
        "import" -> ImportPage(app, back)
        "password" -> PasswordPage(app, back)
        "users" -> UsersPage(app, back)
        "kept" -> KeptPage(app, nav, back)
        "stats" -> AccessPage(app, "Who Can See Stats", "stats/viewers", "Your own profile always has Stats in its nav bar. Turn it on for anyone else who should see what everyone watches.", "Kids profiles never see it.", back)
        "lists" -> AccessPage(app, "Add to Others’ Lists", "lists/adders", "Your own profile can always add movies and shows to the My List of your account’s other profiles. Turn it on for anyone else who should be able to.", "It only reaches profiles on the same account. They can only add, not remove, and a kids profile’s list only takes what it’s allowed to watch.", back)
        "connection" -> ConnectionPage(app, back)
        "updates" -> UpdatesPage(app, back)
        "notices" -> NoticesPage(app, back)
    }
}

/** The server, and its optional address on the home network, which the app switches to by itself. */
@Composable
private fun ConnectionPage(app: AppState, back: () -> Unit) {
    val routes = app.routes
    val scope = rememberCoroutineScope()
    val atHome by routes.atHome.collectAsState()
    var on by remember { mutableStateOf(routes.switching) }
    var home by remember { mutableStateOf(routes.home) }
    var busy by remember { mutableStateOf(false) }
    // null: not checked since the last change.
    var answered by remember { mutableStateOf<Boolean?>(if (atHome) true else null) }
    suspend fun look() {
        busy = true
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { routes.check().await(4, java.util.concurrent.TimeUnit.SECONDS) }
        answered = routes.atHome.value
        busy = false
    }
    val test = { if (!busy && home.isNotBlank()) { home = tidyUrl(home); routes.home = home; scope.launch { look() } } }
    // Typed something and left without testing it: it still counts.
    DisposableEffect(Unit) { onDispose { if (answered == null) routes.check() } }
    Page("Connection", back) {
        Body {
            GroupLabel("CONNECTION")
            CardBlock {
                ListRow("Primary Connection Address", app.session.server, icon = Ion.serverOutline, tint = C.brand, divider = false) {}
                ListRow("Signed in as", app.session.username, icon = Ion.personOutline, tint = C.brand) {}
            }
            Hint("To use another server or account, log out and sign in there.")
            GroupLabel("LOCAL NETWORK")
            CardBlock {
                ListRow("Local Connection Switching", "Use a local address while on your home Wi-Fi. Leave off if your primary address is already local.", icon = Ion.wifi, tint = C.brand, toggle = on, divider = false, initial = true) {
                    on = !on; routes.switching = on; answered = null
                    if (on && home.isNotBlank()) test()
                }
            }
            if (on) {
                Field(home, { home = it; routes.home = it; answered = null }, Modifier.fillMaxWidth(), "http://192.168.1.10:3000", label = "Local Connection Address", keyboard = KeyboardType.Uri, background = C.surface, onSubmit = test)
                val (dot, title, detail) = when {
                    busy -> Triple(C.textMuted, "Checking…", "Looking for your server at the local address")
                    home.isBlank() -> Triple(C.danger, "Not set", "Enter your server’s address on your home network")
                    answered == null -> Triple(C.textMuted, "Not checked yet", "Tap Test Connection to check your server")
                    atHome -> Triple(C.success, "Using the local address", "Your server answered on this network")
                    else -> Triple(C.accent, "Using the primary address", "Your server didn’t answer at the local address. That’s expected when you’re away from home.")
                }
                CardBlock {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 13.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
                        Box(Modifier.size(10.dp).clip(androidx.compose.foundation.shape.CircleShape).background(dot))
                        Column {
                            Text(title, color = C.text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                            Text(detail, color = C.textSecondary, fontSize = 12.sp, lineHeight = 16.sp)
                        }
                    }
                }
                ActionButton("Test Connection", Ion.pulseOutline, enabled = home.isNotBlank(), modifier = Modifier.fillMaxWidth(), onClick = test)
                Hint("It checks again each time you change network, and only uses the local address when your own server answers there.")
            }
        }
    }
}

@Composable
private fun ServicePage(app: AppState, s: ServiceInfo, back: () -> Unit) {
    val sections by app.sections.collectAsState()
    val region by app.prefs.region.collectAsState()
    val scope = rememberCoroutineScope()
    val uri = LocalUriHandler.current
    var config by remember { mutableStateOf<ServiceConfig?>(null) }
    var url by remember { mutableStateOf("") }
    var key by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var menu by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) {
        try { config = app.server.config(s.id).also { url = it.baseUrl ?: "" } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { config = ServiceConfig(); message = false to (e.message ?: "Couldn’t load") }
    }
    fun run(what: String, ok: String, block: suspend () -> Unit) {
        busy = what
        message = null
        scope.launch {
            message = try { block(); true to ok } catch (e: Exception) { false to (e.message ?: "Something went wrong") }
            busy = null
        }
    }
    fun put(n: Sections) = scope.launch { try { app.saveSections(n) } catch (e: Exception) { message = false to (e.message ?: "Couldn’t save") } }
    Page(s.label, back) {
        val c = config
        if (c == null) { Loading(); return@Page }
        Body {
            Hint(s.about)
            CardBlock {
                val on = sections.isOn(s.id)
                ListRow("Use ${s.label}", "In this profile", toggle = on, divider = false, initial = true) { put(sections.copy(enabled = sections.enabled + (s.id to !on))) }
            }
            if (s.urlHint != null) Field(url, { url = it }, label = "URL", placeholder = s.urlHint, keyboard = KeyboardType.Uri, background = C.surface)
            Field(key, { key = it }, label = "API key", placeholder = if (c.hasApiKey) "Currently set — leave blank to keep" else "Paste your API key", secret = true, background = C.surface)
            Hint(s.keyHint)
            if (s.signup != null && !LocalTv.current) ActionButton("Get a free key", Ion.openOutline) { runCatching { uri.openUri(s.signup) } }
            message?.let { (ok, m) -> Hint(m, if (ok) C.success else C.danger) }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                val ready = (s.urlHint == null || url.isNotBlank()) && (key.isNotBlank() || c.hasApiKey)
                ActionButton("Test", Ion.pulseOutline, busy = busy == "test", enabled = ready) { run("test", "Connected") { app.server.test(s.id, url, key) } }
                ActionButton("Save", Ion.checkmark, primary = true, busy = busy == "save", enabled = ready) {
                    run("save", "Saved") { app.server.saveConfig(s.id, url, key); key = ""; config = app.server.config(s.id); if (s.id == "tmdb") { app.tmdb.clear(); app.home.clear() } }
                }
                if (c.isConfigured) ActionButton("Remove", Ion.trashOutline, danger = true) { menu = "remove" }
            }
            if (s.id == "tmdb") {
                GroupLabel("REGION")
                CardBlock { ListRow("Your region", "Streaming services and New to Watch at Home", value = Locale("", region).getDisplayCountry(Locale.ENGLISH), chevron = true, divider = false) { menu = "region" } }
            }
            if (s.id == "infinidysk") {
                GroupLabel("SECTION")
                CardBlock { ListRow("Name in the nav bar", value = sections.name("infinidysk"), chevron = true, divider = false) { menu = "name" } }
            }
        }
    }
    when (menu) {
        "remove" -> Confirm("Remove ${s.label}?", "Its address and key are deleted from your server.", "Remove", { menu = null }) { run("remove", "Removed") { app.server.removeConfig(s.id); url = ""; key = ""; config = ServiceConfig() } }
        "region" -> ListMenu("Your region", region, { app.tmdb.regions() }, { menu = null }) { app.prefs.setRegion(it.code ?: "US") }
        "name" -> RenameSection(sections, "infinidysk", { menu = null }) { put(it) }
    }
}

@Composable
private fun RenameSection(sections: Sections, id: String, onDismiss: () -> Unit, onSave: (Sections) -> Unit) =
    Prompt("Rename ${DEFAULT_NAMES[id]}", listOf(PromptField(placeholder = DEFAULT_NAMES[id] ?: "", initial = sections.names[id] ?: "")), "Save", onDismiss) { v ->
        onSave(sections.copy(names = if (v[0].isBlank()) sections.names - id else sections.names + (id to v[0].trim().take(30))))
        onDismiss()
    }

/** Section order, names and which one opens first. */
@Composable
private fun OrderPage(app: AppState, back: () -> Unit) {
    val sections by app.sections.collectAsState()
    val scope = rememberCoroutineScope()
    val order = sections.order.filter { it != "stats" || sections.stats }
    var picked by remember { mutableStateOf<String?>(null) }
    var renaming by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    fun put(n: Sections) = scope.launch { try { app.saveSections(n); error = null } catch (e: Exception) { error = e.message ?: "Couldn’t save" } }
    Page("Section Order", back) {
        Body {
            Hint("Choose a section to move it, rename it, or open it first. The first ${if (sections.primary(null) == 5) "five" else "four"} show in the phone’s nav bar.")
            CardBlock {
                order.forEachIndexed { i, id ->
                    val look = sectionLook(id)
                    ListRow(sections.name(id), if (sections.startup == id) "Opens when the app starts" else null, icon = look.icon, tint = look.tint, chevron = true, divider = i > 0, initial = i == 0) { picked = id }
                }
            }
            error?.let { Hint(it, C.danger) }
        }
    }
    picked?.let { id ->
        val i = order.indexOf(id)
        fun move(by: Int) { val l = order.toMutableList(); l.removeAt(i); l.add(i + by, id); put(sections.copy(order = l)) }
        Menu(sections.name(id), { picked = null }) {
            if (i > 0) MenuItem("Move up", icon = Ion.chevronUp) { move(-1); picked = null }
            if (i < order.lastIndex) MenuItem("Move down", icon = Ion.chevronDown) { move(1); picked = null }
            MenuItem("Open this on app launch", icon = Ion.playCircleOutline, selected = sections.startup == id) { put(sections.copy(startup = id)); picked = null }
            MenuItem("Rename", icon = Ion.pencil) { picked = null; renaming = id }
        }
    }
    renaming?.let { id -> RenameSection(sections, id, { renaming = null }) { put(it) } }
}

@Composable
private fun PlaybackPage(app: AppState, back: () -> Unit) {
    val look by app.player.value.collectAsState()
    val here by app.player.here.collectAsState()
    val lim = look.limited(here)
    val subs = look.subs
    LaunchedEffect(Unit) { app.player.refresh() }
    var menu by remember { mutableStateOf<String?>(null) }
    val c = app.caps
    val noDts by app.prefs.noDts.collectAsState()
    fun <T> label(l: List<Pair<T, String>>, v: T) = l.find { it.first == v }?.second ?: "$v"
    val english = sameLang(subs, "en")
    Page("Playback & Quality", back) {
        Body {
            val video = listOfNotNull(if (c.maxHeight >= 2160) "4K screen" else "${c.maxHeight}p screen", if (c.dolbyVision) "Dolby Vision" else null, if (c.hdr10Plus) "HDR10+" else null, if (c.hdr10) "HDR10" else null, if (c.hevc) "HEVC" else null, if (c.av1) "AV1" else null)
            Hint("This device: ${video.joinToString(", ")}. Audio: ${if (noDts) "Dolby and TrueHD go" else "Dolby, DTS and TrueHD go"} straight to your receiver when it takes them, and are decoded here when it doesn’t.")
            Hint("Everything here but Avoid DTS belongs to your profile and follows it onto every device, unless you set the quality limits for this device only.")
            GroupLabel("QUALITY")
            CardBlock {
                ListRow("Highest resolution", value = label(HEIGHTS, lim.maxHeight), chevron = true, divider = false, initial = true) { menu = "height" }
                ListRow("Bitrate limit", value = label(BITRATES, lim.maxMbps), chevron = true) { menu = "rate" }
                ListRow("Use these limits on", value = if (here != null) "This device only" else "All your devices", chevron = true) { menu = "where" }
            }
            Hint("Play picks the best release within these limits. Set a bitrate limit if video buffers.")
            if (!BuildConfig.TV) {
                GroupLabel("ON MOBILE DATA")
                CardBlock {
                    ListRow("Resolution on mobile data", value = label(forMobile(HEIGHTS), lim.cellHeight), chevron = true, divider = false) { menu = "cellHeight" }
                    ListRow("Bitrate on mobile data", value = label(forMobile(BITRATES), lim.cellMbps).substringBefore(" ("), chevron = true) { menu = "cellRate" }
                }
                Hint("Used instead of the limits above whenever this phone is on mobile data. Checked each time you press Play.")
            }
            GroupLabel("AUDIO")
            CardBlock { ListRow("Audio language", value = if (look.needAudio == AUDIO_ANY) "Any" else languageName(look.needAudio), chevron = true, divider = false) { menu = "audio" } }
            Hint(if (look.needAudio == AUDIO_ANY) "Play doesn’t check which languages a release has." else "Play skips releases without ${languageName(look.needAudio)} audio. If none has it, the best one plays anyway.")
            GroupLabel("SOUND ON THIS DEVICE")
            CardBlock { ListRow("Avoid DTS", "For a soundbar or TV that can’t play DTS", toggle = noDts, divider = false) { app.prefs.setNoDts(!noDts) } }
            Hint("Play picks releases with other sound. If DTS is all there is, it’s converted on this device so you still hear it. This stays on this device, for every profile.")
            GroupLabel("NEXT EPISODE")
            CardBlock {
                ListRow("Auto-play next episode", "Starts the next one during the end credits", toggle = look.autoPlay, divider = false) { app.player.set(look.copy(autoPlay = !look.autoPlay)) }
                if (look.autoPlay) {
                    ListRow("Countdown", value = label(NEXT_AFTER, look.nextAfter), chevron = true) { menu = "next" }
                    ListRow("Ask if you’re still watching", value = label(STILL_AFTER, look.stillAfter), chevron = true) { menu = "still" }
                }
            }
            Hint(if (look.autoPlay) "Touching the screen or remote starts the count again." else "Up next still shows during the credits, and waits for you.")
            GroupLabel("SUBTITLES")
            CardBlock {
                ListRow("Subtitles", value = when { subs == SUBS_OFF -> "Off"; subs == SUBS_FORCED -> "Foreign parts only"; else -> "On - ${languageName(subs)}" }, chevron = true, divider = false) { menu = "subs" }
                ListRow("Size", value = label(SUB_SIZES, look.subSize), chevron = true) { menu = "size" }
                ListRow("Colour", value = label(SUB_COLORS, look.subColor), chevron = true) { menu = "color" }
                ListRow("Style", value = label(SUB_LOOKS, look.subLook), chevron = true) { menu = "look" }
                ListRow("Position", value = label(SUB_POSITIONS, look.subPos), chevron = true) { menu = "pos" }
            }
            GroupLabel("TV")
            CardBlock { ListRow("Match frame rate", "Switches the TV to the video’s frame rate for smoother motion", toggle = look.matchFps, divider = false) { app.player.set(look.copy(matchFps = !look.matchFps)) } }
            Hint((if (BuildConfig.TV) "" else "For the Android TV app. ") + "Most TVs go black for a few seconds when a video starts and when you leave it.")
        }
    }
    @Composable
    fun <T> pick(title: String, options: List<Pair<T, String>>, current: T, set: (T) -> Unit) = Menu(title, { menu = null }) { options.forEach { (v, l) -> MenuItem(l, selected = v == current) { set(v); menu = null } } }
    val p = app.prefs
    when (menu) {
        "height" -> pick("Highest resolution", HEIGHTS, lim.maxHeight) { v -> app.player.setLimits { it.copy(maxHeight = v) } }
        // Also what the player starts in, when a file has several.
        "audio" -> pick("Audio language", AUDIO_LANGS, look.needAudio) { app.player.set(look.copy(needAudio = it, audioLang = if (it == AUDIO_ANY) look.audioLang else it)) }
        "rate" -> pick("Bitrate limit", BITRATES, lim.maxMbps) { v -> app.player.setLimits { it.copy(maxMbps = v) } }
        "cellHeight" -> pick("Resolution on mobile data", forMobile(HEIGHTS), lim.cellHeight) { v -> app.player.setLimits { it.copy(cellHeight = v) } }
        "cellRate" -> pick("Bitrate on mobile data", forMobile(BITRATES), lim.cellMbps) { v -> app.player.setLimits { it.copy(cellMbps = v) } }
        "where" -> pick("Use these limits on", listOf(false to "All your devices", true to "This device only"), here != null) { if (it) app.player.keepHere(lim) else app.player.setHere(null) }
        "next" -> pick("Countdown", NEXT_AFTER, look.nextAfter) { app.player.set(look.copy(nextAfter = it)) }
        "still" -> pick("Ask if you’re still watching", STILL_AFTER, look.stillAfter) { app.player.set(look.copy(stillAfter = it)) }
        "subs" -> pick("Subtitles", listOf(SUBS_OFF to "Off", SUBS_FORCED to "Foreign parts only", (if (english) subs else "en") to "On - English") + if (!english && subs != SUBS_OFF && subs != SUBS_FORCED) listOf(subs to "On - ${languageName(subs)}") else emptyList(), subs) { app.player.set(look.copy(subs = it)) }
        "size" -> pick("Subtitle size", SUB_SIZES, look.subSize) { app.player.set(look.copy(subSize = it)) }
        "color" -> pick("Subtitle colour", SUB_COLORS, look.subColor) { app.player.set(look.copy(subColor = it)) }
        "look" -> pick("Subtitle style", SUB_LOOKS, look.subLook) { app.player.set(look.copy(subLook = it)) }
        "pos" -> pick("Subtitle position", SUB_POSITIONS, look.subPos) { app.player.set(look.copy(subPos = it)) }
    }
}

@Composable
private fun ImportPage(app: AppState, back: () -> Unit) {
    val values = remember { mutableStateMapOf<String, String>() }
    var busy by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<ImportResult?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    fun v(k: String) = values[k].orEmpty()
    fun pair(k: String) = v("$k-url") to v("$k-key")
    fun filled(k: String) = v("$k-url").isNotBlank() && v("$k-key").isNotBlank()
    Page("Import My List & History", back) {
        Body {
            Hint("Fill in any of these. Radarr and Sonarr titles go in My List; Plex adds what you’ve watched and where you’re up to. The addresses and keys are used once and not saved.")
            listOf(Triple("radarr", "RADARR", "http://192.168.1.10:7878"), Triple("sonarr", "SONARR", "http://192.168.1.10:8989"), Triple("plex", "PLEX", "http://192.168.1.10:32400")).forEach { (id, label, hint) ->
                GroupLabel(label)
                Field(v("$id-url"), { values["$id-url"] = it }, label = "URL", placeholder = hint, keyboard = KeyboardType.Uri, background = C.surface)
                Field(v("$id-key"), { values["$id-key"] = it }, label = if (id == "plex") "Plex token" else "API key", secret = true, background = C.surface)
            }
            error?.let { Hint(it, C.danger) }
            result?.let { r ->
                CardBlock {
                    Column(Modifier.padding(16.dp), Arrangement.spacedBy(6.dp)) {
                        Text("Import finished", color = C.success, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                        Hint("${r.addedToList} added to My List, ${r.progressUpdated} watched or part-watched items updated.")
                        Hint("Found ${r.movies} movies, ${r.shows} shows and ${r.plexTitles} Plex titles: ${r.watched} watched, ${r.inProgress} in progress.")
                        r.warnings.forEach { Hint("! $it", C.accent) }
                    }
                }
            }
            ActionButton("Import", Ion.cloudDownloadOutline, primary = true, busy = busy, enabled = filled("radarr") || filled("sonarr") || filled("plex")) {
                busy = true
                error = null
                result = null
                scope.launch {
                    try {
                        app.watch.flushNow()
                        result = app.server.import(pair("radarr"), pair("sonarr"), pair("plex"))
                        app.watch.refresh()
                    } catch (e: Exception) { error = e.message ?: "Import failed" }
                    busy = false
                }
            }
        }
    }
}

@Composable
private fun PasswordPage(app: AppState, back: () -> Unit) {
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var again by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    val scope = rememberCoroutineScope()
    Page("Change Password", back) {
        Body {
            Field(current, { current = it }, label = "Current password", secret = true, background = C.surface)
            Field(next, { next = it }, label = "New password", secret = true, background = C.surface)
            Field(again, { again = it }, label = "New password again", secret = true, background = C.surface)
            message?.let { (ok, m) -> Hint(m, if (ok) C.success else C.danger) }
            ActionButton("Change Password", primary = true, busy = busy, enabled = current.isNotEmpty() && next.isNotEmpty()) {
                if (next != again) { message = false to "The new passwords don’t match."; return@ActionButton }
                busy = true
                scope.launch {
                    message = try { app.server.changePassword(current, next); current = ""; next = ""; again = ""; true to "Password changed." } catch (e: Exception) { false to (e.message ?: "Couldn’t change it") }
                    busy = false
                }
            }
        }
    }
}

