package com.walkerflix.app.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.Uri
import com.walkerflix.app.BuildConfig
import com.walkerflix.app.DownloadService
import com.walkerflix.app.ui.Probe
import com.walkerflix.app.ui.Segments
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import okhttp3.Call
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.URLEncoder
import kotlin.coroutines.coroutineContext

/** How a download is getting on. */
object Dl { const val WAITING = "waiting"; const val FINDING = "finding"; const val GOING = "going"; const val PAUSED = "paused"; const val READY = "ready"; const val FAILED = "failed" }

/** The bit rate to look for at each quality, Mbps: the same as Keep on server uses. */
val DOWNLOAD_RATE = mapOf(1080 to 10, 720 to 4)

/** A film or episode saved on this phone, or on its way. It belongs to the profile that asked for it. */
@Serializable
data class Download(
    val id: String,
    val account: String,
    val profile: String,
    val services: String,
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
    val still: String? = null,
    val quality: Int = 1080,
    val state: String = Dl.WAITING,
    val note: String? = null,
    /** The file on the server, once one's been found. */
    val path: String? = null,
    val release: Release? = null,
    val size: Long = 0,
    val done: Long = 0,
    /** Releases that turned out broken. */
    val broken: Int = 0,
    val addedAt: Long = 0,
    val segments: Segments? = null,
    val probe: Probe? = null,
) {
    val key get() = progressKey(type, tmdbId, season, episode)
    val percent get() = if (size > 0) (done * 100 / size).toInt().coerceIn(0, 100) else 0
    val active get() = state == Dl.WAITING || state == Dl.FINDING || state == Dl.GOING
    val request get() = PlayRequest(type, tmdbId, title, poster, year, imdbId, tvdbId, season, episode, episodeTitle, runtimeMinutes)
}

/**
 * Downloads: whole files copied to this phone through the server (/api/stream/…/file), so account
 * limits apply and it works away from home too. One at a time, carrying on where it stopped. The
 * list is a small file; the videos are in the app's own folder, which Android deletes with the app.
 */
class Downloads(private val app: AppState) {
    private val ctx: Context = app.context
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val index = File(ctx.filesDir, "downloads.json")
    private val dir: File by lazy { (ctx.getExternalFilesDir("downloads") ?: File(ctx.filesDir, "downloads")).apply { mkdirs() } }
    private val prefs = ctx.getSharedPreferences("downloads", Context.MODE_PRIVATE)
    private val _list = MutableStateFlow(if (BuildConfig.TV) emptyList() else read())
    val list: StateFlow<List<Download>> = _list
    /** Why nothing is moving: "Waiting for Wi-Fi". */
    val hold = MutableStateFlow<String?>(null)
    val wifiOnly = MutableStateFlow(prefs.getBoolean("wifi", true))

    fun video(d: Download) = File(dir, "${d.id}.video")
    private fun part(d: Download) = File(dir, "${d.id}.part")
    fun poster(d: Download) = File(dir, "${d.id}.poster")
    fun still(d: Download) = File(dir, "${d.id}.still")

    private fun read(): List<Download> = runCatching { json.decodeFromString<List<Download>>(index.readText()) }.getOrDefault(emptyList()).mapNotNull { d ->
        when {
            d.state == Dl.READY -> d.takeIf { video(it).exists() }
            else -> d.copy(state = if (d.active) Dl.WAITING else d.state, done = part(d).length())
        }
    }
    @Synchronized private fun save() {
        runCatching { val tmp = File(index.path + ".tmp"); tmp.writeText(json.encodeToString(_list.value)); tmp.replaces(index) }
    }
    private fun change(id: String, keep: Boolean = true, how: (Download) -> Download) {
        _list.update { l -> l.map { if (it.id == id) how(it) else it } }
        if (keep) save()
    }
    private fun get(id: String) = _list.value.find { it.id == id }

    fun isMine(d: Download, profile: String? = app.profile.value?.id) = d.account == app.account && d.profile == profile
    val anyReady get() = _list.value.any { it.state == Dl.READY && it.account == app.account }
    val waiting get() = _list.value.any { it.active && it.account == app.account }
    /** Left by another sign-in, or a profile that's been deleted: only the space they take matters. */
    fun strays(l: List<Download>, profiles: List<Profile>) = l.filter { d -> d.account != app.account || !app.offline.value && profiles.isNotEmpty() && profiles.none { it.id == d.profile } }

    fun idOf(r: PlayRequest) = listOfNotNull(app.account, app.profile.value?.id ?: "default", r.type, r.tmdbId, r.season, r.episode).joinToString("-").replace(Regex("[^A-Za-z0-9-]"), "_")

    /** The copy here, ready to play. Its release says "disk", so another device picks one that suits it instead. */
    fun ready(r: PlayRequest): StreamReady? {
        val d = get(idOf(r))?.takeIf { it.state == Dl.READY } ?: return null
        val f = video(d)
        if (!f.exists()) { remove(listOf(d.id)); return null }
        return StreamReady(Uri.fromFile(f).toString(), d.release?.title ?: d.title, d.size, "", (d.release ?: Release("disk", title = d.title, link = "")).copy(service = "disk", link = "", guid = ""), d)
    }

    /** The next one on this phone, for when there's no asking the server what comes next. */
    fun after(d: Download): Download? = _list.value.filter { it.state == Dl.READY && it.account == d.account && it.profile == d.profile && it.type == "tv" && it.tmdbId == d.tmdbId && (it.season == d.season && it.episode == (d.episode ?: 0) + 1 || it.season == (d.season ?: 0) + 1 && it.episode == 1) }.minByOrNull { (it.season ?: 0) * 10_000 + (it.episode ?: 0) }

    fun add(items: List<Pair<PlayRequest, String?>>, quality: Int) {
        val now = System.currentTimeMillis()
        val new = items.mapIndexed { i, (r, still) ->
            Download(idOf(r), app.account, app.profile.value?.id ?: "default", app.services, r.type, r.tmdbId, r.title, r.poster, r.year, r.imdbId, r.tvdbId, r.season, r.episode, r.episodeTitle, r.runtimeMinutes, still, quality, addedAt = now + i)
        }.filter { n -> get(n.id).let { it == null || it.state == Dl.FAILED } }
        new.forEach { n -> part(n).delete() }
        _list.update { l -> l.filterNot { o -> new.any { it.id == o.id } } + new }
        save()
        resume()
    }

    fun pause(ids: List<String>) {
        ids.forEach { id -> change(id) { if (it.active) it.copy(state = Dl.PAUSED, note = null) else it } }
        stopIfGone(ids)
    }
    fun start(ids: List<String>) {
        ids.forEach { id -> change(id) { if (it.state == Dl.PAUSED || it.state == Dl.FAILED) it.copy(state = Dl.WAITING, note = null, broken = 0) else it } }
        resume()
    }
    fun remove(ids: List<String>) {
        val gone = _list.value.filter { it.id in ids }
        _list.update { l -> l.filterNot { it.id in ids } }
        save()
        stopIfGone(ids)
        scope.launch {
            // A copy still being written lets go of its file first.
            repeat(20) { if (current?.first in ids) delay(100) }
            gone.forEach { d -> if (get(d.id) == null) listOf(video(d), part(d), poster(d), still(d)).forEach { it.delete() } }
        }
    }
    /** It's here but won't play: stream it instead until it's fetched again. */
    fun distrust(d: Download) = change(d.id) { it.copy(state = Dl.FAILED, note = "This copy wouldn’t play", path = null, release = null) }
    fun setWifiOnly(on: Boolean) { wifiOnly.value = on; prefs.edit().putBoolean("wifi", on).apply() }

    val free: Long get() = dir.usableSpace

    // ---- Fetching ----
    private var worker: Job? = null
    @Volatile private var current: Pair<String, Job>? = null
    @Volatile private var call: Call? = null

    private fun stopIfGone(ids: List<String>) { current?.takeIf { it.first in ids }?.let { it.second.cancel(); call?.cancel() } }

    /** Signed out. */
    fun halt() { current?.second?.cancel(); call?.cancel() }

    /** Gets going if there's anything to fetch. */
    @Synchronized fun resume() {
        if (BuildConfig.TV || app.offline.value || !app.session.signedIn || !waiting) return
        if (worker?.isActive == true) return
        worker = scope.launch { work() }
        DownloadService.start(ctx)
    }

    private fun blocked(): String? {
        val net = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return null
        return if (net.activeNetwork == null) "Waiting for a connection" else if (wifiOnly.value && net.isActiveNetworkMetered) "Waiting for Wi-Fi" else null
    }

    private suspend fun work() {
        var slips = 0 // in a row, with nothing gained
        while (true) {
            val d = _list.value.filter { it.active && it.account == app.account }.minByOrNull { it.addedAt } ?: break
            if (!app.session.signedIn) break
            hold.value = blocked()
            if (hold.value != null) { delay(3000); continue }
            val before = part(d).length()
            var problem: Exception? = null
            val job = scope.launch { try { fetch(d.id) } catch (e: CancellationException) { throw e } catch (e: Exception) { problem = e } }
            current = d.id to job
            job.join()
            current = null
            val e = problem
            if (e == null) { slips = 0; continue }
            val now = get(d.id) ?: continue
            if (part(d).length() > before) slips = 0
            slips++
            when {
                e is NoRoom -> change(d.id) { it.copy(state = Dl.FAILED, note = e.message) }
                e is ApiError && e.status == 401 -> { change(d.id) { it.copy(state = Dl.WAITING) }; break }
                // Its link has gone: find the same one again, and carry on.
                e is ApiError && (e.status == 404 || e.status == 410) && slips < 3 -> change(d.id) { it.copy(path = null, state = Dl.WAITING) }
                e is ApiError && (e.status == 0 || e.status in 400..499 && e.status != 429 && e.status != 408) -> change(d.id) { it.copy(state = Dl.FAILED, note = e.message) }
                // The server's fine but this file keeps stopping at the same place: pieces are missing.
                slips >= 4 && now.path != null && blocked() == null && runCatching { app.api.raw("GET", "/api/auth/session", quick = true) }.isSuccess -> {
                    now.release?.let { app.reportFailed(it, "Stopped while downloading") }
                    part(now).delete()
                    slips = 0
                    change(d.id) { if (it.broken >= 5) it.copy(state = Dl.FAILED, note = "Every release tried was missing pieces") else it.copy(path = null, release = null, size = 0, done = 0, broken = it.broken + 1, state = Dl.WAITING) }
                }
                else -> { change(d.id) { if (it.active) it.copy(state = Dl.WAITING) else it }; delay((slips * 5000L).coerceAtMost(60_000)) }
            }
        }
        hold.value = null
    }

    private class NoRoom : Exception("Not enough space on this phone")

    private suspend fun fetch(id: String) {
        var d = get(id) ?: return
        if (d.path == null) {
            change(id) { if (it.active) it.copy(state = Dl.FINDING, note = null) else it }
            val s = app.find(d) {}
            // A different file to the one half here: start it over.
            if (s.size != d.size || s.release?.title != d.release?.title) part(d).delete()
            change(id) { it.copy(path = s.path, size = s.size, release = s.release, done = part(it).length()) }
            d = get(id) ?: return
            extras(d)
        }
        if (d.size - part(d).length() > free - KEEP_FREE) throw NoRoom()
        change(id) { if (it.active) it.copy(state = Dl.GOING, note = null) else it }
        copy(d)
        val f = part(d)
        if (get(id) == null) { f.delete(); return }
        if (!f.renameTo(video(d))) throw IOException("Couldn’t save the file")
        change(id) { it.copy(state = Dl.READY, done = it.size, note = null) }
    }

    /** What the player shows around a video, and the pictures, so they're here with no connection too. */
    private suspend fun extras(d: Download) {
        fun picture(url: String?, to: File) { if (url != null && !to.exists()) runCatching { Http.client.newCall(Request.Builder().url(url).build()).execute().use { r -> if (r.isSuccessful) r.body!!.byteStream().use { i -> to.outputStream().use { i.copyTo(it) } } } } }
        picture(d.poster?.let { Img.any(it) }, poster(d))
        picture(d.still, still(d))
        val q = listOfNotNull("tmdb=${d.tmdbId}", d.imdbId?.let { "imdb=$it" }, d.tvdbId?.let { "tvdb=$it" }, if (d.season != null) "season=${d.season}&episode=${d.episode}" else null).joinToString("&")
        val segments = runCatching { app.api.get<Segments>("/api/segments?$q") }.getOrNull()
        val probe = runCatching { app.api.get<Probe>("/api/stream/${d.services}/probe?path=${URLEncoder.encode(d.path, "UTF-8")}") }.getOrNull()
        coroutineContext.ensureActive()
        change(d.id) { it.copy(segments = segments ?: it.segments, probe = probe ?: it.probe) }
    }

    private suspend fun copy(d: Download) = withContext(Dispatchers.IO) {
        val f = part(d)
        if (d.size > 0 && f.length() > d.size) f.delete()
        val have = f.length()
        if (d.size > 0 && have == d.size) return@withContext
        val url = "${app.session.server}/api/stream/${d.services}/file?save=1&path=${URLEncoder.encode(d.path, "UTF-8")}"
        val c = Http.client.newBuilder().cache(null).build().newCall(Request.Builder().url(url).header("Authorization", app.api.authHeader).apply { if (have > 0) header("Range", "bytes=$have-") }.build())
        call = c
        try {
            coroutineContext.ensureActive()
            c.execute().use { r ->
                if (!r.isSuccessful) throw ApiError("The server couldn’t send the file (${r.code})", r.code)
                val on = r.code == 206
                val start = if (on) have else 0
                val total = r.header("Content-Range")?.substringAfter('/')?.toLongOrNull() ?: ((r.body?.contentLength() ?: -1).takeIf { it >= 0 }?.let { it + start }) ?: d.size
                if (total != d.size) change(d.id) { it.copy(size = total) }
                var done = start
                var told = 0L
                val from = r.body!!.byteStream()
                FileOutputStream(f, on).use { to ->
                    val buf = ByteArray(256 * 1024)
                    while (true) {
                        val n = from.read(buf)
                        if (n < 0) break
                        coroutineContext.ensureActive()
                        try { to.write(buf, 0, n) } catch (e: IOException) { throw if (free < KEEP_FREE) NoRoom() else e }
                        done += n
                        val now = System.currentTimeMillis()
                        if (now - told > 700) { told = now; val at = done; change(d.id, keep = false) { it.copy(done = at) } }
                    }
                }
                if (done < total) throw IOException("The download stopped early")
            }
        } catch (e: IOException) {
            coroutineContext.ensureActive() // paused or deleted, not broken
            throw e
        } finally {
            call = null
        }
    }

    private companion object { const val KEEP_FREE = 300L * 1024 * 1024 }
}
