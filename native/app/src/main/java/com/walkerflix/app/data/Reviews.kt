package com.walkerflix.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// What people wrote about a title on TMDB. The web app's is in src/lib/ratings.ts.

@Serializable
data class TmdbAuthor(val name: String? = null, @SerialName("avatar_path") val avatar: String? = null, val rating: Double? = null)
@Serializable
data class TmdbReview(val id: String, val author: String? = null, val content: String? = null, @SerialName("created_at") val created: String? = null, @SerialName("author_details") val details: TmdbAuthor? = null)
@Serializable
data class TmdbReviews(val results: List<TmdbReview> = emptyList())

data class Review(val id: String, val who: String, /** A picture on TMDB. */ val face: String?, /** Out of 10. */ val score: Int?, val date: String?, val text: String)

private val OWN_PICTURE = Regex("^/[\\w-]+\\.(jpe?g|png)$")

/** The newest first. */
fun readReviews(all: TmdbReviews): List<Review> = all.results.map { r ->
    val a = r.details
    Review(
        r.id, a?.name?.trim()?.ifEmpty { null } ?: r.author?.ifEmpty { null } ?: "Someone",
        // Some are addresses on other sites, which would be told who's looking.
        a?.avatar?.takeIf { OWN_PICTURE.matches(it) }, a?.rating?.toInt()?.takeIf { it > 0 }, r.created?.take(10), plainWords(r.content.orEmpty()),
    )
}.filter { it.text.isNotEmpty() }.sortedByDescending { it.date.orEmpty() }

private val WORDS = listOf(
    Regex("\r") to "",
    Regex("<br\\s*/?>", RegexOption.IGNORE_CASE) to "\n",
    Regex("</?(?:em|strong|b|i|u|s|p|div|span|a|h\\d|ul|ol|li|blockquote|hr|code)\\b[^<>]*>", RegexOption.IGNORE_CASE) to "",
    Regex("!?\\[([^\\]\\[]*)\\]\\([^()\\s]*\\)") to "$1",
    Regex("(\\*\\*|__|~~|`)") to "",
    Regex("(^|[\\s(])[*_]([^*_\n]+)[*_](?=[\\s).,!?:;]|$)", RegexOption.MULTILINE) to "$1$2",
    Regex("^ {0,3}(#{1,6}|>) ?", RegexOption.MULTILINE) to "",
    Regex("&quot;") to "\"", Regex("&#39;") to "’", Regex("&amp;") to "&",
    Regex("\n{3,}") to "\n\n",
)
/** They're typed with Markdown and bits of HTML: just the words. */
fun plainWords(s: String): String = WORDS.fold(s) { a, (find, put) -> find.replace(a, put) }.trim()

/** In pieces a remote can step through: a paragraph each, a long one cut after a sentence. */
fun inPieces(text: String, most: Int = 380): List<String> = text.split("\n").map { it.trim() }.filter { it.isNotEmpty() }.flatMap { p ->
    val out = mutableListOf<String>()
    var left = p
    while (left.length > most) {
        val cut = left.lastIndexOfAny(listOf(". ", "! ", "? "), most).let { if (it > 80) it + 1 else left.lastIndexOf(' ', most).let { s -> if (s > 0) s else most } }
        out += left.take(cut).trim(); left = left.drop(cut).trim()
    }
    out + left
}.filter { it.isNotEmpty() }
