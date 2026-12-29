package com.walkerflix.app

import com.walkerflix.app.data.ListItem
import com.walkerflix.app.data.Progress
import com.walkerflix.app.data.WatchState
import com.walkerflix.app.data.pickSeeds
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Top Picks is based on what was watched last and what was added to My List last. */
class PicksTest {
    private fun state(watched: IntRange, added: IntRange) = WatchState(
        added.map { ListItem(it, "movie", "L$it", addedAt = it.toLong()) },
        watched.associate { "movie:$it" to Progress(it, "movie", "W$it", updatedAt = it.toLong()) },
    )
    private fun ids(w: WatchState) = pickSeeds(w).take(10).map { it.second }

    @Test fun bothSidesCount() = assertEquals(listOf(20, 120, 19, 119, 18, 118, 17, 117, 16, 116), ids(state(1..20, 101..120)))
    @Test fun shortSideIsFilled() {
        assertEquals(listOf(2, 120, 1, 119, 118, 117, 116, 115, 114, 113), ids(state(1..2, 101..120)))
        assertEquals((20 downTo 11).toList(), ids(state(1..20, IntRange.EMPTY)))
        assertTrue(ids(state(IntRange.EMPTY, IntRange.EMPTY)).isEmpty())
    }
    @Test fun sameTitleOnce() = assertEquals(listOf(5, 4, 3, 2, 1), ids(state(1..5, 1..5)))
    @Test fun everythingCountsInTheEnd() = assertEquals(40, pickSeeds(state(1..20, 101..120)).size)
}
