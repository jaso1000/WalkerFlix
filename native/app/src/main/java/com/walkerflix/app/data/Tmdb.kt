package com.walkerflix.app.data

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import java.util.concurrent.ConcurrentHashMap

/** TMDB image sizes picked for how big they're drawn (like Wholphin asking Jellyfin for the layout size). */
object Img {
    private const val BASE = "https://image.tmdb.org/t/p"
    fun poster(p: String?) = p?.let { "$BASE/w342$it" }
    fun posterLarge(p: String?) = p?.let { "$BASE/w780$it" }
    fun still(p: String?) = p?.let { "$BASE/w300$it" }
    fun backdrop(p: String?) = p?.let { "$BASE/w1280$it" }
    /** Some logos are SVGs, which Android can't draw. TMDB has a PNG of each under the same name. */
    private fun png(p: String) = p.removeSuffix(".svg").let { if (it == p) p else "$it.png" }
    fun wide(p: String?) = p?.let { "$BASE/w780$it" }
    fun logo(p: String?) = p?.let { "$BASE/w500${png(it)}" }
    fun face(p: String?) = p?.let { "$BASE/w185$it" }
    fun badge(p: String?) = p?.let { "$BASE/w185${png(it)}" }
    /** Posters stored in watch state are full URLs already (or TMDB paths). */
    fun any(p: String?) = when {
        p == null -> null
        p.startsWith("http") -> p
        else -> poster(p)
    }
    /** The same picture in the size kept for big ones, if it's TMDB's. */
    fun larger(url: String) = url.replace("$BASE/w342/", "$BASE/w780/")
}

fun <T> interleave(a: List<T>, b: List<T>): List<T> = buildList {
    for (i in 0 until maxOf(a.size, b.size)) {
        a.getOrNull(i)?.let { add(it) }
        b.getOrNull(i)?.let { add(it) }
    }
}

@Serializable
private data class ProviderList(val results: List<Provider> = emptyList())

@Serializable
private data class GenreList(val genres: List<Genre> = emptyList())

@Serializable
private data class RegionRow(@SerialName("iso_3166_1") val code: String, @SerialName("english_name") val name: String = "")

@Serializable
private data class RegionList(val results: List<RegionRow> = emptyList())

@Serializable
private data class LanguageRow(@SerialName("iso_639_1") val code: String, @SerialName("english_name") val name: String = "")

@Serializable
private data class Company(val id: Int, val name: String = "", @SerialName("logo_path") val logoPath: String? = null, @SerialName("profile_path") val profilePath: String? = null)

@Serializable
private data class CompanyList(val results: List<Company> = emptyList())

@Serializable
private data class PersonCredits(val cast: List<PersonCredit> = emptyList(), val crew: List<PersonCredit> = emptyList())

/** Someone a search found. `knownFor` is a title or two they're in, to tell them apart. */
class FoundPerson(val id: Int, val name: String, val profilePath: String?, val knownFor: String)

/** `peopleFirst`: the best match is a person, so they go above the titles. */
class Found(val titles: List<TmdbItem>, val people: List<FoundPerson>, val peopleFirst: Boolean)

/**
 * Home's Genres row, the same as src/lib/homeGenres.ts. TMDB numbers films' and shows' genres
 * separately, and some are only one or the other: those open on just that side.
 */
class HomeGenre(val name: String, val movie: Int?, val tv: Int?) {
    val media get() = if (tv == null) "movie" else if (movie == null) "tv" else "all"
    val filters get() = Filters(movieGenres = listOfNotNull(movie?.let { Named(it, name) }), tvGenres = listOfNotNull(tv?.let { Named(it, name) }))
}

val HOME_GENRES = listOf(
    HomeGenre("Action", 28, 10759),
    HomeGenre("Adventure", 12, 10759),
    HomeGenre("Animation", 16, 16),
    HomeGenre("Comedy", 35, 35),
    HomeGenre("Crime", 80, 80),
    HomeGenre("Documentary", 99, 99),
    HomeGenre("Drama", 18, 18),
    HomeGenre("Family", 10751, 10751),
    HomeGenre("Fantasy", 14, 10765),
    HomeGenre("History", 36, null),
    HomeGenre("Horror", 27, null),
    HomeGenre("Kids", null, 10762),
    HomeGenre("Music", 10402, null),
    HomeGenre("Mystery", 9648, 9648),
    HomeGenre("Reality", null, 10764),
    HomeGenre("Romance", 10749, null),
    HomeGenre("Sci-Fi", 878, 10765),
    HomeGenre("Thriller", 53, null),
    HomeGenre("War", 10752, 10768),
    HomeGenre("Western", 37, 37),
)

/** Studios for Home's Studios row (TMDB has no "all studios" list) - the same set as src/api/tmdb.ts. */
private val STUDIOS = listOf(
    2 to "Walt Disney Pictures", 3 to "Pixar", 420 to "Marvel Studios", 1 to "Lucasfilm", 174 to "Warner Bros. Pictures", 12 to "New Line Cinema",
    33 to "Universal Pictures", 521 to "DreamWorks Animation", 4 to "Paramount Pictures", 5 to "Columbia Pictures", 25 to "20th Century Studios",
    923 to "Legendary Pictures", 3172 to "Blumhouse Productions", 41077 to "A24",
)

/**
 * TMDB through the server's proxy (the API key stays on the server). Decoded results are cached in
 * memory (a limited number, for an hour), so going back to a page or the hero revisiting a title
 * costs nothing. Kids profiles: lists are filtered by certificate and titles over the limit refuse
 * to open, as in src/api/tmdb.ts.
 */
class Tmdb(private val api: Api, private val servicesProfile: () -> String, private val kids: KidsFilter, private val disk: DiskCache) {
    private class Hit(val at: Long, val value: Any)
    private val cache = android.util.LruCache<String, Hit>(160)

    fun clear() = cache.evictAll()

    private fun hit(key: String): Any? = cache.get(key)?.takeIf { System.currentTimeMillis() - it.at < 3_600_000 }?.value

    @Suppress("UNCHECKED_CAST")
    private suspend fun <T : Any> cached(key: String, load: suspend () -> T): T =
        hit(key) as T? ?: load().also { cache.put(key, Hit(System.currentTimeMillis(), it)) }

    suspend fun raw(path: String, params: Map<String, String> = emptyMap()): JsonElement =
        api.raw("POST", "/api/proxy/${servicesProfile()}/tmdb", buildJsonObject {
            put("path", path)
            put("method", "GET")
            putJsonObject("params") { params.forEach { (k, v) -> put(k, v) } }
        })

    /** One page of titles. */
    suspend fun page(path: String, params: Map<String, String> = emptyMap(), type: String? = null, page: Int = 1): Paged {
        val limit = kids.maxAge
        val q = params.toMutableMap()
        if (page > 1) q["page"] = page.toString()
        if (limit != null && path == "/discover/movie" && "certification" !in q && "certification.lte" !in q) {
            q["certification_country"] = "US"
            q["certification.lte"] = if (limit >= 13) "PG-13" else if (limit >= 9) "PG" else "G"
        }
        return cached("${kids.rule}|$path|${q.toSortedMap()}") {
            val r = json.decodeFromJsonElement<TmdbPage>(raw(path, q))
            val items = r.results.map { if (it.mediaType == null && type != null) it.copy(mediaType = type) else it }.filter { it.mediaType != "person" }
            Paged(kids.filter(items, this).distinctBy { "${it.typeOr("movie")}:${it.id}" }, r.totalPages.coerceAtMost(500))
        }
    }

    suspend fun search(q: String) = searchAll(q).titles

    /** Titles, and the people in them. The same as searchAll in src/api/tmdb.ts. */
    suspend fun searchAll(q: String): Found = cached("${kids.rule}|search|$q") {
        val all = json.decodeFromJsonElement<TmdbPage>(raw("/search/multi", mapOf("query" to q))).results
        val (who, what) = all.partition { it.mediaType == "person" }
        // Someone with no photo is nearly always the wrong one, unless it's their very name.
        val people = who.filter { it.label.isNotEmpty() && (it.profilePath != null || it.label.equals(q, true)) }.take(10)
            .map { it to kids.filter(it.knownFor, this) }
            // A kids profile only finds people known for something it can watch.
            .filter { (_, known) -> kids.maxAge == null || known.isNotEmpty() }
            .map { (p, known) -> FoundPerson(p.id, p.label, p.profilePath, known.map { it.label }.filter { it.isNotEmpty() }.take(2).joinToString(", ")) }
        Found(kids.filter(what, this).distinctBy { "${it.typeOr("movie")}:${it.id}" }, people, people.isNotEmpty() && all[0].mediaType == "person" && people[0].id == all[0].id)
    }
    suspend fun recommendations(type: String, id: Int, page: Int = 1) = page("/$type/$id/recommendations", type = type, page = page).items
    suspend fun discover(type: String, params: Map<String, String>, page: Int = 1) = page("/discover/$type", params, type, page)

    /**
     * A title. `full` adds cast, release dates, keywords and streaming services for its page; the
     * lighter one (hero, player, library sweeps) is quick.
     */
    suspend fun detail(type: String, id: Int, full: Boolean = false): Detail {
        if (kids.unlisted(type, id)) throw ApiError("This isn’t on your list. Ask a grown-up to add it.")
        val d = cached("detail|$full|$type|$id") {
            val extra = when {
                !full -> "images,external_ids," + if (type == "movie") "release_dates" else "content_ratings" // for the content rating
                type == "movie" -> "images,external_ids,release_dates,credits,keywords,watch/providers"
                else -> "images,external_ids,aggregate_credits,keywords,content_ratings,watch/providers"
            }
            json.decodeFromJsonElement<Detail>(raw("/$type/$id", mapOf("append_to_response" to extra, "include_image_language" to "en,null")))
                .let { x -> x.copy(images = x.images?.copy(posters = emptyList(), backdrops = x.images.backdrops.filter { it.lang == "en" }.take(1))) }
        }
        if (!kids.allowed(type, id, d.genres.map { it.id }, this)) throw ApiError("This isn’t available on a kids profile.")
        return d
    }

    /** What's already in memory, so a page can draw at once. Never for kids profiles (checked first). */
    fun peek(type: String, id: Int): Detail? = if (kids.maxAge != null) null else (hit("detail|true|$type|$id") ?: hit("detail|false|$type|$id")) as Detail?

    /** Not cached here: the library keeps its own small copy of what it needs. */
    suspend fun libraryInfo(type: String, id: Int): Detail =
        json.decodeFromJsonElement(raw("/$type/$id", mapOf("append_to_response" to if (type == "movie") "release_dates,watch/providers" else "external_ids")))

    suspend fun season(id: Int, season: Int): SeasonDetail = cached("season|$id|$season") { json.decodeFromJsonElement(raw("/tv/$id/season/$season")) }

    suspend fun posters(type: String, id: Int): List<String> = cached("posters|$type|$id") {
        json.decodeFromJsonElement<Images>(raw("/$type/$id/images", mapOf("include_image_language" to "en,null"))).let { it.posters + it.profiles }.map { it.path }
    }

    // ---- People ----
    suspend fun person(id: Int): Person = cached("person|$id") { json.decodeFromJsonElement(raw("/person/$id")) }

    /** Everything they've worked on: what they're best known for first. */
    suspend fun filmography(id: Int): List<PersonCredit> = cached("${kids.rule}|credits|$id") {
        val c = json.decodeFromJsonElement<PersonCredits>(raw("/person/$id/combined_credits"))
        val all = knownFor(c.cast, c.crew, person(id).department)
        if (kids.maxAge == null) all
        else kids.filter(all.map { TmdbItem(it.id, mediaType = it.mediaType, genreIds = it.genreIds) }, this).map { "${it.mediaType}:${it.id}" }.toSet()
            .let { ok -> all.filter { "${it.mediaType}:${it.id}" in ok } }
    }

    // ---- Filters ----
    suspend fun genres(type: String): List<Named> = cached("genres|$type") { json.decodeFromJsonElement<GenreList>(raw("/genre/$type/list")).genres.map { Named(it.id, it.name) } }
    suspend fun findKeywords(q: String): List<Named> = companies("/search/keyword", q)
    suspend fun findStudios(q: String): List<Named> = companies("/search/company", q)
    suspend fun findPeople(q: String): List<Named> = companies("/search/person", q)
    private suspend fun companies(path: String, q: String) =
        json.decodeFromJsonElement<CompanyList>(raw(path, mapOf("query" to q))).results.map { Named(it.id, it.name, image = it.logoPath ?: it.profilePath) }

    suspend fun languages(): List<Named> = cached("languages") {
        json.decodeFromJsonElement<List<LanguageRow>>(raw("/configuration/languages")).filter { it.name.isNotEmpty() }.sortedBy { it.name }.mapIndexed { i, l -> Named(i, l.name, l.code) }
    }
    suspend fun regions(): List<Named> = cached("regions") {
        json.decodeFromJsonElement<RegionList>(raw("/watch/providers/regions")).results.sortedBy { it.name }.mapIndexed { i, r -> Named(i, r.name, r.code) }
    }

    /** US certificates, lowest first ("G" ... "NC-17"). */
    suspend fun movieCertificates(): List<String> = cached("certs") {
        val us = raw("/certification/movie/list").jsonObject["certifications"]?.jsonObject?.get("US")?.jsonArray ?: JsonArray(emptyList())
        us.map { it.jsonObject }.sortedBy { it["order"]?.jsonPrimitive?.contentOrNull?.toIntOrNull() ?: 0 }.mapNotNull { it["certification"]?.jsonPrimitive?.contentOrNull }
    }

    /** What an age rating means, in the words of whoever gives it. */
    suspend fun ageMeaning(type: String, age: String, region: String): String {
        val all = cached("ages|$type") { raw("/certification/$type/list").jsonObject["certifications"]!!.jsonObject }
        return listOf(region, "US").firstNotNullOfOrNull { c ->
            (all[c] as? JsonArray)?.map { it.jsonObject }?.find { it["certification"]?.jsonPrimitive?.contentOrNull == age }?.get("meaning")?.jsonPrimitive?.contentOrNull?.ifEmpty { null }
        }.orEmpty()
    }

    suspend fun reviews(type: String, id: Int): List<Review> = cached("reviews|$type|$id") { readReviews(json.decodeFromJsonElement(raw("/$type/$id/reviews"))) }

    /** Streaming services in a region. `type` null merges movies and shows. */
    suspend fun providers(type: String?, region: String): List<Named> {
        if (type == null) return (providers("movie", region) + providers("tv", region)).distinctBy { it.id }
        return cached("providers|$type|$region") {
            json.decodeFromJsonElement<ProviderList>(raw("/watch/providers/$type", mapOf("watch_region" to region))).results.map { Named(it.id, it.name, image = it.logoPath) }
        }
    }

    /** Studios and their logos, looked up once and kept on the device. */
    suspend fun studios(): List<Named> {
        disk.read<List<Genre>>("studios2")?.takeIf { it.size == STUDIOS.size }?.let { saved ->
            // `name` holds "Name|/logo.png" to keep this one small file simple.
            return saved.map { Named(it.id, it.name.substringBefore('|'), image = it.name.substringAfter('|', "").ifEmpty { null }) }
        }
        val found = coroutineScope {
            STUDIOS.map { (id, _) -> async { runCatching { json.decodeFromJsonElement<Company>(raw("/company/$id")) }.getOrNull() } }.awaitAll()
        }
        val list = STUDIOS.zip(found) { (id, name), c -> Named(id, name, image = c?.logoPath) }
        // One that couldn't be looked up is tried again next time.
        if (null !in found) disk.write("studios2") { list.map { Genre(it.id, "${it.name}|${it.image ?: ""}") } }
        return list
    }

    /** Certificates by country, for the kids filter. */
    suspend fun certificates(type: String, id: Int): Map<String, List<String>> {
        val out = mutableMapOf<String, MutableList<String>>()
        fun add(country: String, cert: JsonElement?) {
            (cert as? JsonPrimitive)?.takeIf { it !is JsonNull }?.contentOrNull?.takeIf { it.isNotBlank() }?.let { out.getOrPut(country) { mutableListOf() }.add(it) }
        }
        val path = if (type == "movie") "/movie/$id/release_dates" else "/tv/$id/content_ratings"
        raw(path).jsonObject["results"]?.jsonArray?.forEach { c ->
            val o = c.jsonObject
            val country = o["iso_3166_1"]?.jsonPrimitive?.contentOrNull ?: return@forEach
            if (type == "movie") (o["release_dates"] as? JsonArray)?.forEach { add(country, it.jsonObject["certification"]) } else add(country, o["rating"])
        }
        return out
    }
}

data class KidsLevel(val id: String, val label: String, val detail: String, val maxAge: Int)

val KIDS_LEVELS = listOf(
    KidsLevel("little", "Little kids", "G, TV-Y, TV-G", 6),
    KidsLevel("older", "Older kids", "Up to PG, TV-Y7, TV-PG", 9),
    KidsLevel("preteens", "Pre-teens", "Up to PG-13, no M or TV-14", 13),
    KidsLevel("teens", "Teens", "Up to PG-13, TV-14, no M", 14),
)

/** Kids profiles: hides titles rated above the profile's level (the same table as src/lib/contentRating.ts). */
class KidsFilter(private val disk: DiskCache, private val region: () -> String) {
    @Volatile var maxAge: Int? = null
        private set
    /** What lists are filtered by, for keeping them apart. */
    val rule get() = maxAge?.let { "$it${region()}${only?.invoke()?.hashCode() ?: ""}/${hidden().hashCode()}/${lets().hashCode()}" }
    /** For a profile that only gets its My List: what's on it, as "tv:1". */
    @Volatile private var only: (() -> Set<String>)? = null
    fun unlisted(type: String, id: Int) = only?.let { "$type:$id" !in it() } == true
    /** Titles hidden from this profile one by one, as "tv:1". */
    @Volatile private var hidden: () -> Set<String> = { emptySet() }
    fun hides(type: String, id: Int) = maxAge != null && "$type:$id" in hidden()
    /** Titles a grown-up let this profile have although they're rated above it, the same way. */
    @Volatile private var lets: () -> Set<String> = { emptySet() }
    fun letsThrough(type: String, id: Int) = "$type:$id" in lets()
    // "AU:movie:123" -> age, kept on the device. -1 = no rating found: one may be added, so that's only for now.
    private val ages: ConcurrentHashMap<String, Int> by lazy { ConcurrentHashMap(disk.read<Map<String, Int>>("ages2").orEmpty().filterValues { it >= 0 }) }

    companion object {
        private val AGES = mapOf(
            "US" to mapOf("G" to 0, "TV-Y" to 0, "TV-G" to 0, "TV-Y7" to 7, "TV-Y7-FV" to 7, "PG" to 8, "TV-PG" to 8, "PG-13" to 13, "TV-14" to 14, "R" to 17, "TV-MA" to 17, "NC-17" to 18),
            "GB" to mapOf("U" to 0, "UC" to 0, "PG" to 8, "12A" to 12, "12" to 12, "15" to 15, "18" to 18, "R18" to 18),
            "AU" to mapOf("P" to 0, "C" to 0, "G" to 0, "PG" to 8, "M" to 15, "MA15+" to 15, "AV15+" to 15, "R18+" to 18, "X18+" to 18),
            "NZ" to mapOf("G" to 0, "PG" to 8, "PGR" to 8, "M" to 15, "R13" to 13, "RP13" to 13, "R15" to 15, "R16" to 16, "RP16" to 16, "AO" to 16, "R18" to 18, "RP18" to 18, "R" to 18),
        )
        private val KID_GENRES = setOf(16, 10751, 10762) // Animation, Family, Kids
    }

    fun setLevel(level: String?, list: (() -> Set<String>)? = null, over: () -> Set<String> = { emptySet() }, not: () -> Set<String> = { emptySet() }) {
        lets = over
        hidden = not
        only = list.takeIf { level != null }
        maxAge = level?.let { l -> KIDS_LEVELS.find { it.id == l }?.maxAge ?: 6 }
    }

    private fun ageOf(certs: Map<String, List<String>>): Int {
        // Your own region's rating counts first (M in Australia is often PG-13 in the US), then its
        // neighbour's (M means much the same in both), then the most complete.
        val home = region()
        for (c in listOfNotNull(home, if (home == "AU") "NZ" else if (home == "NZ") "AU" else null, "US", "GB", "AU", "NZ")) {
            val found = certs[c].orEmpty().mapNotNull { AGES[c]?.get(it.replace(Regex("\\s+"), "").uppercase()) }
            if (found.isNotEmpty()) return if (c == home) found.max() else found.first() // rated twice at home: the stricter one
        }
        return -1
    }

    /** For titles whose certificates are already here (Franchises): the same rule without looking anything up. */
    fun suits(certs: Map<String, List<String>>, family: Boolean): Boolean = maxAge.let { max -> max == null || ageOf(certs).let { if (it < 0) family else it <= max } }

    private suspend fun age(type: String, id: Int, tmdb: Tmdb): Int {
        val key = "${region()}:$type:$id"
        ages[key]?.let { return it }
        // A failed lookup counts as unrated this time, but isn't remembered.
        val a = try { ageOf(tmdb.certificates(type, id)) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { return -1 }
        ages[key] = a
        if (a >= 0) disk.write("ages2") { ages.filterValues { it >= 0 } }
        return a
    }

    /** Whether a kids profile at this level could watch it, for adding to its list. Throws if that can't be looked up. */
    suspend fun suits(level: String, type: String, id: Int, tmdb: Tmdb): Boolean {
        val a = ages["${region()}:$type:$id"] ?: ageOf(tmdb.certificates(type, id))
        return if (a < 0) tmdb.detail(type, id).genres.any { it.id in KID_GENRES } else a <= (KIDS_LEVELS.find { it.id == level }?.maxAge ?: 6)
    }

    suspend fun allowed(type: String, id: Int, genreIds: List<Int>, tmdb: Tmdb): Boolean {
        val max = maxAge ?: return true
        if (unlisted(type, id) || hides(type, id)) return false
        if (letsThrough(type, id)) return true
        val a = age(type, id, tmdb)
        return if (a < 0) genreIds.any { it in KID_GENRES } else a <= max
    }

    suspend fun filter(items: List<TmdbItem>, tmdb: Tmdb): List<TmdbItem> {
        if (maxAge == null) return items
        val gate = Semaphore(6)
        return coroutineScope {
            items.map { i -> async { gate.withPermit { i.takeIf { allowed(it.typeOr("movie"), it.id, it.genreIds, tmdb) } } } }.mapNotNull { it.await() }
        }
    }
}
