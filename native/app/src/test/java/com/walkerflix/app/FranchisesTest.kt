package com.walkerflix.app

import com.walkerflix.app.data.*
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/** How far through a franchise you are, and what's next. The web app has the same rules in src/lib/franchises.ts. */
class FranchisesTest {
    private val body = json.parseToJsonElement(javaClass.getResource("/franchises.json")!!.readText().replace("SOON", "2027-12-16"))
    private val all = readFranchises(body) { true }
    private fun f(id: String) = all.first { it.id == id }
    private fun film(id: Int, at: Long = 1, watched: Boolean = true, position: Double = 0.0) = "movie:$id" to Progress(id, "movie", "x", position = position, duration = 6000.0, updatedAt = at, watched = watched)
    private fun ep(id: Int, s: Int, e: Int, at: Long = 1, watched: Boolean = true, position: Double = 0.0) = "tv:$id:$s:$e" to Progress(id, "tv", "x", season = s, episode = e, position = position, duration = 2400.0, updatedAt = at, watched = watched)
    private fun seen(vararg p: Pair<String, Progress>) = Seen(mapOf(*p))

    @Test fun money() = assertEquals(
        listOf(null, null, "US$850K", "US$1M", "US$1.5M", "US$180M", "US$855.3M", "US$1B", "US$1.35B", "US$2B"),
        listOf<Long>(0, 12, 850_000, 999_600, 1_500_000, 180_000_000, 855_301_806, 999_960_000, 1_349_926_083, 2_000_000_000).map { money(it) },
    )
    @Test fun collectionPages() = assertEquals(listOf(77, null, null), listOf("collection-77", "marvel", "collection-x").map { Franchises.collectionOf(it) })

    @Test fun startsAtTheStart() {
        val o = f("marvel").orders[0]
        assertEquals("Iron Man", upNext(o, seen())!!.item.name)
        assertEquals("0 of 61 watched", tally(o.items, seen()).text) // the ones still to come don't count
        assertEquals("Avengers: Secret Wars", comingNext(o, LocalDate.of(2026, 12, 24))!!.name)
        assertEquals("357 days", countdown(LocalDate.of(2027, 12, 16), LocalDate.of(2026, 12, 24)))
    }

    @Test fun nextIsTheFirstUnseen() {
        val o = f("marvel").orders[0]
        val n = upNext(o, seen(film(1726), film(10138, 5)))!!
        assertEquals("The Incredible Hulk", n.item.name); assertNull(n.from)
    }

    @Test fun midwayComesFirst() {
        // Part-way through a later one, and it's the last thing watched here.
        val o = f("marvel").orders[0]
        val n = upNext(o, seen(film(1726, 5), film(24428, 9, false, 1200.0)))!!
        assertEquals("The Avengers", n.item.name); assertEquals(1200.0, n.from!!.position, 0.0)
        assertEquals("The Incredible Hulk", upNext(o, seen(film(1726, 9), film(24428, 5, false, 1200.0)))!!.item.name)
    }

    @Test fun seasonsStandAlone() {
        val o = f("marvel").orders[0]
        val loki = o.items.filter { it.name == "Loki" }
        assertEquals(listOf("Season 1", "Season 2"), loki.map { it.part })
        val first = seen(*(1..6).map { ep(84958, 1, it) }.toTypedArray(), ep(84958, 2, 1))
        assertTrue(standing(loki[0], first).done)
        assertEquals(Standing(false, 1f / 6), standing(loki[1], first))
        val only = WatchOrder("x", "x", "", listOf(WatchChapter("x", loki)))
        assertEquals(2 to 2, upNext(only, first)!!.let { it.season to it.episode })
        assertEquals(1 to 4, upNext(only, seen(ep(84958, 1, 4, 9, false, 300.0)))!!.let { it.season to it.episode })
        assertEquals(1, only.titles.size)
    }

    @Test fun partOfASeason() {
        val o = f("arrowverse").orders[0]
        val flash = o.items.filter { it.name == "The Flash" && it.seasons == listOf(2) }
        assertEquals(listOf("S2 E1–8", "S2 E9–18", "S2 E19–23"), flash.map { it.part })
        val s = seen(*(1..10).map { ep(60735, 2, it) }.toTypedArray())
        assertEquals(listOf(Standing(true, 1f), Standing(false, 0.2f), Standing(false, 0f)), flash.map { standing(it, s) })
        fun next(i: FranchiseItem, at: Seen) = upNext(WatchOrder("x", "x", "", listOf(WatchChapter("x", listOf(i)))), at)!!.let { it.season to it.episode }
        assertEquals(2 to 11, next(flash[1], s)); assertEquals(2 to 19, next(flash[2], s))
        assertTrue(flash[1].has(9) && flash[1].has(18) && !flash[1].has(8) && !flash[1].has(19)); assertTrue(flash[2].has(30))
        assertEquals("S5 E1", o.items.last { it.name.endsWith("Tomorrow") && it.to == 1 }.part)
        // Nothing in the list shares a key with another: lists on screen need that.
        for (x in all) for (y in x.orders) for (c in y.chapters) assertEquals(c.items.size, c.items.map { it.id }.toSet().size)
    }

    @Test fun allDone() {
        val o = f("toy-story").orders[0]
        val s = seen(*o.items.map { film(it.title.id) }.toTypedArray())
        assertNull(upNext(o, s)); assertEquals("All 6 watched", tally(o.items, s).text)
    }

    @Test fun lines() {
        val items = f("marvel").orders[0].items
        assertEquals("In theatres", lineOf(items.first { it.name == "Avengers: Doomsday" }))
        assertEquals("16 Dec 2027", lineOf(items.first { it.name == "Avengers: Secret Wars" }))
        assertEquals("Season 2 · 2026", lineOf(items.last { it.name == "Daredevil: Born Again" }))
        assertEquals("2008–2012", yearsOf(f("marvel").orders[0].chapters[0].items))
    }

    @Test fun kidsOnlySeeWhatSuits() {
        val kids = readFranchises(body) { it.certs["US"] == listOf("PG") }
        assertEquals(listOf("toy-story"), kids.filter { !it.locked }.map { it.id })
        assertEquals(all.size, kids.size); assertTrue(all.none { it.locked })
        // Horror isn't shown at all, wherever it's filed.
        val scary = json.parseToJsonElement(body.toString().replace("\"id\":\"bond\"", "\"id\":\"alien-predator\"").replaceFirst("\"shelf\":\"Superheroes\"", "\"shelf\":\"Horror\""))
        assertEquals(all.size, readFranchises(scary) { true }.size)
        assertEquals(all.size - 2, readFranchises(scary) { it.certs["US"] == listOf("PG") }.size)
        val some = readFranchises(body) { it.title != "Iron Man" }.first { it.id == "marvel" }.orders[0]
        assertEquals("Iron Man", some.chapters[0].all[0].name); assertTrue(some.chapters[0].all[0].locked)
        assertTrue(some.items.none { it.locked } && some.titles.none { it.title == "Iron Man" })
        assertEquals("The Incredible Hulk", upNext(some, seen())!!.item.name)
    }
}
