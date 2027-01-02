package com.walkerflix.app.data

import android.content.Context
import com.walkerflix.app.BuildConfig
import com.walkerflix.app.SyncJob
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put

/** What to play: a movie, or an episode of a show. */
data class PlayRequest(
    val type: String,
    val tmdbId: Int,
    val title: String,
    val poster: String? = null,
    val year: Int? = null,
    val imdbId: String? = null,
    val tvdbId: Int? = null,
    val season: Int? = null,
    val episode: Int? = null,
    val episodeTitle: String? = null,
    val runtimeMinutes: Int? = null,
    val startAt: Double = 0.0,
    /** The one played last time, or picked in Choose release. */
    val release: Release? = null,
    /** Picked by hand: play exactly that one, or say why not. */
    val chosen: Boolean = false,
) {
    val progressBase get() = Progress(tmdbId, type, title, poster, season, episode, episodeTitle, imdbId = imdbId, tvdbId = tvdbId, year = year, runtimeMinutes = runtimeMinutes, release = release)
}

/** Everything the screens share: the server session, profiles, TMDB, watch state and Play. */
class AppState(ctx: Context) {
    val context: Context = ctx.applicationContext
    val session = Session(ctx)
    /** The home address or the one from anywhere, whichever works from here. */
    val routes = Routes(ctx, session).also { Http.routes = it; it.watch() }
    /** Goes up when the server no longer accepts this device's session, so the app shows sign-in. */
    val signedOut = MutableStateFlow(0)
    /** A page asked for from outside the app (Android TV search, voice), opened once someone's watching. */
    val external = MutableStateFlow<com.walkerflix.app.ui.Screen?>(null)
    /** Goes up when the admin has locked this device to a profile while it was open as another. */
    val lockedOut = MutableStateFlow(0)
    val prefs = DevicePrefs(ctx)
    val api = Api(session, onLocked = { path -> _profile.value?.id?.let { if (it != lockedTo || "/$it" in path) lockedOut.value++ } }, onRules = prefs::setAdmin) { signedOut.value++ }
    /** The active profile's quality, subtitle, language and auto-play settings. */
    val player = ProfilePrefs(ctx, api, session, prefs) { routes.mobileData }
    val disk = DiskCache(ctx)
    val kids = KidsFilter(disk) { prefs.region.value }
    private val device = DeviceCaps.read(ctx)
    /** What Play may pick for this device. */
    val caps get() = if (prefs.noDts) device.copy(audio = device.audio.copy(dts = false)) else device
    private val _profiles = MutableStateFlow<List<Profile>>(emptyList())
    val profiles: StateFlow<List<Profile>> = _profiles
    private val _profile = MutableStateFlow<Profile?>(null)
    val profile: StateFlow<Profile?> = _profile
    private val _sections = MutableStateFlow(Sections())
    val sections: StateFlow<Sections> = _sections
    val tmdb = Tmdb(api, { services }, kids, disk)
    /** Whose server and sign-in things kept on this device belong to. */
    val account get() = sessionHash("${session.server}|${session.username}").take(12)
    val watch = WatchStore(api, disk, { account }) { SyncJob.plan(context) }
    /** Films and episodes saved on this device. */
    val downloads = Downloads(this)
    /** Started with no way to reach the server: only what's on this device works. */
    val offline = MutableStateFlow(false)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var telling: kotlinx.coroutines.Job? = null
    /** Tells the server what's set on this device, so the admin can see it (Settings > Admin). Only for show, so it's fine if it fails: it's sent at every start. */
    private fun tellOwn() {
        telling?.cancel()
        telling = scope.launch(Dispatchers.Default) {
            kotlinx.coroutines.delay(700)
            if (!session.signedIn || offline.value) return@launch
            runCatching {
                api.raw("PUT", "/api/device/own", buildJsonObject {
                    put("device", prefs.unit)
                    put("noDts", prefs.ownNoDts.value)
                    put("limits", JsonObject(_profiles.value.mapNotNull { p -> player.hereFor(p.id)?.let { p.id to json.encodeToJsonElement(it) } }.toMap()))
                })
            }
        }
    }
    init { prefs.onOwn = ::tellOwn }
    init { routes.onNetwork = { scope.launch { if (session.signedIn && (offline.value || watch.hasUnsent || downloads.waiting)) runCatching { reconnect() } } } }
    val library = Library(tmdb, disk) { prefs.region.value }
    val home = Home(tmdb, kids, prefs)
    val wheels = Wheels(api) { _profile.value }
    val franchises = Franchises(api, kids, prefs.region) { _profile.value }
    val server = Services(api, { services }, { _profile.value?.id ?: "default" })

    /** Newer versions of this app. */
    val updates = Updates(context)
    /** Settings > Notifications, on a phone. */
    val notices = Notices(context, this)

    /** Playing on a Chromecast. After everything it uses. */
    val casting = Casting(this, if (BuildConfig.TV) null else Casting.link(context))

    suspend fun login(server: String, username: String, password: String) {
        val url = tidyUrl(server)
        val body = buildJsonObject { put("username", username.trim()); put("password", password); put("device", prefs.unit) }
        val r = json.decodeFromJsonElement<LoginResult>(api.raw("POST", "/api/auth/login", body, server = url, auth = false))
        signedIn(url, r)
    }

    /** Asks for a code to sign in with on a phone. */
    suspend fun startLink(server: String): LinkStart {
        val url = tidyUrl(server)
        val body = buildJsonObject { put("name", deviceModel) }
        val l = json.decodeFromJsonElement<LinkStart>(api.raw("POST", "/api/auth/device/start", body, server = url, auth = false))
        return l.copy(page = "$url/link?code=${l.code}")
    }

    /** True once it's been approved, and this device is signed in. */
    suspend fun collectLink(server: String, secret: String): Boolean {
        val url = tidyUrl(server)
        val r = json.decodeFromJsonElement<LinkResult>(api.raw("POST", "/api/auth/device/collect", buildJsonObject { put("secret", secret); put("device", prefs.unit) }, server = url, auth = false))
        if (r.state != "ready") return false
        signedIn(url, LoginResult(r.username, r.sessionId))
        return true
    }

    private fun signedIn(url: String, r: LoginResult) {
        val token = r.sessionId ?: throw ApiError("This server didn't return a session")
        // Another server: its addresses aren't this one's.
        if (url != session.server) routes.forget()
        session.server = url
        session.token = token
        session.username = r.username
        routes.check()
    }

    /** Signs out here and ends the session on the server. */
    suspend fun logout() {
        watch.flush()
        runCatching { api.raw("POST", "/api/auth/logout") }
        forget()
    }

    fun forget() {
        if (casting.state.value.request != null) casting.stop()
        watch.close()
        session.token = null
        session.activeProfile = null
        _profile.value = null
        _profiles.value = emptyList()
        _sections.value = Sections()
        offline.value = false
        downloads.halt()
        home.clear()
        com.walkerflix.app.search.SearchIndex.clear(context)
        tmdb.clear()
    }

    /** The one profile this device gets, as last heard. */
    @Volatile private var lockedTo: String? = null
    /** Starts again as the profile it was locked to. */
    suspend fun relock() {
        lockedTo = runCatching { server.me().lock?.id }.getOrNull() ?: return
        _profile.value = null
        session.activeProfile = lockedTo
        home.clear()
        tmdb.clear()
    }

    /** From Settings on this device: it starts again as that profile (Root). */
    suspend fun lockTo(profile: String) { watch.flush(); server.lockDevice(profile); lockedOut.value++ }
    suspend fun unlock(password: String) {
        server.unlockDevice(password)
        lockedTo = null
        session.activeProfile = null
        _profile.value = null
    }

    suspend fun loadProfiles(): List<Profile> {
        // With downloads to watch, not reaching the server isn't the end of it.
        val saved = if (downloads.anyReady) disk.read<List<Profile>>("profiles-$account") else null
        val list = try {
            json.decodeFromJsonElement<List<Profile>>(api.raw("GET", "/api/profiles", quick = saved != null)).ifEmpty { listOf(Profile("default", "Home")) }
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
            if (saved.isNullOrEmpty() || (e as? ApiError)?.status in 401..403) throw e
            offline.value = true
            _profiles.value = saved
            return saved
        }
        offline.value = false
        _profiles.value = list
        if (!BuildConfig.TV) disk.write("profiles-$account") { list }
        return list
    }

    suspend fun saveProfiles(list: List<Profile>) {
        api.raw("PUT", "/api/profiles", json.encodeToJsonElement(list))
        _profiles.value = list
        _profile.value?.let { cur -> _profile.value = (list.find { it.id == cur.id } ?: cur).also { limit(it) } }
    }

    private fun limit(p: Profile) = kids.setLevel(p.kids, if (p.onlyList) ({ watch.state.value.list.map { "${it.type}:${it.tmdbId}" }.toSet() }) else null, { watch.state.value.allowed }) { watch.state.value.hidden }

    suspend fun switchTo(p: Profile) {
        _profile.value = p
        session.activeProfile = p.id
        limit(p)
        coroutineScope {
            launch { player.load(p.id) }
            watch.load(p.id)
            val file = "sections-$account-${p.id}"
            _sections.value = try { server.loadSections().also { s -> if (!BuildConfig.TV) disk.write(file) { s } } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
                disk.read<Sections>(file) ?: if (offline.value) Sections() else throw e
            }
        }
        downloads.resume()
        tellOwn()
    }

    /** Back in touch with the server? Then everything watched meanwhile is sent, and the app is itself again. */
    suspend fun reconnect(): Boolean {
        if (offline.value) {
            val now = loadProfiles()
            if (offline.value) return false
            _profile.value?.let { cur -> now.find { it.id == cur.id }?.let { switchTo(it) } }
        }
        watch.flushAll()
        downloads.resume()
        return true
    }

    suspend fun saveSections(new: Sections) {
        val old = _sections.value
        _sections.value = new
        try { server.saveSections(old, new) } catch (e: Exception) { _sections.value = old; throw e }
    }

    // ---- Play ----
    private fun target(r: PlayRequest): JsonObject = buildJsonObject {
        put("type", r.type)
        put("title", r.title)
        r.imdbId?.let { put("imdbId", it) }
        r.year?.let { put("year", it) }
        r.tvdbId?.let { put("tvdbId", it) }
        r.season?.let { put("season", it) }
        r.episode?.let { put("episode", it) }
    }

    private fun playBody(r: PlayRequest, retry: Boolean = false) = buildJsonObject {
        put("target", target(r))
        val limit = player.limits
        put("caps", json.encodeToJsonElement(limit.maxHeight.takeIf { it > 0 }?.let { caps.copy(maxHeight = minOf(caps.maxHeight, it)) } ?: caps))
        limit.maxMbps.takeIf { it > 0 }?.let { put("maxMbps", it) }
        r.runtimeMinutes?.let { put("runtimeMinutes", it) }
        r.release?.takeIf { r.chosen || it.small != true || player.onMobile }?.let { put("release", json.encodeToJsonElement(it)) }
        put("fallback", !r.chosen)
        // The one from last time may have been picked on Wi-Fi.
        put("fit", player.onMobile)
        put("needAudio", limit.needAudio)
        put("retry", retry)
        put("converts", true)
    }

    /** The release to save with the progress. On mobile data a better one from before is kept for next time. */
    fun toKeep(r: PlayRequest, played: Release?): Release? {
        if (played == null || r.chosen || !player.onMobile) return played ?: r.release
        return r.release?.takeIf { it.small != true } ?: played.copy(small = true)
    }

    /** Where the server serves this file converted to fit the account (server/src/convert.ts). */
    fun convertedAt(path: String) = "/api/stream/$services/hls/${java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(path.toByteArray())}"
    /** Finished with it: the server needn't go on converting. */
    fun doneConverting(at: String) { scope.launch { runCatching { api.raw("DELETE", at) } } }

    val services get() = _profile.value?.servicesId ?: "default"

    suspend fun releases(r: PlayRequest): ReleasesResult = player.refresh().let { api.post("/api/play/$services/releases", playBody(r)) }

    /** This one stopped working part-way: Play passes over it from now on, and Choose release says so. */
    suspend fun reportFailed(r: Release, reason: String) {
        runCatching { api.raw("POST", "/api/play/$services/failed", buildJsonObject { put("release", json.encodeToJsonElement(r)); put("reason", reason) }) }
    }

    /** Starts Play on the server and follows it, reporting each step, until there's a stream or an error. */
    suspend fun play(r: PlayRequest, retry: Boolean = false, onStep: (PlayJob) -> Unit): StreamReady {
        // On this device already, unless another release was picked by hand.
        if (!r.chosen) downloads.ready(r)?.let { return it }
        player.refresh()
        return follow(services, playBody(r, retry), onStep)
    }

    /** One to cast: found on the server, even with a copy on this device. */
    suspend fun find(r: PlayRequest): StreamReady { player.refresh(); return follow(services, playBody(r)) {} }

    /** What a download asks for: the quality picked for it rather than the one for watching. */
    suspend fun find(d: Download, onStep: (PlayJob) -> Unit): StreamReady = follow(d.services, buildJsonObject {
        put("target", target(d.request))
        put("caps", json.encodeToJsonElement(caps.copy(maxHeight = minOf(caps.maxHeight, d.quality))))
        put("maxMbps", DOWNLOAD_RATE[d.quality] ?: 10)
        d.runtimeMinutes?.let { put("runtimeMinutes", it) }
        d.release?.let { put("release", json.encodeToJsonElement(it)) }
        put("fallback", true)
        put("needAudio", player.value.value.needAudio)
        put("retry", false)
    }, onStep)

    private suspend fun follow(services: String, body: JsonObject, onStep: (PlayJob) -> Unit): StreamReady {
        val id = api.post<JobId>("/api/play/$services/start", body).id
        var lost = 0
        try {
            while (true) {
                // Going through many releases takes a while: a blip on the way to the server isn't the end of it.
                val j = try { api.get<PlayJob>("/api/play/$services/start/$id").also { lost = 0 } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
                    if ((e as? ApiError)?.status in 400..499 || ++lost > 5) throw e
                    delay(700)
                    continue
                }
                onStep(j)
                j.error?.let { throw ApiError(it) }
                j.stream?.let { return it }
                delay(700)
            }
        } catch (e: kotlinx.coroutines.CancellationException) {
            kotlinx.coroutines.withContext(kotlinx.coroutines.NonCancellable) { runCatching { api.raw("DELETE", "/api/play/$services/start/$id") } }
            throw e
        }
    }
}
