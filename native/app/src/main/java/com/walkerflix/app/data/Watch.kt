package com.walkerflix.app.data

import com.walkerflix.app.BuildConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put

/**
 * My List and watch progress for the active profile (server: /api/watch/:profile). Changes apply
 * locally at once and are sent to the server in batches, like src/lib/watchState.ts.
 */
class WatchStore(private val api: Api, private val disk: DiskCache, private val account: () -> String, private val stuck: () -> Unit) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val _state = MutableStateFlow(WatchState())
    val state: StateFlow<WatchState> = _state
    private var profileId: String? = null
    /** Not sent yet, oldest first, each with `at`: when it was done. */
    private val pending = mutableListOf<JsonObject>()
    private var flushJob: Job? = null

    /** Loads a profile, sending any unsent changes of the last one first. */
    suspend fun load(profile: String) {
        flush()
        // Waits for anything still being sent, which belongs to whoever was here before.
        if (profile != profileId) sending.withLock {
            pending.clear()
            profileId = profile
            _state.value = WatchState()
            pending += unsent(profile)
        }
        flush()
        val s = try { api.get<WatchState>("/api/watch/$profile") } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
            // No connection: carry on from what this device knows, for its downloads.
            _state.value = copyOf(profile) ?: throw e
            return
        }
        if (profileId != profile) return
        _state.value = if (pending.isEmpty()) s else copyOf(profile) ?: s
        saveCopy()
    }

    /** Signed out. Every account's first profile has the same id, so the next one mustn't find this one's list still here. What wasn't sent is on disk, by account. */
    fun close() {
        flushJob?.cancel()
        pending.clear()
        profileId = null
        _state.value = WatchState()
    }

    // What this device knows, on disk: changes that couldn't be sent, and (phones, for watching
    // downloads with no connection) the last state seen.
    private fun unsentFile(profile: String) = "unsent-${account()}-$profile"
    private fun copyFile(profile: String) = "watch-${account()}-$profile"
    private suspend fun unsent(profile: String): List<JsonObject> = withContext(Dispatchers.IO) { disk.read<List<JsonObject>>(unsentFile(profile)) }.orEmpty()
    private suspend fun copyOf(profile: String): WatchState? = if (BuildConfig.TV) null else withContext(Dispatchers.IO) { disk.read<WatchState>(copyFile(profile)) }
    private fun saveCopy() {
        val p = profileId ?: return
        if (BuildConfig.TV) return
        val s = _state.value
        disk.write(copyFile(p)) { s }
    }
    private fun saveUnsent(profile: String, ops: List<JsonObject>, file: String = unsentFile(profile)) {
        val l = ops.toList()
        disk.write(file) { l }
    }

    /** Picks up changes made on other devices, unless something here still has to be sent. */
    suspend fun refresh() {
        flush()
        val p = profileId ?: return
        runCatching { api.get<WatchState>("/api/watch/$p") }.onSuccess { if (pending.isEmpty() && profileId == p) { _state.value = it; saveCopy() } }
    }

    private fun queue(vararg ops: JsonObject) {
        val now = System.currentTimeMillis()
        // Offline, a film's saves pile up: one a minute says as much.
        if (ops.size == 1 && pending.size >= 2) {
            val key = spot(ops[0])
            if (key != null && spot(pending.last()) == key && spot(pending[pending.size - 2]) == key && at(pending.last()) - at(pending[pending.size - 2]) < 60_000) pending.removeAt(pending.lastIndex)
        }
        pending += ops.map { JsonObject(it + ("at" to JsonPrimitive(now))) }
        profileId?.let { saveUnsent(it, pending) }
        flushJob?.cancel()
        flushJob = scope.launch {
            delay(800)
            flushNow()
        }
    }

    /** Sends unsent changes now, and finishes even if the screen that asked has gone. */
    fun flushNow(): Job = scope.launch { flush() }

    private val sending = kotlinx.coroutines.sync.Mutex()
    suspend fun flush() {
        val p = profileId ?: return
        val file = unsentFile(p) // now: by the time it's sent, someone else may be signed in
        withContext(kotlinx.coroutines.NonCancellable) {
            sending.lock()
            try {
                if (pending.isEmpty()) return@withContext
                val late = late(pending)
                while (pending.isNotEmpty() && profileId == p) {
                    val batch = pending.take(BATCH)
                    pending.subList(0, batch.size).clear()
                    val rest = pending.toList()
                    if (!send(p, batch, late)) { if (profileId == p) pending.addAll(0, batch) else saveUnsent(p, batch + rest, file); break }
                }
                if (profileId == p) { saveUnsent(p, pending); saveCopy(); if (pending.isNotEmpty()) stuck() }
            } finally {
                sending.unlock()
            }
        }
    }

    /** The server takes 500 changes at a time (a whole series marked watched can be more). False: try again later. */
    private suspend fun send(profile: String, ops: List<JsonObject>, late: Boolean): Boolean {
        val out = ops.map { o -> JsonObject(if (late) o - "at" + ("late" to o.getValue("at")) else o - "at") }
        return runCatching { api.raw("POST", "/api/watch/$profile/ops", buildJsonObject { put("ops", JsonArray(out)) }) }.fold({ true }) { (it as? ApiError)?.status == 400 }
    }
    /** Done a while ago, with no connection. The server then keeps anything newer from another device. */
    private fun late(ops: List<JsonObject>): Boolean = System.currentTimeMillis().let { now -> now - at(ops.last()) > 90_000 || now - at(ops.first()) > 600_000 }
    private fun at(o: JsonObject) = o["at"]?.jsonPrimitive?.longOrNull ?: 0
    /** What a part-way save is for; null for anything else. */
    private fun spot(o: JsonObject): String? = (o["value"] as? JsonObject)?.takeIf { it["watched"]?.jsonPrimitive?.booleanOrNull != true }?.let { v -> listOf("type", "tmdbId", "season", "episode").joinToString(":") { v[it].toString() } }

    /** Sends everything this device still has to, whoever was watching. True once there's nothing left. */
    suspend fun flushAll(): Boolean {
        flush()
        val start = "unsent-${account()}-"
        val others = withContext(Dispatchers.IO) { disk.dir.list().orEmpty().filter { it.startsWith(start) && it.endsWith(".json") }.map { it.removePrefix(start).removeSuffix(".json") } } - setOfNotNull(profileId)
        var ok = pending.isEmpty()
        for (p in others) sending.withLock {
            if (p == profileId) return@withLock // opened meanwhile, so it has them
            val ops = unsent(p)
            if (ops.isEmpty()) return@withLock
            var left = ops
            val late = late(ops)
            while (left.isNotEmpty() && send(p, left.take(BATCH), late)) left = left.drop(BATCH)
            saveUnsent(p, left)
            if (left.isNotEmpty()) ok = false
        }
        return ok
    }
    val hasUnsent get() = pending.isNotEmpty()

    fun inList(type: String, id: Int) = _state.value.list.any { it.type == type && it.tmdbId == id }

    fun toggleList(item: ListItem) {
        val s = _state.value
        if (inList(item.type, item.tmdbId)) {
            _state.value = s.copy(list = s.list.filterNot { it.type == item.type && it.tmdbId == item.tmdbId })
            queue(buildJsonObject { put("op", "list-remove"); put("type", item.type); put("tmdbId", item.tmdbId) })
        } else {
            val i = item.copy(addedAt = System.currentTimeMillis())
            _state.value = s.copy(list = listOf(i) + s.list)
            queue(buildJsonObject { put("op", "list-add"); put("item", json.encodeToJsonElement(i)) })
        }
    }

    fun setProgress(p: Progress, clock: PlayClock? = null) {
        val v = p.copy(updatedAt = System.currentTimeMillis())
        _state.value = _state.value.copy(progress = _state.value.progress + (v.key to v))
        queue(buildJsonObject { put("op", "progress-set"); put("value", json.encodeToJsonElement(v)); clock?.let { put("play", it.id); put("played", it.seconds) } })
    }

    /** Saves a position; past 92% (credits) it counts as watched. Under a minute in isn't "started". */
    fun record(base: Progress, position: Double, duration: Double, clock: PlayClock? = null) {
        if (duration <= 0) return
        if (position >= duration * 0.92) setProgress(base.copy(position = 0.0, duration = duration, watched = true), clock)
        else if (position >= 60) setProgress(base.copy(position = position, duration = duration, watched = false), clock)
    }

    fun markWatched(base: Progress, watched: Boolean, clock: PlayClock? = null) {
        if (watched) setProgress(base.copy(position = 0.0, watched = true), clock)
        else {
            _state.value = _state.value.copy(progress = _state.value.progress - base.key)
            queue(buildJsonObject { put("op", "progress-remove"); put("key", base.key) })
        }
    }

    /** Several episodes at once, in order. Ones already watched keep their date. */
    fun markAllWatched(episodes: List<Progress>) {
        val s = _state.value
        val now = System.currentTimeMillis()
        val new = episodes.filter { s.progress[it.key]?.watched != true }.let { l -> l.mapIndexed { i, p -> p.copy(position = 0.0, watched = true, release = null, updatedAt = now - l.size + 1 + i) } }
        if (new.isEmpty()) return
        _state.value = s.copy(progress = s.progress + new.associateBy { it.key })
        queue(*new.map { p -> buildJsonObject { put("op", "progress-set"); put("value", json.encodeToJsonElement(p)) } }.toTypedArray())
    }

    /** Forgets that these seasons of a show were watched, or only some of their episodes. */
    fun unmarkSeasons(id: Int, seasons: Set<Int>, only: (Int) -> Boolean = { true }) {
        val s = _state.value
        val gone = s.progress.filterValues { it.type == "tv" && it.tmdbId == id && it.watched && it.season in seasons && only(it.episode ?: 0) }.keys
        if (gone.isEmpty()) return
        _state.value = s.copy(progress = s.progress - gone)
        queue(*gone.map { k -> buildJsonObject { put("op", "progress-remove"); put("key", k) } }.toTypedArray())
    }

    fun clear(type: String, id: Int) {
        val prefix = "$type:$id"
        _state.value = _state.value.copy(progress = _state.value.progress.filterKeys { it != prefix && !it.startsWith("$prefix:") })
        queue(buildJsonObject { put("op", "progress-clear"); put("type", type); put("tmdbId", id) })
    }
}

private const val BATCH = 500

/**
 * How long a video has really been playing, for Watch Stats: pauses, loading and skipped parts don't
 * count. The web app's is src/lib/playClock.ts.
 */
class PlayClock(private val now: () -> Long = android.os.SystemClock::elapsedRealtime) {
    /** This sitting, so the server can tell what it has already counted. */
    val id = java.util.UUID.randomUUID().toString().replace("-", "").take(10)
    private var total = 0L
    private var since: Long? = null
    fun playing(on: Boolean) {
        since?.let { total += now() - it }
        since = if (on) now() else null
    }
    val seconds: Long get() = (total + (since?.let { now() - it } ?: 0)) / 1000
}

private fun order(s: Int?, e: Int?) = (s ?: 0) * 10_000 + (e ?: 0)

private const val DAY = 86_400_000L

/**
 * Continue Watching, last watched first: things you're partway through, and for a show whose last
 * episode you finished, the next one once it has aired ("Up next" / "New season"). The same rules as
 * the web app's src/lib/watchState.ts and continueNextUp.ts.
 */
fun continueWatching(s: WatchState, shows: (Int) -> TitleInfo?, hidden: Set<String> = emptySet()): List<Progress> {
    val furthest = HashMap<Int, Int>() // the last episode watched of each show
    val touched = HashMap<Int, Long>() // when each show was last played
    for (p in s.progress.values) if (p.type == "tv") {
        touched[p.tmdbId] = maxOf(touched[p.tmdbId] ?: 0, p.updatedAt)
        if (p.watched) furthest[p.tmdbId] = maxOf(furthest[p.tmdbId] ?: 0, order(p.season, p.episode))
    }
    val latest = linkedMapOf<String, Progress>()
    for (p in s.progress.values) {
        if (p.watched) continue
        if (p.type == "tv" && order(p.season, p.episode) < (furthest[p.tmdbId] ?: 0)) continue
        val k = "${p.type}:${p.tmdbId}"
        val cur = latest[k]
        if (cur == null || cur.updatedAt < p.updatedAt) latest[k] = p
    }
    val now = System.currentTimeMillis()
    for ((id, seen) in s.progress.values.filter { it.type == "tv" && it.watched && it.season != null && it.episode != null }.groupBy { it.tmdbId }) {
        val far = seen.maxBy { order(it.season, it.episode) }
        val last = seen.maxWith(compareBy({ it.updatedAt }, { order(it.season, it.episode) }))
        // Finished in this app (it has a release), not imported or ticked by hand: carry on from there,
        // even when it's a rewatch or an episode you'd skipped.
        val played = last.release != null
        val part = latest["tv:$id"]
        if (part != null && (!played || part.updatedAt >= last.updatedAt)) continue
        val from = if (played) last else far
        val info = shows(id) ?: continue
        val (season, episode, air) = episodeAfter(from, info.seasons, s.progress, if (played) last.updatedAt - 14 * DAY else null) ?: continue
        val out = info.last ?: continue
        if (order(season, episode) > order(out.season, out.episode)) continue // not out yet
        if ("$id:$season:$episode" in hidden) { if (part != null) latest.remove("tv:$id"); continue }
        val lastAt = touched.getValue(id)
        val airAt = air?.let { runCatching { java.time.LocalDate.parse(it).toEpochDay() * DAY }.getOrNull() } ?: 0L
        val premiered = episode == 1 && season != from.season && airAt > lastAt && now - airAt < 120 * DAY
        if (now - lastAt >= 60 * DAY && !premiered) continue
        val at = maxOf(lastAt, airAt)
        // Already partway into that one: carry on where you stopped.
        val begun = s.progress[progressKey("tv", id, season, episode)]?.takeIf { !it.watched && it.position > 0 && (it.release != null || order(season, episode) > order(far.season, far.episode)) }
        latest["tv:$id"] = begun?.copy(updatedAt = at)
            ?: from.copy(season = season, episode = episode, episodeTitle = null, release = null, position = 0.0, duration = 0.0, watched = false, updatedAt = at)
    }
    // A show in My List that has just started, and that you haven't: its first episode, for 30 days.
    for (i in s.list) {
        if (i.type != "tv" || i.tmdbId in touched || "${i.tmdbId}:1:1" in hidden) continue
        val info = shows(i.tmdbId) ?: continue
        if (info.last?.season != 1) continue // nothing out yet, or it's well past its first season
        val at = info.first?.let { runCatching { java.time.LocalDate.parse(it).atStartOfDay(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli() }.getOrNull() } ?: continue // from midnight here, as on the web
        if (at > now || now - at > 30 * DAY) continue
        // At the front when it premieres, or when you add it after that.
        latest["tv:${i.tmdbId}"] = Progress(i.tmdbId, "tv", i.title, i.poster, season = 1, episode = 1, updatedAt = minOf(now, maxOf(at, i.addedAt)), imdbId = info.ids?.imdbId, tvdbId = info.ids?.tvdbId, year = i.year?.toIntOrNull())
    }
    return latest.values.sortedByDescending { it.updatedAt }
}

/** The episode after this one, passing over any you've watched since `watchedSince`; with its season's air date when it starts one. */
private fun episodeAfter(from: Progress, all: List<SeasonSummary>, progress: Map<String, Progress>, watchedSince: Long?): Triple<Int, Int, String?>? {
    val seasons = all.filter { it.number > 0 && it.episodeCount > 0 }.sortedBy { it.number }
    var s = from.season ?: return null
    var e = from.episode ?: return null
    while (true) {
        var air: String? = null
        if (e < (seasons.find { it.number == s }?.episodeCount ?: 0)) e++
        else { val n = seasons.find { it.number > s } ?: return null; s = n.number; e = 1; air = n.airDate }
        val p = progress[progressKey("tv", from.tmdbId, s, e)]
        if (watchedSince == null || p?.watched != true || p.updatedAt < watchedSince) return Triple(s, e, air)
    }
}

/** "45m left" */
fun timeLeft(p: Progress): String =
    if (p.duration > 0) ((p.duration - p.position) / 60).toInt().coerceAtLeast(1).let { if (it >= 60) "${it / 60}h ${it % 60}m left" else "${it}m left" } else ""

/** The line under a Continue Watching card. */
fun continueLabel(p: Progress): String {
    val left = timeLeft(p)
    if (p.type != "tv") return left
    val ep = "S${p.season} E${p.episode}"
    if (p.position > 0) return listOf(ep, left).filter { it.isNotEmpty() }.joinToString(" · ")
    return if (p.episode != 1) "Up next · $ep" else if ((p.season ?: 0) > 1) "New season · $ep" else "New show · $ep"
}

/** What a show's Play button does. `label` is "Resume", "Next" or "Play". */
data class NextUp(val season: Int, val episode: Int, val label: String, val startAt: Double = 0.0)

/** The episode in progress, else the one after the last finished, else the first. */
fun nextEpisode(id: Int, seasons: List<SeasonSummary>, progress: Map<String, Progress>): NextUp {
    val real = seasons.filter { it.number > 0 && it.episodeCount > 0 }.sortedBy { it.number }
    val first = NextUp(real.firstOrNull()?.number ?: 1, 1, "Play")
    val mine = progress.values.filter { it.type == "tv" && it.tmdbId == id && it.season != null && it.episode != null }
    val latest = mine.maxWithOrNull(compareBy({ it.updatedAt }, { order(it.season, it.episode) })) ?: return first
    if (!latest.watched) return NextUp(latest.season!!, latest.episode!!, if (latest.position > 0) "Resume" else "Play", latest.position)
    // The same choice as Continue Watching: on from the one finished in the app, else from the furthest watched.
    val played = latest.release != null
    val from = if (played) latest else mine.filter { it.watched }.maxBy { order(it.season, it.episode) }
    return episodeAfter(from, real, progress, if (played) latest.updatedAt - 14 * DAY else null)?.let { NextUp(it.first, it.second, "Next") } ?: first
}

/**
 * Whether an episode is out, for marking watched. One with no air date (TMDB has a few, even junk
 * "to be deleted" ones) counts as out when the show has moved past it: [airedIn] counts it, so
 * leaving it unmarked would keep a finished show at "1 left" for good.
 */
fun isOut(e: Episode, last: EpisodeRef?, today: String): Boolean =
    if (!e.airDate.isNullOrBlank()) e.airDate <= today
    else e.season == 0 || last == null || order(e.season, e.episode) <= order(last.season, last.episode)

/** How many of a season's episodes are out. */
fun airedIn(s: SeasonSummary, last: EpisodeRef?): Int = when {
    last == null || s.number < last.season -> s.episodeCount
    s.number == last.season -> minOf(last.episode, s.episodeCount)
    else -> 0
}
