package com.walkerflix.app

import com.walkerflix.app.data.Credit
import com.walkerflix.app.data.Role
import com.walkerflix.app.ui.tvPeople
import org.junit.Assert.assertEquals
import org.junit.Test

/** The TV's row of cast and crew. */
class PeopleTest {
    private fun who(id: Int, part: String? = null) = Credit(id, "Person $id", character = part)

    @Test fun castFirstThenDirectorsThenWriters() {
        val row = tvPeople(listOf(who(1, "Skipper"), who(2, "Mate")), listOf(who(3), who(2)), listOf(who(4), who(3)))
        assertEquals(listOf(1 to "Skipper", 2 to "Mate · Director", 3 to "Director · Writer", 4 to "Writer"), row.map { it.first.id to it.second })
    }

    @Test fun aShowWithManyOfEachStillHasItsCast() {
        val row = tvPeople((1..40).map { Credit(it, roles = listOf(Role("Part $it"))) }, (100..140).map { who(it) }, (200..240).map { who(it) })
        assertEquals((1..20) + (100..104) + (200..204), row.map { it.first.id })
    }

    @Test fun noCast() = assertEquals(listOf("Director"), tvPeople(emptyList(), listOf(who(1)), emptyList()).map { it.second })
}
