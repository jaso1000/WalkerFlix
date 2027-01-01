package com.walkerflix.app

import com.walkerflix.app.data.PersonCredit
import com.walkerflix.app.data.knownFor
import org.junit.Assert.assertEquals
import org.junit.Test

/** The same as tests/unit/known-for.ts. */
class KnownForTest {
    private val cast = listOf(
        PersonCredit(1, title = "Little short", character = "Man", voteAverage = 10.0, voteCount = 2),
        PersonCredit(2, title = "Big film", character = "Hero", voteAverage = 7.1, voteCount = 9000, order = 0),
        PersonCredit(3, "tv", name = "Late show", character = "Self - Guest", voteCount = 20_000, popularity = 900.0, episodeCount = 9, genreIds = listOf(10767)),
        PersonCredit(4, "tv", name = "Cartoon", character = "Voice", voteCount = 9500, episodeCount = 1),
        PersonCredit(5, "tv", name = "Own series", character = "Lead", voteCount = 4000, episodeCount = 60),
        PersonCredit(6, title = "Small part", character = "Waiter", voteCount = 10_000, order = 40),
    )
    private val crew = listOf(
        PersonCredit(2, title = "Big film", job = "Producer", department = "Production", voteCount = 9000),
        PersonCredit(7, title = "Directed it", job = "Director", department = "Directing", voteCount = 8000),
    )

    @Test fun anActor() {
        val l = knownFor(cast, crew, "Acting")
        assertEquals(listOf(2, 5, 6, 7, 4, 3, 1), l.map { it.id })
        assertEquals("Hero", l.first().character)
    }

    @Test fun aDirector() = assertEquals(7, knownFor(cast, crew, "Directing").first().id)
    @Test fun nothing() = assertEquals(0, knownFor(emptyList(), emptyList(), null).size)
}
