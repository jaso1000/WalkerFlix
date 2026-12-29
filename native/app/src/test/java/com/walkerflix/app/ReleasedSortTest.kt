package com.walkerflix.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.walkerflix.app.data.*
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.time.LocalDate

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ReleasedSortTest {
    /** On the day, TMDB can still have the first episode as the next one, with none before it. */
    @Test fun aPremiereCountsOnTheDay() {
        val first = EpisodeRef(1, 1, "2026-12-25", "One"); val second = EpisodeRef(1, 2, "2027-01-03"); val old = EpisodeRef(1, 7, "2026-12-18")
        assertEquals(first to "", latestOut(Detail(1, nextEpisode = first), "2026-12-25"))
        assertEquals(null to "2026-12-25", latestOut(Detail(1, nextEpisode = first), "2026-12-24"))
        assertEquals(first to "2027-01-03", latestOut(Detail(1, lastEpisode = first, nextEpisode = second), "2026-12-26"))
        assertEquals(old to "", latestOut(Detail(1, lastEpisode = old), "2026-12-26"))
    }

    @Test fun newestReleaseFirst() {
        val disk = DiskCache(ApplicationProvider.getApplicationContext<Context>())
        val today = LocalDate.now()
        File(disk.dir, "titles.json").writeText("""{
            "movie:1":{"at":1,"date":"2020-05-01","out":true}, "movie:2":{"at":1,"date":"${today.minusDays(2)}","out":true},
            "movie:3":{"at":1,"date":"${today.plusDays(20)}","out":false}, "movie:4":{"at":1,"out":false}, "movie:5":{"at":1,"out":true},
            "tv:2":{"at":1,"date":"${today.minusDays(1)}","out":true}}""")
        val lib = Library(Tmdb(Api(Session(ApplicationProvider.getApplicationContext())), { "default" }, KidsFilter(disk) { "AU" }, disk), disk) { "AU" }
        fun on(id: Int, year: String?, type: String = "movie") = lib.releasedOn(ListItem(id, type, "T$id", year = year))
        // 3 is still to come and 4 is only in cinemas: last. 5 and 6 (not looked up yet) go by their year.
        val order = listOf(3 to "2026", 6 to "2020", 1 to "2019", 5 to "2021", 4 to "2026", 2 to "1999").sortedByDescending { (id, y) -> on(id, y) }.map { it.first }
        assertEquals(listOf(2, 5, 1, 6), order.take(4))
        assertEquals("${today.minusDays(1)}", on(2, "2008", "tv"))
        assertEquals("", on(3, "2026")); assertEquals("", on(4, "2026")); assertEquals("", on(7, null))
    }
}
