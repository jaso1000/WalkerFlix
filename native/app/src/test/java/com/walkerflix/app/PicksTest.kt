package com.walkerflix.app

import com.walkerflix.app.data.ListItem
import com.walkerflix.app.data.Progress
import com.walkerflix.app.data.TmdbItem
import com.walkerflix.app.data.WatchState
import com.walkerflix.app.data.mixPicks
import com.walkerflix.app.data.pickSeeds
import com.walkerflix.app.data.pickSkip
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Top Picks is a mix of everything watched and listed, not more of the last thing. The web's: tests/unit/picks.ts. */
class PicksTest {
    private fun state(watched: IntRange, added: IntRange) = WatchState(
        added.map { ListItem(it, "movie", "L$it", addedAt = it.toLong()) },
        watched.associate { "movie:$it" to Progress(it, "movie", "W$it", updatedAt = it.toLong(), watched = true) },
    )
    private fun ids(w: WatchState, day: Long = 1) = pickSeeds(w, day).map { it.second }
    private val lots = state(1..60, 101..160)

    @Test fun lastOfBothAndSomeFromAnyTime() {
        val first = ids(lots).take(12)
        assertTrue("$first", first.containsAll(listOf(60, 59, 58, 160, 159, 158)))
        assertTrue("$first", first.count { it < 55 || it in 101..154 } >= 2)
    }
    @Test fun sameAllDay() { assertEquals(ids(lots), ids(lots)); assertNotEquals(ids(lots).take(12), ids(lots, 2).take(12)) }
    @Test fun everythingCountsOnce() { assertEquals(120, ids(lots).size); assertEquals(120, ids(lots).toSet().size); assertEquals(5, ids(state(1..5, 1..5)).size); assertTrue(ids(state(IntRange.EMPTY, IntRange.EMPTY)).isEmpty()) }

    /** Only what was finished counts, though what was started is never a pick either. */
    @Test fun startedDoesNotCount() {
        val w = state(1..2, 5..5).let { it.copy(progress = it.progress + mapOf(
            "movie:3" to Progress(3, "movie", "Half", updatedAt = 9),
            "tv:4:1:1" to Progress(4, "tv", "Show", season = 1, episode = 1, updatedAt = 8, watched = true),
            "tv:4:1:2" to Progress(4, "tv", "Show", season = 1, episode = 2, updatedAt = 10),
            "tv:6:1:1" to Progress(6, "tv", "Tried", season = 1, episode = 1, updatedAt = 11),
        )) }
        assertEquals(setOf(1, 2, 4, 5), ids(w).toSet()); assertEquals((1..6).toSet(), pickSkip(w).map { it.second }.toSet())
    }

    private fun film(id: Int, vararg genres: Int) = TmdbItem(id, "F$id", mediaType = "movie", posterPath = "/p.png", genreIds = genres.toList())
    private val cartoons = (1..20).map { film(it, 16, 10751, 35) }
    /** One animated film just watched, three from before, and six titles of other kinds. */
    @Test fun oneKindDoesNotFillTheRow() {
        val kinds = listOf(intArrayOf(28, 53), intArrayOf(18), intArrayOf(27, 53), intArrayOf(878, 28), intArrayOf(35, 10749), intArrayOf(80, 18))
        val row = mixPicks(listOf(cartoons, cartoons.reversed(), cartoons.drop(3), cartoons.drop(6)) + kinds.mapIndexed { k, g -> (1..20).map { film(1000 * (k + 1) + it, *g) } }, setOf("movie" to 1))
        fun animated(n: Int) = row.take(n).count { 16 in it.genreIds }
        assertTrue("${row.take(20).map { it.id }}", animated(6) in 1..2 && animated(20) <= 8)
        assertEquals(7, row.take(10).map { it.genreIds }.toSet().size)
        assertTrue(row.none { it.id == 1 }); assertEquals(139, row.size)
    }
    @Test fun twiceStillCounts() = assertEquals(2, mixPicks(listOf(listOf(film(1, 18), film(2, 18)), listOf(film(3, 18), film(2, 18))), emptySet())[0].id)
    @Test fun onlyCartoonsStillCartoons() = assertEquals(20, mixPicks(listOf(cartoons), emptySet()).size)
}
