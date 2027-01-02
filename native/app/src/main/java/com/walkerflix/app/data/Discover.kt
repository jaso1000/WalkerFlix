package com.walkerflix.app.data

import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import java.math.RoundingMode
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

fun day(offset: Long): String = LocalDate.now().plusDays(offset).toString()
fun parseDay(d: String?): LocalDate? = d?.take(10)?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
/** Whole days since a date (negative = in the future). */
fun daysAgo(d: String?): Long? = parseDay(d)?.let { ChronoUnit.DAYS.between(it, LocalDate.now()) }

/** "Today" / "Tomorrow" / "Fri 26 Dec". */
fun releaseLabel(date: String?): String? {
    val d = parseDay(date) ?: return null
    return when (ChronoUnit.DAYS.between(LocalDate.now(), d)) {
        0L -> "Today"
        1L -> "Tomorrow"
        else -> d.format(DateTimeFormatter.ofPattern(if (d.year == LocalDate.now().year || d.isBefore(LocalDate.now().plusDays(120))) "EEE d MMM" else "d MMM yyyy", Locale.ENGLISH))
    }
}

/** "Today", "Yesterday", "5 days ago", or "12 Dec". */
fun releasedLabel(date: String): String = when (val n = daysAgo(date) ?: return "") {
    in Long.MIN_VALUE..0L -> "Today"
    1L -> "Yesterday"
    in 2L..13L -> "$n days ago"
    else -> parseDay(date)!!.format(DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH))
}

fun longDate(date: String?): String? = parseDay(date)?.format(DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH))

/** What a film cost or took: "US$180M", "US$1.35B". Null for nothing, or for the odd few dollars TMDB has for some. The web app's is formatMoney in src/lib/format.ts. */
fun money(usd: Long): String? {
    fun short(n: Double, digits: Int) = n.toBigDecimal().setScale(digits, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()
    return when {
        usd < 1000 -> null
        // By what it rounds to, so it's never "US$1000M".
        usd >= 999_950_000 -> "US\$${short(usd / 1e9, 2)}B"
        usd >= 999_500 -> "US\$${short(usd / 1e6, 1)}M"
        else -> "US\$${short(usd / 1e3, 0)}K"
    }
}

data class SortChoice(val key: String, val dir: String, val label: String) {
    fun param(type: String): String = when (key) {
        "date" -> if (type == "movie") "primary_release_date" else "first_air_date"
        "rating" -> "vote_average"
        "title" -> if (type == "movie") "original_title" else "original_name"
        else -> "popularity"
    } + ".$dir"
}

val SORTS = listOf(
    SortChoice("popularity", "desc", "Most popular"),
    SortChoice("popularity", "asc", "Least popular"),
    SortChoice("date", "desc", "Newest first"),
    SortChoice("date", "asc", "Oldest first"),
    SortChoice("rating", "desc", "Highest rated"),
    SortChoice("rating", "asc", "Lowest rated"),
    SortChoice("title", "asc", "Title A–Z"),
    SortChoice("title", "desc", "Title Z–A"),
)

/** Everything a See all page (or a person's films) can be filtered by - src/lib/discoverFilters.ts. */
data class Filters(
    val sort: SortChoice = SORTS[0],
    val movieGenres: List<Named> = emptyList(),
    val tvGenres: List<Named> = emptyList(),
    val actors: List<Named> = emptyList(),
    val keywords: List<Named> = emptyList(),
    val excludeKeywords: List<Named> = emptyList(),
    val studio: Named? = null,
    val language: Named? = null,
    val runtimeMin: Int? = null,
    val runtimeMax: Int? = null,
    val ratingMin: Double? = null,
    val ratingMax: Double? = null,
    val votesMin: Int? = null,
    val votesMax: Int? = null,
    val providers: List<Named> = emptyList(),
    val region: Named? = null,
    val certMin: String? = null,
    val certMax: String? = null,
    val dateFrom: String? = null,
    val dateTo: String? = null,
) {
    /** How many real filters are on (sort isn't one). */
    val count: Int
        get() = listOf(
            movieGenres.isNotEmpty() || tvGenres.isNotEmpty(), actors.isNotEmpty(), keywords.isNotEmpty(), excludeKeywords.isNotEmpty(), studio != null, language != null,
            runtimeMin != null || runtimeMax != null, ratingMin != null || ratingMax != null, votesMin != null || votesMax != null, providers.isNotEmpty(),
            certMin != null || certMax != null, dateFrom != null || dateTo != null,
        ).count { it }

    fun params(type: String, defaultRegion: String): Map<String, String> = buildMap {
        put("sort_by", sort.param(type))
        val genres = if (type == "movie") movieGenres else tvGenres
        if (genres.isNotEmpty()) put("with_genres", genres.joinToString("|") { "${it.id}" })
        if (actors.isNotEmpty()) put("with_cast", actors.joinToString("|") { "${it.id}" })
        if (keywords.isNotEmpty()) put("with_keywords", keywords.joinToString("|") { "${it.id}" })
        if (excludeKeywords.isNotEmpty()) put("without_keywords", excludeKeywords.joinToString(",") { "${it.id}" })
        if (type == "movie") studio?.let { put("with_companies", "${it.id}") }
        language?.let { put("with_original_language", it.code) }
        runtimeMin?.let { put("with_runtime.gte", "$it") }
        runtimeMax?.let { put("with_runtime.lte", "$it") }
        ratingMin?.let { put("vote_average.gte", "$it") }
        ratingMax?.let { put("vote_average.lte", "$it") }
        // A rating filter without a vote count is all one-vote 10s.
        (votesMin ?: if (ratingMin != null || sort.key == "rating") 50 else null)?.let { put("vote_count.gte", "$it") }
        votesMax?.let { put("vote_count.lte", "$it") }
        if (providers.isNotEmpty()) {
            put("with_watch_providers", providers.joinToString("|") { "${it.id}" })
            put("watch_region", region?.code ?: defaultRegion)
        }
        if (type == "movie" && (certMin != null || certMax != null)) {
            put("certification_country", "US")
            if (certMin != null && certMin == certMax) put("certification", certMin)
            else {
                certMin?.let { put("certification.gte", it) }
                certMax?.let { put("certification.lte", it) }
            }
        }
        val d = if (type == "movie") "primary_release_date" else "first_air_date"
        dateFrom?.let { put("$d.gte", it) }
        dateTo?.let { put("$d.lte", it) }
    }
}

val CATEGORY_LABELS = mapOf("trending" to "Trending", "popular" to "Popular", "upcoming" to "Upcoming", "recent" to "Recently Released", "picks" to "Top Picks for You")

private fun upcoming(type: String) = if (type == "movie") mapOf("primary_release_date.gte" to day(0), "sort_by" to "popularity.desc", "region" to "US")
else mapOf("first_air_date.gte" to day(0), "sort_by" to "popularity.desc")

/** Not obscure: movies with popularity 10+, English shows 5+, with a poster (upcoming titles have no votes yet). */
fun TmdbItem.known(): Boolean = posterPath != null && if (typeOr("movie") == "movie") (popularity ?: 0.0) >= 10 else (popularity ?: 0.0) >= 5 && originalLanguage == "en"

/** A page of a category as it comes, before any filter. */
suspend fun Tmdb.category(category: String, media: String, page: Int): Paged = coroutineScope {
    suspend fun one(type: String) = when (category) {
        "trending" -> page("/trending/$type/week", type = type, page = page)
        "popular" -> page("/$type/popular", type = type, page = page)
        "recent" -> discover("movie", mapOf("sort_by" to "primary_release_date.desc", "release_date.lte" to day(0), "region" to "US", "with_release_type" to "2|3|4|5"), page)
        else -> discover(type, upcoming(type), page)
    }
    when {
        media != "all" -> one(media)
        category == "trending" -> page("/trending/all/week", page = page)
        category == "recent" -> one("movie")
        else -> {
            val m = async { one("movie") }
            val t = async { one("tv") }
            Paged(interleave(m.await().items, t.await().items), maxOf(m.await().totalPages, t.await().totalPages))
        }
    }
}

/** A page of filtered results (movies and shows mixed when `media` is "all"). */
suspend fun Tmdb.filtered(f: Filters, media: String, region: String, page: Int): Paged = coroutineScope {
    suspend fun one(type: String): Paged {
        // A genre only one side has, or a studio, leaves the other side out.
        val otherGenres = if (type == "movie") f.tvGenres.isNotEmpty() && f.movieGenres.isEmpty() else f.movieGenres.isNotEmpty() && f.tvGenres.isEmpty()
        if (media == "all" && (otherGenres || (type == "tv" && (f.studio != null || f.certMin != null || f.certMax != null)))) return Paged(emptyList(), 0)
        return discover(type, f.params(type, region), page)
    }
    if (media != "all") one(media)
    else {
        val m = async { one("movie") }
        val t = async { one("tv") }
        Paged(interleave(m.await().items, t.await().items), maxOf(m.await().totalPages, t.await().totalPages))
    }
}

/**
 * What Top Picks is based on: everything watched and everything in My List, newest first and taking
 * turns, so the Home row (the first 10) is about half and half. None of it is ever a pick. The web's
 * picksInput and picksPage have the same rules.
 */
fun pickSeeds(w: WatchState): List<Pair<String, Int>> = interleave(
    w.progress.values.sortedByDescending { it.updatedAt }.map { it.type to it.tmdbId }.distinct(),
    w.list.sortedByDescending { it.addedAt }.map { it.type to it.tmdbId }.distinct(),
).distinct()

private const val PICK_BATCH = 10

/**
 * A page of picks. Each batch of 10 titles gives two pages (TMDB has two pages of recommendations for
 * each), then come the next 10, further back. In a page: recommended by more of them first, then
 * higher in each list.
 */
suspend fun Tmdb.picksPage(seeds: List<Pair<String, Int>>, media: String, page: Int): Paged = coroutineScope {
    val from = seeds.filter { media == "all" || it.first == media }
    val lists = from.drop((page - 1) / 2 * PICK_BATCH).take(PICK_BATCH)
        .map { (t, id) -> async { runCatching { recommendations(t, id, (page - 1) % 2 + 1) } } }.map { it.await() }
    if (lists.isNotEmpty() && lists.all { it.isFailure }) throw lists.first().exceptionOrNull()!!
    val score = LinkedHashMap<String, Pair<TmdbItem, Double>>()
    lists.forEachIndexed { li, l ->
        l.getOrNull().orEmpty().forEachIndexed { i, x ->
            val k = "${x.typeOr("movie")}:${x.id}"
            score[k] = x to (score[k]?.second ?: 0.0) + 30 - i - li * 0.5
        }
    }
    val known = seeds.map { "${it.first}:${it.second}" }.toSet()
    Paged(
        score.entries.filter { it.key !in known && it.value.first.posterPath != null }.sortedByDescending { it.value.second }.map { it.value.first },
        (from.size + PICK_BATCH - 1) / PICK_BATCH * 2,
    )
}

suspend fun Tmdb.newAtHome(region: String): List<TmdbItem> = discover(
    "movie",
    mapOf(
        "watch_region" to region, "with_watch_monetization_types" to "flatrate|rent|buy", "primary_release_date.gte" to day(-150), "primary_release_date.lte" to day(0),
        "vote_count.gte" to "20", "sort_by" to "popularity.desc",
    ),
).items

/** Movies premiering and new shows starting in the next month, soonest first. */
suspend fun Tmdb.comingSoon(region: String): List<TmdbItem> = coroutineScope {
    val m = async { discover("movie", mapOf("primary_release_date.gte" to day(0), "primary_release_date.lte" to day(30), "sort_by" to "popularity.desc", "region" to region)).items }
    val t = async { runCatching { discover("tv", mapOf("first_air_date.gte" to day(0), "first_air_date.lte" to day(30), "sort_by" to "popularity.desc", "with_original_language" to "en")).items }.getOrDefault(emptyList()) }
    (m.await().filter { it.known() }.take(15) + t.await().filter { it.known() }.take(10)).sortedBy { it.date ?: "" }
}
