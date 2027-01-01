package com.walkerflix.app.data

// What a person's page opens on: what they're best known for first. The same as src/lib/knownFor.ts.

/** Talk shows and the news. */
private val CHAT = setOf(10767, 10763)
private val AS_SELF = Regex("""^(self|himself|herself|themselves)\b|archive footage|uncredited""", RegexOption.IGNORE_CASE)

/** How much a title says about them: how many people have rated it, less for a visit or a small part. */
private fun weight(c: PersonCredit, department: String?): Double {
    val mine = if (c.job == null) department == null || department == "Acting" else c.department == department
    val votes = (c.voteCount ?: 0) * if (mine) 1.0 else 0.2
    return votes * when {
        c.genreIds.any { it in CHAT } || AS_SELF.containsMatchIn(c.character ?: "") -> 0.02
        c.mediaType == "tv" && (c.episodeCount ?: 9) <= 2 -> 0.1
        (c.order ?: 0) > 15 -> 0.3
        else -> 1.0
    }
}

/** Each title once, as what they did most on it. */
internal fun knownFor(cast: List<PersonCredit>, crew: List<PersonCredit>, department: String?): List<PersonCredit> =
    (cast + crew).groupBy { "${it.mediaType}:${it.id}" }.values
        .map { same -> same.map { it to weight(it, department) }.maxBy { it.second } }
        .sortedWith(compareByDescending<Pair<PersonCredit, Double>> { it.second }.thenByDescending { it.first.popularity ?: 0.0 })
        .map { it.first }
