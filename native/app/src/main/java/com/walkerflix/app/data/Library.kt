package com.walkerflix.app.data

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import kotlinx.serialization.Serializable
import java.util.concurrent.ConcurrentHashMap

/** What the app needs to know about a title in My List or your history, kept on the device. */
@Serializable
data class TitleInfo(
    val at: Long,
    val genres: List<String> = emptyList(),
    val ended: Boolean? = null,
    val runtime: Int? = null,
    /** Movies: the first digital or disc release anywhere. Shows: when the latest episode aired. */
    val date: String? = null,
    val last: EpisodeRef? = null,
    /** Shows: when the next episode airs, "" if there's no date. Not known if saved by an older version. */
    val next: String? = null,
    /** Shows: when the first season started, "" if there's no date. */
    val first: String? = null,
    /** Shows: what Play searches by. */
    val ids: ExternalIds? = null,
    val seasons: List<SeasonSummary> = emptyList(),
    /** Can be watched at home now, by the same rules as the notice on its page ([cinemaNotice]). Not known if saved by an older version. */
    val out: Boolean? = null,
) {
    /** Shows: episodes out so far, not counting specials. */
    val aired: Int? get() = last?.let { l -> seasons.filter { it.number in 1..l.season }.sumOf { airedIn(it, l) } }
}

/** Today in New York: TMDB dates episodes by where they air, and most of what's dated is American. In Australia that's from mid-afternoon. */
fun airDay(): String = java.time.LocalDate.now(java.time.ZoneId.of("America/New_York")).toString()

/**
 * A show's latest episode, and when the one after it airs ("" if there's no date). TMDB can go on calling an
 * episode "next" on the day it comes out, which hid a new show on its first night. Same as src/lib/nextUp.ts.
 */
fun latestOut(d: Detail, today: String = airDay()): Pair<EpisodeRef?, String> {
    val next = d.nextEpisode
    val date = next?.airDate.orEmpty()
    return if (date.isNotEmpty() && date <= today) next to "" else d.lastEpisode to date
}

data class Released(val item: ListItem, val date: String, val episode: EpisodeRef? = null)

/** How much of a title you've watched. */
data class WatchSummary(val done: Boolean = false, val fraction: Float? = null, val label: String? = null, /** Shows: episodes out that you haven't seen. */ val left: Int? = null)

/**
 * TMDB facts about your titles: new episodes and releases, "7 of 10 watched", the My List filters,
 * and Up next in Continue Watching (src/lib/recentReleases.ts and continueNextUp.ts). Looked up once
 * per title, then again after 12 hours (shows) or 3 days (movies), so Home opens straight from the device.
 */
class Library(private val tmdb: Tmdb, private val disk: DiskCache, private val region: () -> String) {
    private val info: ConcurrentHashMap<String, TitleInfo> by lazy { ConcurrentHashMap(disk.read<Map<String, TitleInfo>>("titles") ?: emptyMap()) }
    private val hidden: MutableSet<String> by lazy { ConcurrentHashMap.newKeySet<String>().apply { addAll(disk.read<List<String>>("hidden") ?: emptyList()) } }
    private val _version = MutableStateFlow(0)
    /** Goes up whenever something here changes. */
    val version: StateFlow<Int> = _version
    private val busy = Mutex()

    fun info(type: String, id: Int): TitleInfo? = info["$type:$id"]

    /** "Remove from Continue Watching" on an Up next card: hides that episode only, history stays. */
    fun hide(p: Progress) {
        hidden += "${p.tmdbId}:${p.season}:${p.episode}"
        disk.write("hidden") { hidden.toList().takeLast(500) }
        _version.value++
    }

    fun continueWatching(w: WatchState): List<Progress> = continueWatching(w, { info("tv", it) }, hidden)

    suspend fun refresh(w: WatchState) {
        if (busy.isLocked) return
        busy.withLock {
            val now = System.currentTimeMillis()
            val recent = now - 400L * 86_400_000
            val want = w.list.map { it.type to it.tmdbId } + w.progress.values.filter { it.type == "tv" && it.updatedAt > recent }.map { "tv" to it.tmdbId }
            val stale = want.distinct().filter { (t, id) -> info["$t:$id"].let { it == null || it.out == null || (t == "tv" && (it.next == null || it.first == null || (it.next.isNotEmpty() && it.next <= airDay()))) || now - it.at > if (t == "tv" || !it.out) 12 * 3_600_000L else 3 * 86_400_000L } }
            if (stale.isEmpty()) return
            for (chunk in stale.chunked(24)) {
                val gate = Semaphore(6)
                coroutineScope {
                    chunk.map { (t, id) ->
                        async { gate.withPermit { runCatching { info["$t:$id"] = fetch(t, id) } } }
                    }.awaitAll()
                }
                _version.value++
                // Each time, so closing the app half-way doesn't mean starting over.
                disk.write("titles") { info.toMap() }
            }
        }
    }

    private suspend fun fetch(type: String, id: Int): TitleInfo {
        val d = tmdb.libraryInfo(type, id)
        val genres = d.genres.map { it.name }
        val now = System.currentTimeMillis()
        if (type == "tv") {
            val (last, next) = latestOut(d)
            return TitleInfo(now, genres, ended = d.status == "Ended" || d.status == "Canceled", date = last?.airDate, last = last, next = next, ids = d.externalIds, first = d.seasons.filter { it.number > 0 }.minByOrNull { it.number }?.airDate?.ifBlank { null } ?: d.firstAirDate.orEmpty(), seasons = d.seasons.filter { it.number > 0 }, out = cinemaNotice(d, false, region(), false) == null)
        }
        val out = d.releaseDates?.results.orEmpty().flatMap { it.dates }.filter { it.type == 4 || it.type == 5 }.map { it.date.take(10) }.minOrNull()
        val streaming = d.watchProviders?.results?.get(region())?.let { it.flatrate + it.free + it.ads }.orEmpty().isNotEmpty()
        return TitleInfo(now, genres, runtime = d.runtime?.takeIf { it > 0 }, date = out, out = cinemaNotice(d, true, region(), streaming) == null)
    }

    /** Something to watch now; until that's been looked up, it counts as out. */
    fun isOut(type: String, id: Int): Boolean = info(type, id)?.out != false

    /**
     * For sorting by when something came out: a movie's first home release, a show's latest episode. The year when
     * TMDB has no date (after that year's dated ones), nothing when it isn't out yet, so those go last.
     */
    fun releasedOn(i: ListItem): String {
        val t = info(i.type, i.tmdbId)
        t?.date?.takeIf { it.isNotBlank() }?.let { d -> return if ((daysAgo(d) ?: -1) >= 0) d else "" }
        return if (t?.out == false) "" else i.year.orEmpty()
    }

    /** Newly out: a show's latest episode in the last 30 days, a movie's first home release in the last 90. */
    fun isNew(type: String, id: Int): Boolean = daysAgo(info(type, id)?.date)?.let { it in 0..(if (type == "tv") 30 else 90) } ?: false

    /** Newly out and not watched yet, newest first. */
    fun released(w: WatchState, type: String): List<Released> = w.list.filter { it.type == type && isNew(type, it.tmdbId) }.mapNotNull { i ->
        val t = info(type, i.tmdbId)!!
        val key = if (type == "tv") progressKey("tv", i.tmdbId, t.last?.season, t.last?.episode) else "movie:${i.tmdbId}"
        if (w.progress[key]?.watched == true) null else Released(i, t.date!!, t.last)
    }.sortedByDescending { it.date }

    fun summary(w: WatchState, counts: Map<Int, Int>, type: String, id: Int): WatchSummary {
        if (type == "movie") {
            val p = w.progress["movie:$id"] ?: return WatchSummary()
            if (p.watched) return WatchSummary(true, label = "Watched")
            return if (p.duration > 0 && p.position > 0) WatchSummary(fraction = (p.position / p.duration).toFloat(), label = timeLeft(p)) else WatchSummary()
        }
        val aired = info("tv", id)?.aired
        val n = counts[id] ?: return WatchSummary(left = aired)
        if (aired == null) return WatchSummary(label = "$n watched")
        return if (n >= aired) WatchSummary(true, label = "All watched") else WatchSummary(fraction = n.toFloat() / aired, label = "$n of $aired watched", left = aired - n)
    }
}

/** Watched episodes per show (specials not counted) - worked out once, not per card. */
fun watchedCounts(w: WatchState): Map<Int, Int> = w.progress.values.filter { it.type == "tv" && it.watched && (it.season ?: 0) > 0 }.groupingBy { it.tmdbId }.eachCount()
