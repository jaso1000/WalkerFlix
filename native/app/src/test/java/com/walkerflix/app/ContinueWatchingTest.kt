package com.walkerflix.app

import com.walkerflix.app.data.*
import org.junit.Assert.assertEquals
import org.junit.Test

/** What Continue Watching holds, and in which order. The web app follows the same rules. */
class ContinueWatchingTest {
    private val now = System.currentTimeMillis()
    private val hour = 3_600_000L
    private val day = 24 * hour
    private val rel = Release(service = "indexer1", title = "x", link = "x")
    private val shows = TitleInfo(now, last = EpisodeRef(3, 4), seasons = (1..3).map { SeasonSummary(it, 10) })
    private fun ep(id: Int, s: Int, e: Int, ago: Long, watched: Boolean = true, played: Boolean = true, at: Double = 0.0) =
        Progress(id, "tv", "Show $id", season = s, episode = e, updatedAt = now - ago, watched = watched, position = at, duration = 2000.0, release = if (played) rel else null)
    private fun film(id: Int, ago: Long) = Progress(id, "movie", "Film $id", updatedAt = now - ago, position = 900.0, duration = 6000.0, release = rel)
    private fun row(vararg p: Progress, hidden: Set<String> = emptySet()) =
        continueWatching(WatchState(progress = p.associateBy { it.key }), { shows }, hidden).map { if (it.type == "tv") "${it.tmdbId} S${it.season}E${it.episode}" + (if (it.position > 0) " part" else "") else "film ${it.tmdbId}" }

    @Test fun nextEpisodeComesFirst() = assertEquals(listOf("1 S1E3", "film 9", "2 S1E1 part"), row(film(9, hour), ep(2, 1, 1, day, watched = false, at = 500.0), ep(1, 1, 2, 1000)))
    @Test fun nextSeasonAfterTheLastEpisode() = assertEquals(listOf("1 S2E1"), row(ep(1, 1, 10, 1000)))
    @Test fun nothingUntilItAirs() = assertEquals(emptyList<String>(), row(ep(1, 3, 4, 1000)))
    @Test fun rewatchCarriesOnFromThere() = assertEquals(listOf("1 S1E3"), row(ep(1, 3, 4, 300 * day, played = false), ep(1, 1, 3, 400 * day, played = false), ep(1, 1, 2, 1000)))
    @Test fun rewatchKeepsYourPlace() = assertEquals(listOf("1 S1E3 part"), row(ep(1, 3, 4, 300 * day), ep(1, 1, 2, hour), ep(1, 1, 3, 1000, watched = false, at = 700.0)))
    @Test fun skippedEpisodePassesOverTheRecentOnes() = assertEquals(listOf("1 S1E6"), row(ep(1, 1, 5, 2 * day), ep(1, 1, 4, 1000)))
    @Test fun importedHistoryGoesFromTheFurthest() = assertEquals(listOf("1 S2E4"), row(ep(1, 2, 3, 5 * day, played = false), ep(1, 1, 1, day, played = false)))
    @Test fun oldLeftoverStaysOut() = assertEquals(listOf("1 S2E4"), row(ep(1, 2, 3, day, played = false), ep(1, 1, 1, 900 * day, watched = false, played = false, at = 300.0)))
    @Test fun finishingAnEarlierOneBeatsAnOlderStart() = assertEquals(listOf("1 S1E4 part"), row(ep(1, 1, 4, day, watched = false, at = 300.0), ep(1, 1, 3, 1000)))
    @Test fun droppedShowsStayAway() = assertEquals(emptyList<String>(), row(ep(1, 1, 2, 90 * day)))
    private fun play(vararg p: Progress) = nextEpisode(1, shows.seasons, p.associateBy { it.key }).let { "${it.label} S${it.season}E${it.episode}" }
    @Test fun titlePageAgrees() {
        assertEquals("Next S2E1", play(*(1..10).map { ep(1, 1, it, 1000L - it, played = false) }.toTypedArray())) // a season marked at once
        assertEquals("Next S1E8", play(ep(1, 1, 7, 300 * day), ep(1, 1, 3, 1000, played = false))) // an earlier one ticked later
        assertEquals("Next S1E3", play(ep(1, 3, 4, 300 * day), ep(1, 1, 2, 1000)))
        assertEquals("Play S1E1", play(ep(1, 3, 10, 1000)))
    }
    @Test fun airedSoFar() = assertEquals(listOf(10, 4, 0), listOf(2, 3, 4).map { airedIn(SeasonSummary(it, 10), shows.last) })
    @Test fun undatedEpisodes() {
        fun out(s: Int, e: Int, air: String?) = isOut(Episode(1, season = s, episode = e, airDate = air), shows.last, "2026-12-23")
        assertEquals("inside the run", true, out(2, 10, null)); assertEquals(true, out(3, 4, "")); assertEquals("a special", true, out(0, 1, null))
        assertEquals("not there yet", false, out(3, 5, null)); assertEquals(false, out(4, 1, null))
        assertEquals(true, out(3, 5, "2026-12-23")); assertEquals(false, out(3, 4, "2026-12-24"))
    }
    /** A show in My List that premiered [ago] days ago, with its latest episode, and what's been watched. */
    private fun fresh(ago: Long, last: EpisodeRef? = EpisodeRef(1, 2), hidden: Set<String> = emptySet(), addedAgo: Long = 100, vararg p: Progress): List<String> {
        val info = TitleInfo(now, last = last, first = "${java.time.LocalDate.now().minusDays(ago)}", ids = ExternalIds("tt7", 77), seasons = listOf(SeasonSummary(1, 8)))
        val s = WatchState(listOf(ListItem(5, "tv", "New one", addedAt = now - addedAgo * day), ListItem(6, "movie", "A film")), p.associateBy { it.key })
        return continueWatching(s, { if (it == 5) info else shows }, hidden).map { "${it.tmdbId} ${continueLabel(it)}" + if (it.tmdbId == 5 && it.position == 0.0) " ${it.imdbId} ${it.tvdbId}" else "" }
    }
    @Test fun aNewShowPopsUpWhenItPremieres() {
        val card = "5 New show · S1 E1 tt7 77"
        assertEquals(listOf(card), fresh(0)); assertEquals(listOf(card), fresh(29)); assertEquals("a month on", emptyList<String>(), fresh(32))
        assertEquals("not out yet", emptyList<String>(), fresh(-1, null)); assertEquals("removed", emptyList<String>(), fresh(1, hidden = setOf("5:1:1")))
        assertEquals("started", listOf("5 S1 E1 · 20m left"), fresh(1, p = arrayOf(ep(5, 1, 1, 1000, watched = false, at = 800.0))))
        assertEquals("in front of what's older", listOf(card, "1 Up next · S1 E3"), fresh(1, p = arrayOf(ep(1, 1, 2, 3 * day))))
        assertEquals("added just now", listOf(card, "1 Up next · S1 E3"), fresh(9, addedAgo = 0, p = arrayOf(ep(1, 1, 2, hour))))
    }
    @Test fun removedCardStaysAway() = assertEquals(emptyList<String>(), row(ep(1, 1, 2, 1000), hidden = setOf("1:1:3")))
}
