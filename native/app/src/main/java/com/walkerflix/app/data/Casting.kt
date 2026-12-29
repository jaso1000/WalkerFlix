package com.walkerflix.app.data

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.coroutines.resume

/** A Chromecast that can be cast to. */
data class CastTo(val id: String, val name: String)
data class CastTrack(val id: Long, val sound: Boolean, val language: String?, val name: String?, val on: Boolean) {
    fun label(n: Int): String {
        val lang = languageName(language)
        val called = name?.takeIf { it.isNotBlank() && it != language } ?: ""
        return if (called.isNotEmpty() && lang.isNotEmpty() && !called.contains(lang, true)) "$lang - $called" else called.ifEmpty { lang }.ifEmpty { "Track $n" }
    }
}
/** `state`: playing | paused | loading | idle. `ended`, once idle: finished | error | stopped. */
data class CastStatus(val address: String, val state: String, val ended: String?, val position: Double, val duration: Double, val tracks: List<CastTrack>)
class CastFilm(val address: String, val film: Progress, val poster: String?, val at: Double, val look: PlayerPrefs)

/** What talks to the Chromecast: Google's library on phones (src/phone), a pretend one in the tests. Main thread only. */
interface CastLink {
    val found: StateFlow<List<CastTo>>
    /** The name of the one it's connected to. */
    val connected: StateFlow<String?>
    /** The one it's connected to can't play 1080p. */
    val small: Boolean get() = false
    var onChange: () -> Unit
    /** Gets it ready; also finds a connection left from before. */
    fun wake()
    /** Looks for Chromecasts while [on]. */
    fun look(on: Boolean)
    fun connect(to: CastTo): Boolean
    fun load(film: CastFilm, onResult: (Boolean) -> Unit)
    fun status(): CastStatus?
    fun play()
    fun pause()
    fun seek(to: Double)
    fun tracks(ids: List<Long>)
    fun disconnect()
}

@Serializable
private data class CastAddress(val token: String, val url: String)
/** What's on the Chromecast, kept so the app is still its remote after being closed. */
@Serializable
private data class Kept(val token: String, val services: String, val profile: String?, val film: Progress)

/** `state`: finding | loading | playing | paused. */
data class CastState(
    val request: PlayRequest? = null, val device: String = "", val state: String = "loading", val position: Double = 0.0, val duration: Double = 0.0,
    val tracks: List<CastTrack> = emptyList(), val next: PlayRequest? = null, val error: String? = null,
) {
    val sound get() = tracks.filter { it.sound }
    val words get() = tracks.filter { !it.sound }
    val busy get() = state == "finding" || state == "loading"
    val episode get() = request?.takeIf { it.type == "tv" && it.season != null }?.let { "S${it.season} E${it.episode}" }
    val doing: String get() {
        val on = device.ifEmpty { "Chromecast" }
        return when (state) { "finding" -> "Finding a release for $on"; "loading" -> "Starting on $on"; else -> "On $on" }
    }
}

/** The tracks picked in the player: the server's numbers, and their languages. No [sub] with [subLang] null = subtitles off. */
class CastPick(val audio: Int?, val audioLang: String?, val sub: Int?, val subLang: String?)

/**
 * Casting to a Chromecast. It fetches the film from our server by itself, converted to something every
 * model plays (server/src/castStore.ts, convert.ts); this app stays the remote, saves how far you've got
 * and starts the next episode. The web app's is src/lib/cast.ts: change both together.
 */
class Casting(private val app: AppState, private val link: CastLink?) {
    private val prefs = app.context.getSharedPreferences("cast", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val _state = MutableStateFlow(CastState())
    val state: StateFlow<CastState> = _state
    val possible get() = link != null
    val found: StateFlow<List<CastTo>> = link?.found ?: MutableStateFlow(emptyList())
    val connected: StateFlow<String?> = link?.connected ?: MutableStateFlow(null)

    private var kept: Kept? = null
    private var clock = PlayClock()
    private var autoPlays = 0
    private var turn = 0
    private var wanted: Pair<String?, String?>? = null
    private var following: Job? = null
    /** Starts it again in 720p, until it has got going. */
    private var smaller: (() -> Unit)? = null
    /** Those that would only play 720p, since the app was opened. */
    private val smallOnes = mutableSetOf<String>()
    private var savedAt = 0L
    private var tellAt = 0L

    init {
        if (link != null) {
            link.onChange = { look() }
            scope.launch {
                var was: String? = null
                link.connected.collect { name ->
                    if (name != null) { _state.value = _state.value.copy(device = name); if (was == null) rejoin() }
                    else if (was != null) { turn++; save(); forget() }
                    was = name
                }
            }
            // Still casting when the app was last closed.
            if (prefs.contains("now")) link.wake()
        }
    }

    /** Looks for Chromecasts while a player is open. */
    fun looking(on: Boolean) { link?.run { if (on) wake(); look(on) } }

    /** Connects to this one; false if it couldn't be. */
    suspend fun connect(to: CastTo): Boolean {
        val l = link ?: return false
        if (!l.connect(to)) return false
        return withTimeoutOrNull(20_000) { while (l.connected.value == null) delay(150); true } ?: false
    }

    /** Finds a release for this one like Play does, then puts it on the connected Chromecast. */
    fun play(r: PlayRequest) { autoPlays = 0; begin(r) }
    private fun begin(r: PlayRequest) {
        val mine = ++turn
        save()
        forget()
        _state.value = _state.value.copy(request = r, state = "finding", error = null)
        com.walkerflix.app.CastService.start(app.context)
        scope.launch {
            try {
                // Asked for by name: a copy on this phone is no use to a Chromecast.
                val stream = app.find(r)
                if (mine == turn) start(r, stream, if (r.startAt > 30) r.startAt - 5 else r.startAt, null)
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
                if (mine == turn) _state.value = _state.value.copy(request = null, error = e.message ?: "Couldn’t start it.")
            }
        }
    }

    /** Puts this stream on the connected Chromecast, from [at]. */
    fun start(r: PlayRequest, stream: StreamReady, at: Double, pick: CastPick?, small: Boolean = false) {
        val l = link ?: return
        val fits = small || l.small || l.connected.value in smallOnes
        val mine = ++turn
        if (kept != null) { save(); forget() }
        val services = app.services
        val look = app.player.value.value
        _state.value = _state.value.copy(request = r, state = "loading", position = at, duration = (r.runtimeMinutes ?: 0) * 60.0, tracks = emptyList(), next = null, error = null)
        com.walkerflix.app.CastService.start(app.context)
        scope.launch {
            try {
                val a: CastAddress = app.api.post("/api/stream/$services/cast", buildJsonObject { put("path", stream.path); pick?.audio?.let { put("audio", it) }; pick?.sub?.let { put("sub", it) }; if (fits) put("small", true) })
                if (mine != turn) return@launch
                val film = r.progressBase.copy(release = app.toKeep(r, stream.release))
                keep(Kept(a.token, services, app.profile.value?.id, film))
                clock = PlayClock()
                wanted = (pick?.audioLang ?: look.audioLang) to (if (pick != null) pick.subLang else look.subs.takeIf { it != "off" && it != "forced" })
                // The way this phone reaches the server first: at home that's quicker, and works on routers that can't loop back.
                val ways = withContext(Dispatchers.IO) { app.routes.ways() }
                var ok = false
                for (way in ways) {
                    ok = withTimeoutOrNull(40_000) { suspendCancellableCoroutine { c -> l.load(CastFilm(way + a.url, film, r.poster?.let(::picture), at, look)) { if (c.isActive) c.resume(it) } } } ?: false
                    if (ok || mine != turn || l.connected.value == null) break
                }
                if (mine != turn) return@launch
                // Google Nest screens and some others stop at 720p, and all they say is that it failed.
                if (!ok && !fits && l.connected.value != null) return@launch start(r, stream, at, pick, true)
                if (ok && small) l.connected.value?.let { smallOnes += it }
                if (!ok) throw ApiError("${_state.value.device.ifEmpty { "The Chromecast" }} couldn’t play it. It has to be able to reach your server by itself, at ${ways.joinToString(" or ")}.")
                smaller = if (fits) null else { { start(r, stream, at, pick, true) } }
                follow()
                findNext()
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
                if (mine == turn) { forget(); _state.value = _state.value.copy(error = e.message ?: "Couldn’t cast it.") }
            }
        }
    }
    private fun picture(p: String) = Img.any(p)?.takeIf { it.startsWith("https://") }

    private fun keep(k: Kept?) { kept = k; prefs.edit().apply { if (k == null) remove("now") else putString("now", json.encodeToString(k)) }.apply() }

    /** Connected again after the app was closed: carry on if it's still ours that's playing. */
    private fun rejoin() {
        if (kept != null || _state.value.request != null) return
        val k = prefs.getString("now", null)?.let { runCatching { json.decodeFromString<Kept>(it) }.getOrNull() } ?: return
        scope.launch {
            // What's on takes a moment to arrive.
            repeat(20) { if (link?.status()?.address.isNullOrEmpty()) delay(250) }
            if (kept != null || _state.value.request != null) return@launch
            if (link?.status()?.address?.contains(k.token) != true) { keep(null); return@launch }
            kept = k
            clock = PlayClock()
            _state.value = _state.value.copy(request = k.film.run { PlayRequest(type, tmdbId, title, poster, year, imdbId, tvdbId, season, episode, episodeTitle, runtimeMinutes, release = release) }, state = "loading", error = null)
            com.walkerflix.app.CastService.start(app.context)
            follow()
            findNext()
        }
    }

    private fun follow() {
        following?.cancel()
        savedAt = System.currentTimeMillis()
        tellAt = savedAt + 3000
        following = scope.launch {
            while (true) {
                delay(1000)
                look()
                val now = System.currentTimeMillis()
                if (_state.value.state == "playing" && now - savedAt > 10_000) save()
                if (now > tellAt) { tellAt = now + 15_000; launch { tellAt = System.currentTimeMillis() + report() } }
            }
        }
        look()
    }
    private fun look() {
        val k = kept ?: return
        val s = link?.status() ?: return
        if (following == null || _state.value.state == "finding") return
        if (!s.address.contains(k.token)) { if (s.address.isNotEmpty() && s.state != "idle") forget(); return } // something else has been put on it
        clock.playing(s.state == "playing")
        if (s.state == "idle") when (s.ended) {
            "finished" -> finished()
            "error" -> smaller?.let { it() } ?: run { save(); forget(); _state.value = _state.value.copy(error = "${_state.value.device.ifEmpty { "The Chromecast" }} stopped playing it.") }
            "stopped" -> { save(); forget() }
        } else {
            _state.value = _state.value.run { copy(state = s.state, position = if (s.position > 0) s.position else position, duration = if (s.duration > 0) s.duration else duration, tracks = s.tracks) }
            choose(s.tracks)
            if (clock.seconds > 10) smaller = null
        }
    }
    /** Once it has said which tracks it has: the languages asked for. */
    private fun choose(tracks: List<CastTrack>) {
        val (audio, sub) = wanted ?: return
        if (tracks.isEmpty()) return
        wanted = null
        // What it started with if that's right already: there can be two in one language.
        fun right(l: List<CastTrack>, lang: String?) = l.find { it.on && sameLang(it.language, lang) } ?: l.find { sameLang(it.language, lang) }
        val a = right(tracks.filter { it.sound }, audio) ?: tracks.find { it.sound && it.on }
        val s = sub?.let { right(tracks.filter { t -> !t.sound && (t.on || t.name?.contains("forced", true) != true) }, it) }
        val ids = listOfNotNull(a?.id, s?.id)
        if (ids.isNotEmpty() && ids.any { id -> tracks.none { it.id == id && it.on } }) link?.tracks(ids)
    }

    fun toggle() { autoPlays = 0; if (_state.value.state == "playing") link?.pause() else link?.play() }
    fun seek(to: Double) {
        autoPlays = 0
        val d = _state.value.duration
        val at = to.coerceIn(0.0, if (d > 0) d - 1 else maxOf(0.0, to))
        link?.seek(at)
        _state.value = _state.value.copy(position = at)
    }
    /** Another sound track, or subtitles (null = off), remembered like a choice in the player. */
    fun pick(t: CastTrack?) {
        val s = _state.value
        val sound = if (t?.sound == true) t else s.sound.find { it.on }
        val words = if (t?.sound == true) s.words.find { it.on } else t
        link?.tracks(listOfNotNull(sound?.id, words?.id))
        app.player.run { set(if (t?.sound == true) value.value.copy(audioLang = t.language ?: value.value.audioLang) else value.value.copy(subs = if (t == null) "off" else t.language ?: "en")) }
    }

    /** Another profile was picked meanwhile: it isn't theirs to save. */
    private val theirs get() = kept?.let { it.profile == app.profile.value?.id } == true
    private fun save() {
        savedAt = System.currentTimeMillis()
        val s = _state.value
        if (theirs && s.position > 0) app.watch.record(kept!!.film, s.position, s.duration, clock)
    }
    private suspend fun report(): Long {
        val k = kept
        if (k == null || !theirs) return 15_000
        val s = _state.value
        return runCatching { app.server.nowPlaying(k.film, if (s.state == "finding") "loading" else s.state, s.position, s.duration, listOfNotNull("Playing on" to "${s.device} (Chromecast)", k.film.release?.let { "Release" to it.title }), cast = true) }.getOrDefault(30_000)
    }

    /** Done with this one: the server needn't go on making it. */
    private fun forget() {
        following?.cancel()
        following = null
        clock.playing(false)
        kept?.let { k ->
            if (theirs) app.server.stoppedPlaying(k.film)
            scope.launch { runCatching { app.api.raw("DELETE", "/api/stream/${k.services}/cast/${k.token}") } }
            app.watch.flushNow()
        }
        keep(null)
        wanted = null
        smaller = null
        _state.value = CastState(device = _state.value.device)
    }
    fun stop() { turn++; save(); forget(); link?.disconnect() }
    fun dismissError() { _state.value = _state.value.copy(error = null) }

    private suspend fun findNext() {
        val k = kept ?: return
        val r = _state.value.request ?: return
        if (r.type != "tv" || r.season == null) return
        val next = runCatching { app.episodeAfter(r, app.tmdb.detail(r.type, r.tmdbId))?.first }.getOrNull()
        if (kept === k) _state.value = _state.value.copy(next = next)
    }
    private fun finished() {
        _state.value = _state.value.run { copy(position = duration) }
        save()
        val n = _state.value.next
        val p = app.player.value.value
        if (n != null && p.autoPlay && !(p.stillAfter > 0 && autoPlays >= p.stillAfter)) { autoPlays++; begin(n) } else { turn++; forget() }
    }
    /** Starting the next one means this one's done. */
    fun playNext() {
        val n = _state.value.next ?: return
        if (theirs) app.watch.markWatched(kept!!.film.copy(duration = _state.value.duration), true, clock)
        autoPlays = 0
        _state.value = _state.value.copy(position = 0.0) // nothing more to save for it
        begin(n)
    }

    companion object {
        /** The tests put a pretend one here. */
        var link: (Context) -> CastLink? = ::googleCast
    }
}

/** The episode after this one, and its picture; null if it isn't out yet, or this was the last. */
suspend fun AppState.episodeAfter(r: PlayRequest, d: Detail): Pair<PlayRequest, String?>? {
    val s = r.season ?: return null
    val e = r.episode ?: return null
    val count = d.seasons.find { it.number == s }?.episodeCount ?: 0
    val (ns, ne) = if (e < count) s to e + 1 else d.seasons.filter { it.number > s && it.episodeCount > 0 }.minByOrNull { it.number }?.let { it.number to 1 } ?: return null
    val last = d.lastEpisode ?: return null
    if (ns * 10_000 + ne > last.season * 10_000 + last.episode) return null // not out yet
    val ep = runCatching { tmdb.season(r.tmdbId, ns).episodes.find { it.episode == ne } }.getOrNull()
    // A new episode often has no picture yet: the show's own does.
    return r.copy(season = ns, episode = ne, episodeTitle = ep?.name, runtimeMinutes = ep?.runtime ?: r.runtimeMinutes, startAt = 0.0, release = null, chosen = false) to (ep?.stillPath ?: d.backdropPath)
}
