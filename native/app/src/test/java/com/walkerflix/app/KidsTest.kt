package com.walkerflix.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.walkerflix.app.data.*
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What kids profiles may see. The web app has the same rules in src/lib/contentRating.ts. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class KidsTest {
    private var region = "AU"
    private val kids by lazy { KidsFilter(DiskCache(ApplicationProvider.getApplicationContext<Context>())) { region } }
    private fun sees(level: String?, vararg certs: Pair<String, List<String>>, family: Boolean = false) = kids.apply { setLevel(level) }.suits(mapOf(*certs), family)

    @Test fun yourOwnRegionsRatingCounts() {
        val avengers = arrayOf("US" to listOf("PG-13", "PG-13"), "AU" to listOf("M"))
        for (l in KIDS_LEVELS) assertFalse(l.id, sees(l.id, *avengers))
        assertTrue(sees(null, *avengers))
        assertFalse(sees("older", "US" to listOf("TV-PG"), "AU" to listOf("M")))
        assertFalse(sees("teens", "AU" to listOf("MA 15+")))
        assertTrue(sees("older", "US" to listOf("PG-13"), "AU" to listOf("PG")))
        region = "US"
        assertTrue(sees("preteens", *avengers)); assertFalse(sees("older", *avengers))
    }

    @Test fun withoutOne() {
        assertFalse(sees("preteens", "US" to listOf("PG-13"), "NZ" to listOf("M"))) // much the same as Australia's
        assertTrue(sees("preteens", "US" to listOf("PG-13")))
        assertFalse(sees("teens")); assertTrue(sees("little", family = true)) // not rated anywhere
        assertFalse(sees("teens", "AU" to listOf("PG", "M"))) // rated twice: the stricter
    }

    @Test fun regionComesFromTheTimeZone() {
        assertEquals("AU", homeRegion("Australia/Sydney")); assertEquals("NZ", homeRegion("Pacific/Auckland")); assertEquals("US", homeRegion("America/New_York"))
        assertTrue(homeRegion("Etc/UTC").length == 2)
    }
}
