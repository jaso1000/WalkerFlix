package com.walkerflix.app.data

import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.decodeFromJsonElement
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

// Franchises: every title of a big series in the order to watch it. The lists, artwork and dates come from
// the server (server/src/franchises.ts); how far you've got is worked out here from what you've watched.
// The web app's copy of these rules is src/lib/franchises.ts: change both together.

@Serializable
data class FranchiseSeason(val n: Int, val aired: Int = 0)

@Serializable
data class FranchiseTitle(
    val type: String, val id: Int, val title: String, val year: Int, val poster: String? = null, val backdrop: String? = null, val runtime: Int? = null,
    val imdb: String? = null, val tvdb: Int? = null,
    /** Shows: how many episodes of each season are out. */
    val seasons: List<FranchiseSeason> = emptyList(),
    val certs: Map<String, List<String>> = emptyMap(), val family: Boolean = false,
) {
    fun listItem() = ListItem(id, type, title, Img.poster(poster), "$year")
    fun request(season: Int? = null, episode: Int? = null, name: String? = null, minutes: Int? = runtime) = PlayRequest(type, id, title, Img.poster(poster), year, imdb, tvdb, season, episode, name, minutes)
}

@Serializable
private data class RawItem(val key: String, val seasons: List<Int>? = null, val from: Int? = null, val to: Int? = null, val part: String? = null, val year: Int? = null, val state: String, val date: String? = null)
@Serializable
private data class RawChapter(val name: String, val items: List<RawItem>)
@Serializable
private data class RawOrder(val id: String, val name: String, val about: String, val chapters: List<RawChapter>)
@Serializable
private data class RawFranchise(val id: String, val name: String, val shelf: String, val color: String, val line: String, val art: String? = null, val orders: List<RawOrder>)
@Serializable
private data class RawFranchises(val titles: Map<String, FranchiseTitle>, val franchises: List<RawFranchise>)

/** Episodes `from` to `to` of season `n`. */
data class SeasonPart(val n: Int, val from: Int, val to: Int) { val count get() = to - from + 1 }

data class FranchiseItem(
    val title: FranchiseTitle,
    /** Only these seasons of the show, called `part`. */
    val seasons: List<Int>?, val part: String?, val year: Int,
    /** out, theatres, soon or unknown. */
    val state: String,
    /** When it comes out: anywhere for soon, at home for theatres. */
    val date: LocalDate?,
    /** Only part of that season: from this episode, to this one (or its end). */
    val from: Int? = null, val to: Int? = null,
    /** Not for this kids profile: greyed out, and can't be opened. */
    val locked: Boolean = false,
) {
    val id = "${title.type}:${title.id}:${seasons?.joinToString(",").orEmpty()}${from?.let { ":$it" }.orEmpty()}"
    val name get() = title.title
    /** The seasons it covers that have anything out, and which of their episodes. */
    val out = title.seasons.filter { seasons == null || it.n in seasons }.map { SeasonPart(it.n, from ?: 1, minOf(it.aired, to ?: it.aired)) }.filter { it.to >= it.from }
    fun has(episode: Int) = from == null || (episode >= from && episode <= (to ?: Int.MAX_VALUE))
}
/** `all` is what's drawn; the rest goes by `items`, which leaves out the locked ones. */
data class WatchChapter(val name: String, val all: List<FranchiseItem>) { val items = all.filter { !it.locked } }
data class WatchOrder(val id: String, val name: String, val about: String, val chapters: List<WatchChapter>) {
    val items = chapters.flatMap { it.items }
    /** Each title once, for My List. */
    val titles = items.map { it.title }.distinctBy { it.type to it.id }
}
data class Franchise(val id: String, val name: String, val shelf: String, val color: Int, val line: String, val art: String?, val orders: List<WatchOrder>) {
    /** Nothing in it is for this kids profile. */
    val locked get() = orders.isEmpty()
}

private fun day(s: String?): LocalDate? = s?.let { runCatching { LocalDate.parse(it) }.getOrNull() }

/** Kids profiles aren't shown horror at all, not even greyed out. Alien is on the sci-fi shelf. */
private fun isHorror(f: Franchise) = f.shelf == "Horror" || f.id == "alien-predator"

/** Joins the titles on, locking what a kids profile may not see, and leaving out the orders that would all be locked. */
fun readFranchises(body: JsonElement, allowed: (FranchiseTitle) -> Boolean): List<Franchise> {
    val raw = json.decodeFromJsonElement<RawFranchises>(body)
    val ok = raw.titles.filterValues(allowed).keys
    return raw.franchises.map { f ->
        Franchise(f.id, f.name, f.shelf, runCatching { (0xFF000000 or f.color.removePrefix("#").toLong(16)).toInt() }.getOrDefault(0xFF13C4CC.toInt()), f.line, f.art, f.orders.map { o ->
            WatchOrder(o.id, o.name, o.about, o.chapters.map { c ->
                WatchChapter(c.name, c.items.mapNotNull { i -> raw.titles[i.key]?.let { t -> FranchiseItem(t, i.seasons, i.part, i.year ?: t.year, i.state, day(i.date), i.from, i.to, locked = i.key !in ok) } })
            }.filter { it.all.isNotEmpty() })
        }.filter { it.items.isNotEmpty() })
    }.filter { f -> !(isHorror(f) && (f.locked || f.orders.any { o -> o.chapters.any { c -> c.all.size > c.items.size } })) }
}

class Franchises(private val api: Api, private val kids: KidsFilter, private val region: StateFlow<String>, private val profile: () -> Profile?) {
    private var last: Triple<String, Long, List<Franchise>>? = null
    private fun mine() = profile().let { "${it?.id}|${it?.kids}|${kids.rule}|${region.value}" }
    /** What was loaded last, for this profile. */
    val known get() = last?.takeIf { it.first == mine() }?.third

    suspend fun all(): List<Franchise> {
        val me = mine()
        last?.takeIf { it.first == me && System.currentTimeMillis() - it.second < 600_000 }?.let { return it.third }
        return load("").also { last = Triple(me, System.currentTimeMillis(), it) }
    }

    private suspend fun load(what: String): List<Franchise> {
        val body = api.raw("GET", "/api/franchises/${profile()?.id ?: "default"}$what?region=${region.value}&today=${LocalDate.now()}")
        return readFranchises(body) { (kids.suits(it.certs, it.family) || kids.letsThrough(it.type, it.id)) && !kids.hides(it.type, it.id) }
    }

    /** A TMDB collection as a franchise, or null when there's nothing to show: a single film, or not for this profile. */
    suspend fun collection(id: Int): Franchise? = load("/collection/$id").firstOrNull { !it.locked }

    companion object {
        /** A collection has a franchise's page too, at this id. */
        fun collectionOf(page: String): Int? = page.removePrefix("collection-").takeIf { it != page }?.toIntOrNull()
    }
}

// ---- How far you've got ----

class Seen(progress: Map<String, Progress>) {
    private val movies = progress.values.filter { it.type == "movie" }.associateBy { it.tmdbId }
    private val episodes = progress.values.filter { it.type == "tv" }.groupBy { it.tmdbId to it.season }
    fun movie(id: Int) = movies[id]
    /** What's been started or watched of the part of a season this covers. */
    fun episodes(i: FranchiseItem, s: SeasonPart) = episodes[i.title.id to s.n].orEmpty().filter { i.has(it.episode ?: 0) }
}

/** `part` is 0 to 1, for something part-watched. */
data class Standing(val done: Boolean, val part: Float)
fun standing(i: FranchiseItem, seen: Seen): Standing {
    if (i.title.type == "movie") {
        val p = seen.movie(i.title.id)
        return Standing(p?.watched == true, if (p != null && !p.watched && p.duration > 0) (p.position / p.duration).toFloat().coerceIn(0f, 1f) else 0f)
    }
    val total = i.out.sumOf { it.count }
    val watched = i.out.sumOf { s -> minOf(s.count, seen.episodes(i, s).count { it.watched }) }
    return Standing(total > 0 && watched >= total, if (total > 0) watched.toFloat() / total else 0f)
}

/** Out of what can be watched now; what's still to come doesn't count against you. */
data class Tally(val done: Int, val of: Int) {
    val all get() = of > 0 && done >= of
    val fraction get() = if (of > 0) done.toFloat() / of else 0f
    val text get() = if (all) "All $of watched" else "$done of $of watched"
}
fun tally(items: List<FranchiseItem>, seen: Seen): Tally {
    val done = items.count { standing(it, seen).done }
    return Tally(done, done + items.count { it.state == "out" && !standing(it, seen).done })
}

/** When any of these was last watched. */
fun lastWatched(items: List<FranchiseItem>, seen: Seen): Long = items.maxOfOrNull { i ->
    if (i.title.type == "movie") seen.movie(i.title.id)?.updatedAt ?: 0 else i.out.maxOfOrNull { s -> seen.episodes(i, s).maxOfOrNull { it.updatedAt } ?: 0 } ?: 0
} ?: 0

/** `from` is where you'd got to, if part-way through. */
data class FranchiseNext(val item: FranchiseItem, val season: Int? = null, val episode: Int? = null, val from: Progress? = null)

/** What you're in the middle of, if it's the last you watched here; else the first in the order you haven't seen. For a show, which episode. */
fun upNext(o: WatchOrder, seen: Seen): FranchiseNext? {
    val latest = lastWatched(o.items, seen)
    val left = o.items.filter { it.state == "out" && !standing(it, seen).done }
    val item = left.find { latest > 0 && lastWatched(listOf(it), seen) == latest } ?: left.firstOrNull() ?: return null
    val id = item.title.id
    if (item.title.type == "movie") return FranchiseNext(item, from = seen.movie(id)?.takeIf { it.position > 0 })
    item.out.flatMap { s -> seen.episodes(item, s).filter { !it.watched && it.position > 0 } }.maxByOrNull { it.updatedAt }?.let { return FranchiseNext(item, it.season, it.episode, it) }
    for (s in item.out) {
        val watched = seen.episodes(item, s).filter { it.watched }.map { it.episode }.toSet()
        (s.from..s.to).firstOrNull { it !in watched }?.let { return FranchiseNext(item, s.n, it) }
    }
    return FranchiseNext(item, item.out.firstOrNull()?.n ?: 1, item.out.firstOrNull()?.from ?: 1)
}

/** The nearest thing still to come. */
fun comingNext(o: WatchOrder, today: LocalDate = LocalDate.now()): FranchiseItem? = o.items.filter { it.state == "soon" && it.date != null && !it.date.isBefore(today) }.minByOrNull { it.date!! }

fun countdown(date: LocalDate, today: LocalDate = LocalDate.now()): String = when (val n = ChronoUnit.DAYS.between(today, date)) { in Long.MIN_VALUE..0 -> "Today"; 1L -> "Tomorrow"; else -> "$n days" }
fun longDay(date: LocalDate): String = date.format(DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH))

/** The line under a poster: "Season 2 · 2023", or when it's coming. */
fun lineOf(i: FranchiseItem): String = when {
    i.state == "theatres" -> "In theatres"
    i.state == "unknown" -> "No date yet"
    i.state == "soon" && i.date != null -> listOfNotNull(i.part, longDay(i.date)).joinToString(" · ")
    else -> listOfNotNull(i.part, "${i.year}").joinToString(" · ")
}
/** "2008–2012" */
fun yearsOf(items: List<FranchiseItem>): String {
    val y = items.map { if (it.state == "soon" && it.date != null) it.date.year else it.year }
    return if (y.min() == y.max()) "${y.min()}" else "${y.min()}–${y.max()}"
}
