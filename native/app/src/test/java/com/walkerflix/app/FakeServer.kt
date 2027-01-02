package com.walkerflix.app

import android.graphics.Bitmap
import android.graphics.Color
import com.walkerflix.app.data.Http
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import java.io.ByteArrayOutputStream
import com.walkerflix.app.data.proofOf
import java.time.LocalDate
import java.util.concurrent.ConcurrentLinkedQueue

/** A movie that isn't out on digital yet. */
/** On more than one streaming service. */
val ON_MANY = setOf(40, 44)
const val IN_THEATRES = 77
/** One with a long story and a logo: the most a show's page has to fit. */
const val LONG_SHOW = 88
/** One whose logo won't load. */
const val BROKEN_LOGO = 87

/** A WalkerFlix server with made-up titles, and TMDB images as flat colours. */
class FakeServer {
    val web = MockWebServer()
    /** Player settings saved per profile, as the real server keeps them. */
    /** Notifications: what was asked, what there is, and each profile's settings. */
    val noticeAsks = java.util.concurrent.CopyOnWriteArrayList<String>()
    @Volatile var newNotices = """{"last":7,"notices":[]}"""
    val noticesFor = java.util.concurrent.ConcurrentHashMap<String, String>()
    val noticePrefs = java.util.concurrent.ConcurrentHashMap<String, JsonObject>()
    val playerPrefs = java.util.concurrent.ConcurrentHashMap<String, JsonObject>()
    val requests = ConcurrentLinkedQueue<String>()
    private val today = LocalDate.now()
    @Volatile var longGenres = false

    private fun item(i: Int, type: String) = """{"id":$i,"${if (type == "tv") "name" else "title"}":"${NAMES[i % NAMES.size]}","media_type":"$type","poster_path":"/p$i.png","backdrop_path":"/b$i.png","overview":"A made-up story about number $i.${if (i == IN_THEATRES || i == LONG_SHOW) " Heroes from three towns are set on a collision course and face a threat unlike anything they have met, with no way back.".repeat(3) else ""}","vote_average":${6 + i % 4}.${i % 10},"vote_count":2500,"popularity":${900 - i},"original_language":"en","genre_ids":[18,35],"${if (type == "tv") "first_air_date" else "release_date"}":"${today.minusDays(20L + i)}"}"""
    private fun page(from: Int, type: (Int) -> String) = """{"page":1,"total_pages":5,"results":[${(from until from + 20).joinToString(",") { item(it, type(it)) }}]}"""

    /** "robin" is somebody's name: they come first. Anything else finds titles, with somebody on the end. Jim has no photo. */
    private fun search(q: String): String {
        fun who(id: Int, name: String, film: Int) = """{"id":$id,"name":"$name","media_type":"person","profile_path":"/f$id.png","known_for":[${item(film, "movie")}]}"""
        val people = listOf(who(5, "Robin Vale", 2), who(6, "Robin Marsh", 3), """{"id":7,"name":"Robin Jim","media_type":"person","known_for":[]}""")
        val titles = (120 until 140).map { item(it, if (it % 3 == 0) "tv" else "movie") }
        return """{"total_pages":5,"results":[${(if (q.contains("robin", true)) people + titles.take(3) else titles + people[0]).joinToString(",")}]}"""
    }

    private fun tmdb(path: String, page: Int): String = when {
        path.contains("/season/") -> """{"episodes":[${(1..8).joinToString(",") { """{"id":${900 + it},"name":"Episode name $it","overview":"What happens in episode $it.${" And then a good deal more goes on, told here in full.".repeat(6)}","vote_average":7.$it,"crew":[{"id":50,"name":"Dana Director","job":"Director"},{"id":51,"name":"Will Writer","job":"Writer"}],"guest_stars":[{"id":61,"name":"Gail Guest","character":"The Neighbour"},{"id":62,"name":"Gus Guest","character":"The Postman"}],"episode_number":$it,"season_number":${path.substringAfterLast('/')},"still_path":"/s$it.png","air_date":${if (it == 4 && path.endsWith("/season/1")) "null" else """"${today.minusDays(60L - it * 7)}""""},"runtime":45}""" }}]}"""
        path.endsWith("/recommendations") -> page(180 + page * 20) { if (path.startsWith("/tv")) "tv" else "movie" }
        path.endsWith("/reviews") -> """{"results":[{"id":"r1","author":"robin","content":"**Lovely.** Short and sweet.","created_at":"2026-03-02T10:00:00.000Z","author_details":{"name":"Robin","avatar_path":"/f3.png","rating":8}},{"id":"r2","author":"jamie","content":"${"It goes on for a good while, and then some more. ".repeat(40)}\r\n\r\nAnd that is the end.","created_at":"2026-05-06T10:00:00.000Z","author_details":{"name":"","avatar_path":"https://elsewhere.invalid/me.png","rating":null}}]}"""
        path.startsWith("/certification/") -> """{"certifications":{"US":[{"certification":"PG-13","meaning":"Some material may not suit children under 13.","order":3},{"certification":"TV-14","meaning":"Parents may find this unsuitable for children under 14.","order":5}]}}"""
        path.startsWith("/genre") -> """{"genres":[{"id":18,"name":"Drama"},{"id":35,"name":"Comedy"},{"id":28,"name":"Action"}]}"""
        path.startsWith("/watch/providers") -> """{"results":[{"provider_id":8,"provider_name":"Netflix","logo_path":"/n.png","display_priority":1},{"provider_id":9,"provider_name":"Prime Video","logo_path":"/pv.png","display_priority":2}]}"""
        path.contains("combined_credits") -> """{"cast":[${(300..312).joinToString(",") { item(it, "movie").dropLast(1) + ""","character":"Someone"}""" }}],"crew":[]}"""
        path.startsWith("/person/") && path.endsWith("/images") -> """{"profiles":[{"file_path":"/f1.png"},{"file_path":"/f2.png"}]}"""
        path.startsWith("/person/") -> """{"id":5,"name":"Alex Actor","biography":"Born somewhere, acted in things.","known_for_department":"Acting","profile_path":"/f1.png"}"""
        path.endsWith("/images") -> """{"posters":[{"file_path":"/p1.png"},{"file_path":"/p2.png"}],"logos":[]}"""
        TITLE.matches(path) -> {
            val tv = path.startsWith("/tv")
            val id = path.substringAfterLast('/').toInt()
            item(id, if (tv) "tv" else "movie").dropLast(1) + ""","genres":[${if (longGenres) """{"id":10759,"name":"Action & Adventure"},{"id":10765,"name":"Sci-Fi & Fantasy"}""" else """{"id":18,"name":"Drama"},{"id":35,"name":"Comedy"}"""}],"status":"${if (tv) "Returning Series" else "Released"}","runtime":128,"number_of_seasons":2,
                "seasons":[{"season_number":1,"episode_count":8,"name":"Season 1","air_date":"${today.minusDays(500)}"},{"season_number":2,"episode_count":8,"name":"Season 2","air_date":"${today.minusDays(60)}"}],
                "last_episode_to_air":{"season_number":2,"episode_number":7,"air_date":"${today.minusDays(3)}","name":"Latest one"},${if (!tv && id == IN_SET) """"belongs_to_collection":{"id":77,"name":"The Lighthouse Collection"},"budget":180000000,"revenue":855301806,""" else ""}"imdb_id":"tt1234567","external_ids":{"imdb_id":"tt1234567","tvdb_id":77},
                "production_companies":[{"id":1,"name":"Some Studio"}],"production_countries":[{"iso_3166_1":"US","name":"United States"}],"networks":[{"id":2,"name":"Some Network"}],
                "${if (tv) "aggregate_credits" else "credits"}":{"cast":[${(1..9).joinToString(",") { """{"id":$it,"name":"Actor $it","character":"Part $it","profile_path":"/f$it.png"}""" }}],"crew":[{"id":50,"name":"Dana Director","job":"Director"}]},
                "keywords":{"keywords":[{"id":1,"name":"friendship"},{"id":2,"name":"road trip"}]},
                "release_dates":{"results":[{"iso_3166_1":"US","release_dates":[{"type":3,"release_date":"${today.minusDays(if (id == IN_THEATRES) 5 else 90)}T00:00:00.000Z"},{"type":4,"release_date":"${today.plusDays(if (id == IN_THEATRES) 60 else -30)}T00:00:00.000Z","certification":"${if (tv) "" else "PG-13"}"}]}]},
                "content_ratings":{"results":[{"iso_3166_1":"US","rating":"TV-14"}]},
                "watch/providers":{"results":{"${if (id == IN_THEATRES) "XX" else "US"}":{"flatrate":[${if (id in ON_MANY) """{"provider_id":337,"provider_name":"Disney Plus","logo_path":"/d.png"},{"provider_id":1796,"provider_name":"Netflix Standard with Ads","logo_path":"/na.png"},""" else ""}{"provider_id":8,"provider_name":"Netflix","logo_path":"/n.png"}]}}},
                "images":{"logos":[${if (id == LONG_SHOW) """{"file_path":"/l.svg","iso_639_1":"en"}""" else if (id == BROKEN_LOGO) """{"file_path":"/broken.png","iso_639_1":"en"}""" else ""}],"posters":[],"backdrops":[{"file_path":"/plain.png","iso_639_1":null}${if (id % 2 == 0) """,{"file_path":"/titled$id.png","iso_639_1":"en"}""" else ""}]}}"""
        }
        else -> page(100 + page * 20) { if (path.contains("/tv") || (it % 3 == 0 && !path.contains("movie"))) "tv" else "movie" }
    }

    /** How Play is going, instead of ready at once. */
    @Volatile var playing: String? = null
    /** What was asked of the converted stream: method, session and path. */
    val converted = java.util.concurrent.ConcurrentLinkedQueue<String>()
    /** What Play was asked for, and which releases were reported as no good. */
    val starts = ConcurrentLinkedQueue<String>()
    val failed = ConcurrentLinkedQueue<String>()
    /** Answers at the home address without being our server. */
    @Volatile var impostor = false
    /** The TV's code has been approved on a phone. */
    @Volatile var approved = false
    /** Every answer is an error, as from a tunnel whose server is off. */
    @Volatile var down = false
    /** The video a download fetches, and how much of it each request gives before cutting out. */
    val film = ByteArray(300_000) { (it % 251).toByte() }
    val cuts = ConcurrentLinkedQueue<Int>()
    val fileAsks = ConcurrentLinkedQueue<String>()
    val watchOps = ConcurrentLinkedQueue<String>()
    /** Taken off My List ("list tv:4") or Continue Watching ("progress tv:4"), and still gone when the lists are asked for again. */
    private val gone = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())
    private fun JsonObject.about() = "${this["type"]?.jsonPrimitive?.content}:${this["tmdbId"]?.jsonPrimitive?.content}"
    private fun remember(body: String) = runCatching { Json.parseToJsonElement(body).let { (it as? JsonObject)?.get("ops") ?: it } as kotlinx.serialization.json.JsonArray }.getOrNull()?.forEach {
        val o = it.jsonObject
        when (o["op"]?.jsonPrimitive?.content) {
            "list-remove" -> gone += "list ${o.about()}"
            "list-add" -> gone -= "list ${o["item"]!!.jsonObject.about()}"
            "progress-clear" -> gone += "progress ${o.about()}"
            "progress-set" -> gone -= "progress ${o["value"]!!.jsonObject.about()}"
        }
    }
    private fun left(state: String): String {
        if (gone.isEmpty()) return state
        val s = Json.parseToJsonElement(state).jsonObject
        val list = kotlinx.serialization.json.JsonArray((s["list"] as kotlinx.serialization.json.JsonArray).filter { "list ${it.jsonObject.about()}" !in gone })
        val progress = JsonObject(s["progress"]!!.jsonObject.filterValues { "progress ${it.jsonObject.about()}" !in gone })
        return JsonObject(s + mapOf("list" to list, "progress" to progress)).toString()
    }
    /** What Watch Stats was asked for, and by what. */
    var viewerOn = false
    var adderOn = false
    val addedTo = java.util.Collections.synchronizedList(mutableListOf<String>())
    val stats = ConcurrentLinkedQueue<String>()
    @Volatile var nowAsked = 0
    val nowReports: MutableList<String> = java.util.Collections.synchronizedList(mutableListOf())
    /** Settings > Admin. */
    val deviceCalls = java.util.concurrent.CopyOnWriteArrayList<String>()
    @Volatile var signedOut = false
    /** The Windows server's own update, when it's that one. */
    @Volatile var onWindows: String? = null
    val WINDOWS = """{"version":"0.4.5","newest":null,"auto":false,"busy":false}"""
    private val saved = java.util.concurrent.CopyOnWriteArrayList(listOf("n1:auto", "u1:update", "f1:manual"))
    @Volatile private var nightly = true
    @Volatile private var copies = false
    private fun backups(method: String, to: String, body: String): MockResponse {
        fun bad(why: String) = MockResponse().setResponseCode(400).setHeader("Content-Type", "application/json").setBody("{\"error\":\"$why\"}")
        if (method != "GET") deviceCalls += "$method$to $body"
        when {
            method == "POST" && to == "" -> saved.add(0, "m1:manual")
            to == "/auto" -> nightly = "true" in body
            to == "/second" -> copies = "null" !in body
            to == "/upload" -> saved.add(0, "x1:upload")
            to.endsWith("/download") -> return MockResponse().setBody("locked file")
            to.endsWith("/restore") -> return if (to.startsWith("/f1") && "right" !in body) bad("Wrong password, or the file is damaged.") else MockResponse().setHeader("Content-Type", "application/json").setBody("{\"ok\":true}")
            method == "DELETE" -> saved.removeIf { it.startsWith(to.drop(1) + ":") }
        }
        val list = saved.joinToString(",") { val (id, kind) = it.split(":"); """{"id":"$id","kind":"$kind","at":${1767300000000 - "nmxuf".indexOf(id[0]) * 86400000L},"version":"0.4.4","size":812000,"locked":${id[0] in "fx"},"here":${id != "f1"},"there":${id == "f1"}}""" }
        return MockResponse().setHeader("Content-Type", "application/json").setBody("""{"auto":$nightly,"second":{"ready":true,"on":$copies},"list":[$list]${if (to == "/upload") ",\"id\":\"x1\"" else ""}}""")
    }
    @Volatile var oldOut = false
    /** What the admin has set for this device. */
    @Volatile var noDts: Boolean? = null
    @Volatile var adminLimits: String? = null
    val owns = java.util.concurrent.CopyOnWriteArrayList<String>()
    @Volatile var stop: String? = null
    @Volatile var lock: String? = null
    private fun devices(): String {
        val now = System.currentTimeMillis()
        fun d(id: String, name: String, model: String, kind: String, seen: Long, more: String) = """{"id":"$id","name":"$name","model":"$model","kind":"$kind","seen":$seen,"account":"sam","profile":"Sam","away":false,"profiles":[{"id":"default","name":"Sam"},{"id":"p2","name":"Robin"}]$more}"""
        return "[" + listOfNotNull(
            if (signedOut) null else d("d1", "Lounge TV", "TV app - Sony BRAVIA 4K", "tv", now - 20_000, ""","version":"0.3.81","limits":{"maxMbps":25},"limitText":"25 Mbps","prefer":true,"own":{"known":true,"noDts":false,"now":{"maxHeight":720,"maxMbps":10,"cellHeight":-1,"cellMbps":5},"profiles":[{"id":"p2","name":"Robin","text":"720p and 10 Mbps, 5 Mbps on mobile data","only":true},{"id":"default","name":"Sam","text":"1080p","only":false}]},"noDts":true,"watching":"Harbour Lights S1 E2""""),
            d("d2", "Phone app - Pixel 8", "Phone app - Pixel 8", "phone", now, ""","version":"0.3.81","here":true"""),
            d("d3", "Safari on iPad", "Safari on iPad", "tablet", now - 3 * 3_600_000, ""","lock":{"id":"p2","name":"Robin"}"""),
            if (oldOut) null else d("d4", "Firefox on Linux", "Firefox on Linux", "computer", now - 20 * 86_400_000L, ""","old":true"""),
            if (oldOut) null else d("d5", "Unknown device", "Unknown device", "unknown", 0, ""","old":true"""),
        ).joinToString(",") + "]"
    }
    private fun watchingNow(details: Boolean): String {
        val at = System.currentTimeMillis() - 1_600_000
        val rows = listOf("File" to "Northern.Lights.S02E02.2160p.WEB-DL.DDP5.1.Atmos.DV.HDR.H.265-GROUP.mkv", "Size" to "14.2 GB", "Video" to "HEVC 3840×2160 HDR10", "Bit rate" to "24.6 Mbit/s", "Delivery" to "Original file (direct play)",
            "Audio" to "English · E-AC3 5.1 Atmos", "Subtitles" to "Off", "Buffered ahead" to "50 s", "Dropped frames" to "2", "Coming from" to "Straight from InfiniDysk", "Downloading" to "31.2 Mbit/s now · 25.0 Mbit/s average · 4.71 GB so far", "Stalls" to "None", "Connection" to "Ethernet", "Address" to "192.168.1.9")
        return """{"key":"k1","who":"Robin","type":"tv","id":2,"title":"${NAMES[2]}","season":2,"episode":2,"poster":"/p2.png","start":$at,"end":${at + 3_000_000},"played":1400,"percent":40,"device":"TV app - Sony BRAVIA 4K","quality":"4K","position":1500,"duration":5400${if (details) ""","state":"paused","details":[${rows.joinToString(",") { "[\"${it.first}\",\"${it.second}\"]" }}]""" else ""}}"""
    }
    /** Keep on server: off unless a test is about it. */
    @Volatile var keepOn = false
    @Volatile var kept = false
    val keeps = ConcurrentLinkedQueue<String>()
    val userCalls = java.util.concurrent.ConcurrentLinkedQueue<String>()
    @Volatile var device: String? = null
    /** Requests that carried the session. */
    val trusted = ConcurrentLinkedQueue<String>()
    /** Puts [IN_THEATRES] in My List. */
    var unreleased = false
    /** More shows for My List, by title. */
    var more: List<String> = emptyList()
    private val watch by lazy {
        val now = System.currentTimeMillis()
        """{"list":[${(1..14).joinToString(",") { """{"tmdbId":$it,"type":"${if (it % 2 == 0) "tv" else "movie"}","title":"${NAMES[it % NAMES.size]}","poster":"https://image.tmdb.org/t/p/w342/p$it.png","year":"${2010 + it}","addedAt":${now - it * 1000}}""" }}${if (unreleased) """,{"tmdbId":$IN_THEATRES,"type":"movie","title":"Still in Cinemas","year":"2026","addedAt":1}""" else ""}${more.withIndex().joinToString("") { (i, t) -> """,{"tmdbId":${1000 + i},"type":"tv","title":"$t","poster":"https://image.tmdb.org/t/p/w342/p$i.png","year":"2020","addedAt":${now - 100_000 - i}}""" }}],
        "progress":{"movie:3":{"tmdbId":3,"type":"movie","title":"${NAMES[3]}","poster":"https://image.tmdb.org/t/p/w342/p3.png","position":2400,"duration":7200,"updatedAt":$now,"watched":false},
        "movie:5":{"tmdbId":5,"type":"movie","title":"${NAMES[5]}","position":0,"duration":7200,"updatedAt":${now - 5000},"watched":true},
        "tv:4:1:8":{"tmdbId":4,"type":"tv","title":"${NAMES[4]}","poster":"https://image.tmdb.org/t/p/w342/p4.png","season":1,"episode":8,"position":0,"duration":2700,"updatedAt":${now - 9000},"watched":true}}}"""
    }

    /** Extra things watched, as JSON entries, for Franchises. */
    @Volatile var alsoSeen = ""
    /** Sam as a kids profile, with two of the Toy Story titles rated too high. */
    @Volatile var kidsLevel: String? = null
    /** And only what's on its My List. */
    @Volatile var listOnly = false
    @Volatile var without = ""
    /** What was last chosen to keep, and whether it worked. */
    @Volatile var chosen: String? = null
    @Volatile var badChoice = false
    @Volatile var savedProfiles: String? = null
    /** Nothing on My List and nothing watched. */
    @Volatile var empty = false
    val casts = java.util.concurrent.CopyOnWriteArrayList<String>()
    val castsEnded = java.util.concurrent.CopyOnWriteArrayList<String>()
    /** What's hidden from Little one, as sent, and from Sam, as "movie:2". */
    val hidFrom = java.util.concurrent.ConcurrentHashMap<String, String>()
    @Volatile var hidden: String? = null
    /** What a grown-up let Sam have although it's rated above, the same way. */
    @Volatile var lets: String? = null
    @Volatile var addedOver = false
    @Volatile var allowedAll: String? = null
    private fun rated(s: String) = if (kidsLevel == null) s else listOf("Toy Story 4", "Lightyear").fold(s) { a, t -> a.replace(Regex("(\"title\":\"$t\"[^{]*\"certs\":\\{\"US\":\\[\"PG)"), "$1-13") }
    private val franchises by lazy { javaClass.getResource("/franchises.json")!!.readText().replace("SOON", "${today.plusDays(12)}") }

    /** The collection film IN_SET is part of: four films, the last still to come. */
    private fun lighthouse(): String {
        val ids = listOf(2, IN_SET, 7, 8)
        fun title(i: Int) = """"movie:$i":{"type":"movie","id":$i,"title":"${NAMES[i]}","year":${2010 + i},"poster":"/p$i.png","backdrop":"/b$i.png","runtime":100,"certs":{"US":["${if (i == 2) "PG" else "R"}"]}}"""
        fun item(i: Int) = """{"key":"movie:$i","state":"${if (i == 8) "soon" else "out"}"${if (i == 8) ""","date":"${today.plusDays(12)}"""" else ""}}"""
        return """{"titles":{${ids.joinToString(",") { title(it) }}},"franchises":[{"id":"collection-77","name":"The Lighthouse Collection","shelf":"Collections","color":"#13C4CC","line":"4 films","art":"/b3.png","orders":[{"id":"release","name":"Release order","about":"A keeper, a boat and a radio that won’t stop talking.","chapters":[{"name":"In release order","items":[${ids.joinToString(",") { item(it) }}]}]}]}]}"""
    }

    /** Saved wheels by id, as sent. */
    val wheels = java.util.concurrent.ConcurrentHashMap<String, String>()
    fun wheel(id: String, name: String, items: List<Int>, remove: Boolean = false, shared: Boolean = false) {
        wheels[id] = """{"id":"$id","name":"$name","removeAfterSpin":$remove,"shared":$shared,"createdAt":"x","updatedAt":"x","items":[${items.joinToString(",") { """{"id":"movie-$it","mediaType":"movie","tmdbId":$it,"title":"${NAMES[it % NAMES.size]}","posterUrl":"https://image.tmdb.org/t/p/w342/p$it.png"}""" }}]}"""
    }

    private fun answer(r: RecordedRequest): MockResponse {
        val path = r.requestUrl!!.encodedPath
        val body = r.body.readUtf8()
        // Locked to another profile: like the real one, that's all it answers for.
        lock?.let { l ->
            if (path == "/api/profiles") return MockResponse().setHeader("Content-Type", "application/json").setBody("[{\"id\":\"$l\",\"name\":\"Robin\",\"color\":1}]")
            if (path.startsWith("/api/watch/") && path.split('/')[3] != l) return MockResponse().setResponseCode(403).setHeader("X-WalkerFlix-Locked", "1").setBody("{\"error\":\"This device is locked to one profile.\"}")
        }
        fun ok(s: String) = MockResponse().setHeader("Content-Type", "application/json").setBody(s)
        if (path.startsWith("/api/proxy/")) {
            if (path.endsWith("/tmdb")) {
                val o = Json.parseToJsonElement(body).jsonObject
                val p = o["path"]!!.jsonPrimitive.content
                if (kidsLevel == "teens" && p.endsWith("/release_dates")) return ok("""{"results":[{"iso_3166_1":"US","release_dates":[{"type":4,"certification":"PG-13"}]}]}""")
                if (kidsLevel == "teens" && p.endsWith("/content_ratings")) return ok("""{"results":[{"iso_3166_1":"US","rating":"TV-14"}]}""")
                requests += "tmdb $p" + (o["params"]?.jsonObject?.get("page")?.jsonPrimitive?.content?.let { " page $it" } ?: "") + (o["params"]?.jsonObject?.get("with_genres")?.jsonPrimitive?.content?.let { " genres $it" } ?: "")
                val params = o["params"]?.jsonObject
                val answer = if (p == "/search/multi") search(params?.get("query")?.jsonPrimitive?.content.orEmpty()) else tmdb(p, params?.get("page")?.jsonPrimitive?.content?.toIntOrNull() ?: 1)
                if (!TITLE.matches(p)) return ok(answer)
                // Like TMDB, a title's extras come only when asked for.
                val asked = params?.get("append_to_response")?.jsonPrimitive?.content.orEmpty().split(",")
                return ok(JsonObject(Json.parseToJsonElement(answer).jsonObject.filterKeys { it !in EXTRAS || it in asked }).toString())
            }
            if (path.endsWith("/omdb") && "\"Episode\"" in body) return ok(if ("\"Episode\":\"2\"" in body) """{"Response":"True","Rated":"TV-MA","imdbRating":"9.2"}""" else """{"Response":"True","Rated":"N/A","imdbRating":"N/A"}""")
            if (path.endsWith("/mdblist")) return if ("\"bad\"" in body) MockResponse().setResponseCode(502).setBody("""{"error":"MDBList refused the key."}""") else ok("""{"ok":true}""")
            if (path.endsWith("/omdb")) return ok("""{"Response":"True","imdbRating":"8.1","Ratings":[{"Source":"Rotten Tomatoes","Value":"91%"},{"Source":"Metacritic","Value":"74/100"}]}""")
            val p = Json.parseToJsonElement(body).jsonObject["path"]!!.jsonPrimitive.content
            return ok(when {
                p.endsWith("/live") -> """{"fetch_bps":5200000,"reads":[{"id":"1","path":"/movies/Some.Film.2024.2160p/Some.Film.2024.mkv","bps":4100000,"position":3000000000,"size":9000000000,"stalls":0}],"providers":[{"key":"a","name":"Provider A","live":12,"max_connections":50,"bps":5200000}],"imports":[]}"""
                p.endsWith("/providers/status") -> """[{"id":"a","name":"Provider A","state":"connected"}]"""
                p.endsWith("/health/summary") -> """[{"state":"healthy","files":120},{"state":"unchecked","files":8}]"""
                p.endsWith("/queue") -> "[]"
                else -> """{"version":"1.2.3","files":[],"total":0}"""
            })
        }
        requests += "${r.method} $path"
        if (down) return MockResponse().setResponseCode(502)
        if (r.getHeader("Authorization") != null) trusted += path
        return when {
            "/hls/" in path -> {
                converted += "${r.method} ${r.getHeader("Authorization")} $path"
                when {
                    path.endsWith("master.m3u8") -> MockResponse().setHeader("Content-Type", "application/vnd.apple.mpegurl").setBody("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3942000,RESOLUTION=1280x720,CODECS=\"avc1.640028\"\nv.m3u8\n")
                    path.endsWith("v.m3u8") -> MockResponse().setHeader("Content-Type", "application/vnd.apple.mpegurl").setBody("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:7\n#EXT-X-PLAYLIST-TYPE:VOD\n" + (0 until 600).joinToString("") { "#EXTINF:6.000,\nv-$it.ts\n" } + "#EXT-X-ENDLIST\n")
                    r.method == "DELETE" -> ok("{\"ok\":true}")
                    else -> MockResponse().setResponseCode(404)
                }
            }
            path.endsWith("/file") -> {
                fileAsks += (r.getHeader("Range") ?: "all") + " " + r.requestUrl!!.query
                val from = r.getHeader("Range")?.removePrefix("bytes=")?.removeSuffix("-")?.toInt() ?: 0
                val to = cuts.poll()?.let { (from + it).coerceAtMost(film.size) } ?: film.size
                MockResponse().setResponseCode(if (from > 0) 206 else 200).setBody(okio.Buffer().write(film, from, to - from)).setHeader("Content-Length", film.size - from)
                    .apply { if (from > 0) setHeader("Content-Range", "bytes $from-${film.size - 1}/${film.size}"); if (to < film.size) socketPolicy = okhttp3.mockwebserver.SocketPolicy.DISCONNECT_AT_END }
            }
            path.startsWith("/api/watch/") && path.endsWith("/ops") -> { watchOps += path + " " + body; remember(body); ok("{\"ok\":true}") }
            path == "/api/profiles" && r.method == "PUT" -> { savedProfiles = body; ok("{\"ok\":true}") }
            path == "/api/profiles" && r.method == "GET" -> ok("""[{"id":"default","name":"Sam",${kidsLevel?.let { "\"kids\":\"$it\"," }.orEmpty()}${if (listOnly) "\"listOnly\":true," else ""}$without"color":0,"avatar":"🦊"},{"id":"p2","name":"Robin","color":2,"pin":"1234","servicesFrom":"default"},{"id":"p3","name":"Little one","kids":"little","color":3,"avatar":"🐼","servicesFrom":"default"}]""")
            path.startsWith("/api/watch/") && r.method == "GET" && empty -> ok("""{"list":[],"progress":{}}""")
            path.endsWith("/cast") && r.method == "POST" -> { casts += body; ok("""{"token":"tok${casts.size}","url":"/api/cast/tok${casts.size}/master.m3u8"}""") }
            "/cast/tok" in path -> { castsEnded += path.substringAfterLast('/'); ok("{\"ok\":true}") }
            path == "/api/lists/allow" -> { allowedAll = Regex("\"profileId\":\"([^\"]+)").find(body)!!.groupValues[1]; ok("""{"count":12}""") }
            path == "/api/lists/hidden" -> {
                if (r.method == "PUT") Json.parseToJsonElement(body).jsonObject.let { o -> val i = o["item"]!!.jsonObject; val k = i["tmdbId"].toString(); if (o["hidden"]!!.jsonPrimitive.content == "true") hidFrom[k] = i.toString() else hidFrom.remove(k) }
                ok("""[{"id":"p3","name":"Little one","kids":"little","titles":[${hidFrom.values.joinToString(",")}]}]""")
            }
            path.startsWith("/api/watch/") && r.method == "GET" && lets != null -> ok(watch.dropLast(1) + ""","allowed":["$lets"]}""")
            path.startsWith("/api/watch/") && r.method == "GET" && hidden != null -> ok(watch.dropLast(1) + ""","hidden":["$hidden"]}""")
            path.startsWith("/api/watch/") && r.method == "GET" -> ok(left(watch.replace("\"progress\":{", "\"progress\":{$alsoSeen")))
            path.endsWith("/collection/77") -> ok(lighthouse())
            path.startsWith("/api/franchises/") -> ok(rated(franchises))
            path == "/api/auth/session" -> ok("""{"state":"authenticated","username":"sam","role":"${if (lock != null) "user" else "admin"}"${lock?.let { ",\"lock\":{\"id\":\"$it\",\"name\":\"Robin\"}" }.orEmpty()}}""")
            path == "/api/device/own" -> { owns += body; ok("{\"ok\":true}") }
            path == "/api/admin" -> ok("""{"watching":[{"key":"k","who":"Sam","title":"Harbour Lights","type":"tv","season":1,"episode":2,"device":"Lounge TV","state":"playing","percent":42}],"kept":{"free":89000000000,"size":1900000000000,"titles":12,"saving":2,"stuck":1},"accounts":2,"devices":${devices()}${onWindows?.let { ",\"server\":$it" }.orEmpty()}}""")
            path.startsWith("/api/admin/server/") -> { deviceCalls += "${r.method} ${path.substringAfterLast('/')} $body"; if (path.endsWith("/look")) onWindows = WINDOWS.replace("null", "\"0.9.0\""); ok(onWindows!!) }
            path.startsWith("/api/admin/backups") -> backups(r.method!!, path.removePrefix("/api/admin/backups"), body)
            path == "/api/auth/lock" -> { deviceCalls += "lock $body"; lock = "p2"; ok("{\"ok\":true}") }
            path == "/api/auth/unlock" -> if ("right" in body) { lock = null; ok("{\"ok\":true}") } else MockResponse().setResponseCode(403).setHeader("Content-Type", "application/json").setBody("{\"error\":\"That password isn’t right.\"}")
            path.startsWith("/api/watch/") && path.endsWith("/move") -> { deviceCalls += "move $body"; ok("{\"moved\":1,\"copied\":1}") }
            path.startsWith("/api/admin/devices/") -> { deviceCalls += "${r.method} ${path.substringAfterLast('/')} $body"; if (r.method == "DELETE") { if (path.endsWith("/old")) oldOut = true else signedOut = true }; ok(devices()) }
            path == "/api/auth/here" -> if (impostor) ok("""{"proof":"${"0".repeat(64)}"}""") else ok("""{"proof":"${proofOf("t", r.requestUrl!!.queryParameter("n")!!, r.getHeader("Host")!!)}"}""")
            path == "/api/auth/device/start" -> ok("""{"code":"ABCD-EFGH","secret":"s1","expiresIn":600}""")
            path == "/api/auth/device/collect" -> ok(if (approved) """{"state":"ready","username":"sam","sessionId":"t"}""" else """{"state":"waiting"}""")
            path == "/api/lists/access" -> ok("""{"profiles":["default"]}""")
            path == "/api/lists/adders" -> { if (r.method == "PUT") adderOn = !adderOn; ok("""[{"key":"u1|ab","name":"A&B","on":false},{"key":"u1|mor","name":"Morgan","on":$adderOn}]""") }
            path.startsWith("/api/lists/") -> {
                if (r.method == "POST") { addedTo += Regex("\"key\":\"([^\"]+)").find(body)!!.groupValues[1]; addedOver = "\"over\":true" in body }
                ok("""[{"key":"u1|mor","name":"Morgan","has":${"u1|mor" in addedTo}},{"key":"u1|kid","name":"Kids","kids":"little","has":${"u1|kid" in addedTo}}]""")
            }
            path == "/api/stats/access" -> ok("""{"profiles":["default"]}""")
            path == "/api/stats/viewers" -> { if (r.method == "PUT") viewerOn = !viewerOn; ok("""[{"key":"u1|ab","name":"A&B","on":false},{"key":"u1|mor","name":"Morgan","on":$viewerOn}]""") }
            path == "/api/stats/now" -> { nowAsked++; ok("""{"now":[${watchingNow(true)}]}""") }
            path.startsWith("/api/watch/") && path.endsWith("/now") -> { nowReports += body; ok(stop?.let { """{"stop":"$it"}""" } ?: """{"again":3000}""") }
            path == "/api/stats" -> {
                stats += r.requestUrl!!.query.orEmpty(); device = r.getHeader("X-WalkerFlix-Device")
                val now = System.currentTimeMillis()
                fun v(i: Int, who: String, at: Long) = """{"who":"$who","type":"${if (i % 2 == 0) "tv" else "movie"}","id":$i,"title":"${NAMES[i % NAMES.size]}",${if (i % 2 == 0) """"season":2,"episode":$i,""" else ""}"poster":"/p$i.png","start":$at,"end":${at + 3_000_000},"played":${600 + i * 400},"percent":${if (i % 3 == 0) 100 else 40},"finished":${i % 3 == 0},"device":"TV app - Sony BRAVIA 4K","away":${i % 4 == 1},"quality":"4K","position":1500,"duration":5400}"""
                fun top(type: String?, names: List<String>) = names.mapIndexed { i, n -> """{"key":"${if (type == null) "u1|$i" else "$type:$i"}","name":"$n","seconds":${40_000 / (i + 1)},"plays":${9 - i},"finished":${7 - i},"people":${1 + i % 2},"last":$now${if (type != null) ""","type":"$type","id":${i + 1},"poster":"/p$i.png"""" else ""}}""" }.joinToString(",", "[", "]")
                val before = r.requestUrl!!.queryParameter("before")?.toLong()
                val one = !r.requestUrl!!.queryParameter("who").isNullOrEmpty()
                val list = if (before != null) listOf(v(21, "Robin", before - 90_000_000)) else (1..12).map { v(it, if (one) "Robin" else listOf("Sam", "Robin", "Kid")[it % 3], now - it * 20_000_000L) }
                ok("""{"now":[${watchingNow(false)}],"people":[{"key":"u1|0","name":"Sam"},{"key":"u1|1","name":"Robin"}],"accounts":[{"key":"u1","name":"alex","people":[{"key":"u1|0","name":"Sam"},{"key":"u1|1","name":"Robin"}]},{"key":"u2","name":"blake","people":[{"key":"u2|0","name":"Blake"}]}],"byAccount":${if (one) "[]" else """[{"key":"u1","name":"alex","seconds":60000,"plays":16,"finished":3,"people":2,"last":$now},{"key":"u2","name":"blake","seconds":0,"plays":0,"finished":0,"people":0,"last":0}]"""},"dates":[${(0L..11L).joinToString(",") { """{"day":${today.toEpochDay() - it},"plays":${it + 1}}""" }}],"total":{"plays":48,"seconds":151200,"away":12},"movies":${top("movie", NAMES.take(5))},"shows":${top("tv", NAMES.drop(5).take(5))},
                    "active":${top(null, listOf("Sam", "Robin", "Kid"))},"devices":${top(null, listOf("TV app - Sony BRAVIA 4K", "Chrome on Windows"))},"peak":{"streams":3,"at":$now},"daily":[${(1..30).joinToString(",") { "${it * 7919 % 9000}" }}],"weekday":[5,9,3,8,20,40,33],"hour":[${(0..23).joinToString(",") { "${if (it < 7) 0 else it * 100}" }}],
                    "history":[${list.joinToString(",")}],"more":${before == null},"storage":{"viewings":48,"bytes":39000,"max":20000,"since":$now}}""")
            }
            path.startsWith("/api/keep") && path.endsWith("/releases") -> {
                keeps.add("POST ${path.removePrefix("/api/keep/")} $body")
                ok("""{"errors":[],"releases":[{"release":{"service":"indexer1","indexerName":"Indexer 1","title":"${if ("\"episode\"" in body) "Harbour.Lights.S01E02.2160p.WEB-DL-BIG" else "Harbour.Lights.S01.1080p.WEB-DL-PACK"}","size":9000000000,"link":"l","guid":"g"},"tags":["2160p"],"mbps":20,"problems":[],"notes":[]}]}""")
            }
            path.startsWith("/api/keep") && path.endsWith("/choose") -> { keeps.add("POST ${path.removePrefix("/api/keep/")} $body"); chosen = if ("-BIG" in body) "Harbour.Lights.S01E02.2160p.WEB-DL-BIG" else null; kept = true; ok("{}") }
            path.startsWith("/api/keep") && keepOn -> {
                val key = path.removePrefix("/api/keep").trim('/')
                if (r.method != "GET") { keeps.add("${r.method} ${r.path!!.removePrefix("/api/keep/")} $body"); if (r.method == "PUT") kept = true; if (r.method == "DELETE") kept = false }
                val t = """{"key":"${key.ifEmpty { "tv:200" }}","type":"${key.substringBefore(':').ifEmpty { "tv" }}","tmdbId":200,"title":"Harbour Lights","quality":1080,"seasons":[1],"episodes":["1:2"],"ready":2,"waiting":3,"soon":1,"size":5400000000,"items":[{"key":"a","season":1,"episode":1,"state":"ready"},{"key":"b","season":1,"episode":2,"state":"${if (badChoice) "waiting" else "ready"}"${if (badChoice) ",\"stopped\":true,\"reason\":\"Missing pieces\"" else ""}${chosen?.let { ",\"release\":\"$it\"" }.orEmpty()}},{"key":"c","season":1,"episode":3,"state":"waiting","now":{"step":"copying","percent":42}}]}"""
                if (key.isEmpty()) ok("""{"ready":{"movie":true,"tv":true},"free":89000000000,"size":1900000000000,"reserve":20000000000,"titles":[$KEPT_SHOW,
                    {"key":"movie:3","type":"movie","tmdbId":3,"title":"Another Film","year":2023,"poster":"/p3.png","quality":2160,"ready":1,"size":18200000000,"items":[{"key":"movie:3","state":"ready","size":18200000000}]},
                    {"key":"movie:4","type":"movie","tmdbId":4,"title":"Some Film with a Rather Long Name That Goes On","year":2024,"poster":"/p4.png","quality":1080,"waiting":1,"items":[{"key":"movie:4","state":"waiting","now":{"step":"copying","percent":64}}]}]}""")
                else ok("""{"canChange":true,"driveReady":true,"title":${if (kept) t else "null"}}""")
            }
            path.startsWith("/api/auth/users") -> {
                if (r.method != "GET") userCalls.add(r.method + " " + body)
                if (r.method == "GET") ok("""[{"id":"1","username":"sam","role":"admin"},{"id":"2","username":"guest","role":"user","shared":true,"limits":{"maxHeight":1080,"maxMbps":15}}]""")
                else ok("""{"id":"2","username":"guest","role":"user","shared":true,"home":${userCalls.any { "\"home\":true" in it }},"limits":{"maxHeight":${if ("\"maxHeight\":720" in body) 720 else 1080},"maxMbps":15}}""")
            }
            path.startsWith("/api/config/") -> ok("""{"isConfigured":true,"baseUrl":"http://10.0.0.2:8080","hasApiKey":true}""")
            path.startsWith("/api/player-prefs/") -> path.substringAfterLast('/').let { id ->
                if (r.method == "PUT") playerPrefs[id] = JsonObject((playerPrefs[id] ?: emptyMap()) + Json.parseToJsonElement(body).jsonObject)
                ok("""{"prefs":${playerPrefs[id]}}""")
            }
            path.startsWith("/api/notices/") -> {
                val id = path.split('/')[3]
                when {
                    path.endsWith("/new") -> { noticeAsks += r.path!!; ok(noticesFor[id] ?: newNotices) }
                    path.endsWith("/stop") -> { noticeAsks += "stop"; ok("{}") }
                    else -> { if (r.method == "PUT") noticePrefs[id] = Json.parseToJsonElement(body).jsonObject; ok("""{"key":"k","prefs":${noticePrefs[id]?.get("prefs") ?: """{"episodes":true,"seasons":true,"home":true,"cinema":true}"""}}""") }
                }
            }
            path.startsWith("/api/wheels/") -> {
                val id = path.substringAfterLast('/')
                when (r.method) { "PUT" -> wheels[id] = body; "DELETE" -> wheels.remove(id) }
                ok(if (r.method == "GET") wheels.toSortedMap().values.joinToString(",", "[", "]") else """{"ok":true}""")
            }
            path.startsWith("/api/tab-order/") -> ok("""{"order":["library","shows","movies","infinidysk"]}""")
            path.startsWith("/api/startup-screen/") -> ok("""{"id":"library"}""")
            path.endsWith("/releases") -> ok("""{"errors":["Indexer 2: timed out"],"releases":[${(1..6).joinToString(",") { """{${if (it == 1) """"failed":{"reason":"Missing pieces","at":${System.currentTimeMillis() - 3 * 86_400_000L}},""" else ""}"release":{"service":"indexer1","indexerName":"Indexer 1","title":"Some.Title.2024.${if (it < 4) "2160p" else "1080p"}.BluRay.x265-GRP$it","size":${it * 9_000_000_000},"link":"x$it","guid":"g$it","pubDate":${System.currentTimeMillis() - it * 90_000_000L},"grabs":${it * 40}},"tags":["2160p","Remux","TrueHD"],"mbps":${it * 11},"problems":[${if (it == 6) "\"Too big for this device\"" else ""}],"notes":[]}""" }}]}""")
            path.endsWith("/failed") -> { failed += body; ok("""{"ok":true}""") }
            path.endsWith("/start/job1") && playing != null -> ok(playing!!)
            path.endsWith("/start") -> { starts += body; ok("""{"id":"job1"}""") }
            path.endsWith("/start/job1") -> ok("""{"step":"linking","attempt":1,"title":"Some.Title","done":true,"stream":{"url":"${web.url("/video.mkv")}","fileName":"Some.Title.2024.2160p.mkv","size":42000000000,"path":"/x/Some.Title.mkv","release":{"service":"indexer1","title":"Some.Title.2024","link":"x1"}}}""")
            path.endsWith("/probe") -> ok("""{"duration":2700,"bitrate":52000000,"video":{"codec":"hevc","width":3840,"height":2160,"hdr":true},"audio":[{"index":0,"codec":"truehd","language":"eng","channels":8}],"subs":[],"chapters":[{"start":0,"end":600,"title":"Opening"},{"start":600,"end":1500,"title":"Middle"},{"start":1500,"end":2700,"title":"End"}],"gpu":false}""")
            path.startsWith("/api/ratings/") -> ok("""{"imdb":8.1,"tomatoes":91,"popcorn":88,"metacritic":74,"mdblist":true}""")
            path == "/api/segments" -> ok("""{"intro":{"start":0,"end":60},"source":"IntroDB"}""")
            path.startsWith("/video") -> MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.NO_RESPONSE)
            else -> ok("{}")
        }
    }

    fun start() {
        web.dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest) = runCatching { answer(request) }.getOrElse { MockResponse().setResponseCode(500).setBody("""{"error":"fake server: $it"}""") }.apply { adminLimits?.let { setHeader("X-WalkerFlix-Limits", it); setHeader("X-WalkerFlix-No-DTS", when (noDts) { true -> "1"; false -> "0"; null -> "-" }) } } }
        web.start()
    }

    /** Pictures never leave the machine: every TMDB image is a flat colour. */
    fun fakeImages() {
        Http.client = Http.client.newBuilder().cache(null).addInterceptor(Interceptor { chain ->
            val url = chain.request().url
            if (url.host == web.hostName || url.host == "localhost" || url.host == "127.0.0.1") return@Interceptor chain.proceed(chain.request())
            val img = Bitmap.createBitmap(60, if (url.encodedPath.contains("/b") || url.encodedPath.contains("/s")) 34 else 90, Bitmap.Config.ARGB_8888)
            img.eraseColor(Color.HSVToColor(floatArrayOf((url.encodedPath.hashCode() and 255) * 360 / 255f, 0.5f, 0.55f)))
            val png = ByteArrayOutputStream().also { img.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK").body(png.toResponseBody("image/png".toMediaType())).build()
        }).build()
    }

    companion object {
        private val TITLE = Regex("^/(tv|movie)/\\d+$")
        const val IN_SET = 3
        private val EXTRAS = setOf("images", "external_ids", "release_dates", "content_ratings", "credits", "aggregate_credits", "keywords", "watch/providers")
        val NAMES = listOf("Harbour Lights", "The Long Weekend", "Night Shift", "Copper Creek", "Second Orbit", "Paper Planes", "The Understudy", "Saltwater", "North of Nowhere", "Glass House", "A Quiet Town")
    }
}

/** A show with one season all here and one on its way. */
private const val KEPT_SHOW = """{"key":"tv:200","type":"tv","tmdbId":200,"title":"Harbour Lights","year":2024,"poster":"/p2.png","quality":1080,"seasons":[1,2],"ready":4,"waiting":2,"soon":1,"size":8600000000,"items":[{"key":"tv:200:1:1","season":1,"episode":1,"name":"Episode name 1","state":"ready","size":2100000000},{"key":"tv:200:1:2","season":1,"episode":2,"name":"Episode name 2","state":"ready","size":2100000000},{"key":"tv:200:1:3","season":1,"episode":3,"name":"Episode name 3","state":"ready","size":2100000000},{"key":"tv:200:2:1","season":2,"episode":1,"name":"The Return","state":"ready","size":2300000000},{"key":"tv:200:2:2","season":2,"episode":2,"name":"Fog","state":"waiting","now":{"step":"copying","percent":42}},{"key":"tv:200:2:3","season":2,"episode":3,"name":"Low Tide","state":"waiting","reason":"Missing pieces","stopped":true},{"key":"tv:200:2:4","season":2,"episode":4,"name":"Beacon","state":"soon"}]}"""
