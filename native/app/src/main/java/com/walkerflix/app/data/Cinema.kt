package com.walkerflix.app.data

import java.time.LocalDate

/** Older than this with no digital date, TMDB is just missing one. */
private const val RECENT_DAYS = 270L

data class CinemaNotice(val title: String, val detail: String)

private val UNMADE = setOf("Rumored", "Planned", "In Production", "Post Production", "Pilot")

private fun unreleased(status: String?, date: LocalDate?, verb: String, none: String, today: LocalDate): CinemaNotice? = when {
    date != null && date > today -> CinemaNotice("Not out yet", "$verb ${longDate("$date")}")
    date == null && status in UNMADE -> CinemaNotice("Not out yet", none)
    else -> null
}

/** "In cinemas since 18 Dec 2026 (8 days)" */
private fun since(date: LocalDate, today: LocalDate): String {
    val days = today.toEpochDay() - date.toEpochDay()
    fun n(x: Long, what: String) = "$x $what${if (x == 1L) "" else "s"}"
    if (days == 0L) return "In cinemas from today"
    return "In cinemas since ${longDate("$date")} (${if (days < 14) n(days, "day") else if (days < 60) n(days / 7, "week") else n(days / 30, "month")})"
}

/**
 * Whether a movie or show can be watched at home yet, for the notice on its page. Same rules as
 * src/lib/cinema.ts - change both together.
 */
fun cinemaNotice(d: Detail, movie: Boolean, region: String, streaming: Boolean, today: LocalDate = LocalDate.now()): CinemaNotice? {
    if (streaming) return null
    if (!movie) return if (d.lastEpisode != null) null else unreleased(d.status, parseDay(d.firstAirDate), "Starts", "No start date yet", today)
    val dates = d.releaseDates ?: ReleaseDates()
    // 2/3 in theatres, 4 digital, 5 disc, 6 on TV; the first anywhere is when copies turn up.
    fun first(types: Set<Int>, country: String? = null) =
        dates.results.filter { country == null || it.country == country }.flatMap { it.dates }.filter { it.type in types }.mapNotNull { parseDay(it.date) }.minOrNull()
    val home = first(setOf(4, 5, 6))
    if (home != null && home <= today) return null
    val theatres = first(setOf(2, 3))
    if (home == null && theatres == null) return unreleased(d.status, parseDay(d.releaseDate), "Due", "No release date yet", today)
    val digital = home?.let { "Digital from ${longDate("$it")}" }
    if (theatres != null && theatres <= today) {
        if (home == null && theatres < today.minusDays(RECENT_DAYS)) return null
        val here = first(setOf(2, 3), region) ?: theatres
        val showing = if (here > today) "In cinemas here from ${longDate("$here")}" else since(here, today)
        return CinemaNotice("Only in theatres", "$showing · ${digital ?: "No digital release date yet"}")
    }
    val there = theatres?.let { first(setOf(2, 3), region) ?: it }
    return CinemaNotice("Not out yet", listOfNotNull(there?.let { "In theatres ${longDate("$it")}" }, digital).joinToString(" · "))
}

private val UNRATED = Regex("NR|UR|not rated|unrated", RegexOption.IGNORE_CASE)

/** A rating worth showing, or null. */
fun rated(s: String?): String? = s?.trim()?.takeIf { it.isNotEmpty() && it != "N/A" && !UNRATED.matches(it) }

/** The content rating to show (M, PG-13, TV-MA...): your region's, else the US one. The web app's is in src/lib/cinema.ts. */
fun contentRating(d: Detail, region: String): String? = listOf(region, "US").firstNotNullOfOrNull { c ->
    // A movie has one per release there, and some are left blank.
    val all = d.releaseDates?.results.orEmpty().filter { it.country == c }.flatMap { x -> x.dates.map { it.certificate } } + d.contentRatings?.results.orEmpty().filter { it.country == c }.map { it.rating }
    all.firstNotNullOfOrNull(::rated)
}
