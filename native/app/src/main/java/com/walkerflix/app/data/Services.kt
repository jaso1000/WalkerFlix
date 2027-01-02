package com.walkerflix.app.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject

/** The app's top-level sections, in their default order (src/lib/sectionMeta.ts). */
val DEFAULT_ORDER = listOf("library", "shows", "movies", "spin", "stats", "franchises", "infinidysk")
val DEFAULT_NAMES = mapOf("library" to "Home", "shows" to "TV Shows", "movies" to "Movies", "spin" to "Spin", "stats" to "Stats", "franchises" to "Franchises", "infinidysk" to "InfiniDysk", "settings" to "Settings")

/** A profile's own section settings. */
@Serializable
data class Sections(
    val order: List<String> = DEFAULT_ORDER,
    val names: Map<String, String> = emptyMap(),
    val startup: String = "library",
    val enabled: Map<String, Boolean> = emptyMap(),
    /** The admin's own profile, or one the admin turned Stats on for. */
    val stats: Boolean = false,
    /** The same, for adding to other people's lists. */
    val others: Boolean = false,
) {
    fun name(id: String) = names[id]?.takeIf { it.isNotBlank() } ?: DEFAULT_NAMES[id] ?: id
    fun isOn(service: String) = enabled[service] != false
    /** What the nav bar shows. Settings is separate. */
    fun visible(p: Profile?): List<String> {
        val kids = p?.kids != null
        return order.filter { when (it) { "stats" -> stats && !kids; "infinidysk" -> !kids && isOn("infinidysk"); else -> p?.goesWithout(it) != true } }
    }
    /** How many of them fit a phone's bar. Stats is an extra there: it doesn't push a section into More. */
    fun primary(p: Profile?) = if ("stats" in visible(p).take(5)) 5 else 4
}

/** Unknown sections dropped, missing ones put back after the section they follow by default. */
fun normaliseOrder(saved: List<String>): List<String> {
    val out = saved.filter { it in DEFAULT_ORDER }.distinct().toMutableList()
    DEFAULT_ORDER.forEachIndexed { i, id ->
        if (id !in out) {
            val prev = DEFAULT_ORDER.take(i).lastOrNull { it in out }
            out.add(if (prev == null) 0 else out.indexOf(prev) + 1, id)
        }
    }
    return out
}

data class ServiceInfo(val id: String, val label: String, val about: String, val urlHint: String? = null, val keyHint: String = "", val signup: String? = null)

val SERVICES = listOf(
    ServiceInfo("infinidysk", "InfiniDysk", "Streams releases straight from Usenet. Play uses it for every video.", "http://192.168.1.10:3000", "Its admin API key, from InfiniDysk’s own settings (not the SABnzbd one)"),
    ServiceInfo("indexer1", "Indexer 1", "Where Play searches for releases (any Newznab indexer).", "https://api.nzbgeek.info", "On your indexer’s profile page"),
    ServiceInfo("indexer2", "Indexer 2", "A second indexer. Results from all of them are combined.", "https://api.nzbgeek.info", "On your indexer’s profile page"),
    ServiceInfo("indexer3", "Indexer 3", "A third indexer.", "https://api.nzbgeek.info", "On your indexer’s profile page"),
    ServiceInfo("tmdb", "TMDB (Discover)", "Titles, artwork and everything you browse.", null, "Free: themoviedb.org/settings/api", "https://www.themoviedb.org/settings/api"),
    ServiceInfo("mdblist", "MDBList (ratings)", "IMDb, Rotten Tomatoes (critics and audience) and Metacritic scores on every title, with one free key.", null, "Free: mdblist.com/preferences", "https://mdblist.com/preferences/"),
    ServiceInfo("omdb", "OMDb (episode ratings)", "IMDb scores for single episodes. Without MDBList, also the IMDb, Rotten Tomatoes and Metacritic scores of films and shows.", null, "Free: omdbapi.com/apikey.aspx", "https://www.omdbapi.com/apikey.aspx"),
)

@Serializable
data class ServiceConfig(val isConfigured: Boolean = false, val baseUrl: String? = null, val hasApiKey: Boolean = false)

@Serializable
data class ServerUser(val id: String, val username: String, val role: String = "user", val createdAt: String? = null, val shared: Boolean = false, /** May use addresses on the home network. */ val home: Boolean = false, val limits: Limits = Limits())

/** What the admin allows an account (server/src/limits.ts). 0 isn't limited. */
@Serializable
data class Limits(val maxHeight: Int = 0, val maxMbps: Int = 0, val maxStreams: Int = 0) {
    /** "1080p · 15 Mbps · 2 devices" */
    val text get() = listOfNotNull(if (maxHeight > 0) "${maxHeight}p" else null, if (maxMbps > 0) "$maxMbps Mbps" else null, if (maxStreams == 1) "1 device" else if (maxStreams > 0) "$maxStreams devices" else null).joinToString(" · ")
}

/** Keep on server (server/src/keepRoutes.ts): titles saved to the server's own drive instead of streamed. */
@Serializable
data class KeptNow(val step: String = "", val percent: Int = 0)
@Serializable
data class KeptItem(val key: String, val season: Int? = null, val episode: Int? = null, val name: String? = null, val state: String = "waiting", val reason: String? = null, val size: Long = 0, val now: KeptNow? = null, /** The release someone chose didn't work. */ val stopped: Boolean = false, val release: String? = null)
@Serializable
data class KeptTitle(
    val key: String, val type: String, val tmdbId: Int, val title: String, val quality: Int = 1080, val seasons: List<Int> = emptyList(), val all: Boolean = false, val from: String? = null,
    val year: Int? = null, val poster: String? = null, val episodes: List<String> = emptyList(), val ready: Int = 0, val waiting: Int = 0, val soon: Int = 0, val size: Long = 0, val items: List<KeptItem> = emptyList(),
)
/** Which part of a title to keep (a film; a season; an episode), and what it's called, for choosing its release. */
data class KeepFor(val key: String, val title: String, val year: Int? = null, val poster: String? = null, val season: Int? = null, val episode: Int? = null)
@Serializable
data class KeepInfo(val canChange: Boolean, val driveReady: Boolean? = null, val title: KeptTitle? = null)
@Serializable
data class KeepDrives(val movie: Boolean = false, val tv: Boolean = false)
@Serializable
data class KeepAll(val ready: KeepDrives = KeepDrives(), val free: Double = 0.0, val size: Double = 0.0, val reserve: Double = 0.0, val titles: List<KeptTitle> = emptyList())

/** Settings > Watch Stats, as the server works it out (server/src/history.ts). */
@Serializable
data class WatchStats(
    val now: List<Viewing> = emptyList(), val people: List<StatsPerson> = emptyList(), val dates: List<StatsDay> = emptyList(), val total: StatsTotal = StatsTotal(),
    val movies: List<StatsTop> = emptyList(), val shows: List<StatsTop> = emptyList(), val active: List<StatsTop> = emptyList(), val devices: List<StatsTop> = emptyList(),
    val peak: StatsPeak = StatsPeak(), val daily: List<Int> = emptyList(), val weekday: List<Int> = emptyList(), val hour: List<Int> = emptyList(),
    val history: List<Viewing> = emptyList(), val more: Boolean = false, val storage: StatsStorage = StatsStorage(),
    val accounts: List<StatsAccount> = emptyList(), val byAccount: List<StatsTop> = emptyList(),
)
@Serializable
data class Viewing(
    val who: String, val type: String, val id: Int, val title: String, val season: Int? = null, val episode: Int? = null, val poster: String? = null,
    val start: Long, val end: Long, val played: Int = 0, val percent: Int = 0, val finished: Boolean = false, val device: String = "", val away: Boolean = false, val quality: String? = null,
    val position: Int = 0, val duration: Int = 0,
    /** Only for what's on now. `state` and `details` come from the player itself: missing from apps before 0.3.64. */
    val key: String = "", val state: String? = null, val details: List<List<String>>? = null,
)
@Serializable
data class WatchingNow(val now: List<Viewing> = emptyList())
@Serializable
data class StatsPerson(val key: String, val name: String)
@Serializable
data class StatsAccount(val key: String, val name: String, val people: List<StatsPerson> = emptyList())
@Serializable
data class Access(val profiles: List<String> = emptyList())
@Serializable
data class AccessChoice(val key: String, val name: String, val on: Boolean = false)
/** Someone else's list, and whether a title is on it. */
@Serializable
data class OtherList(val key: String, val name: String, val kids: String? = null, val has: Boolean = false)
/** `day` counts from 1970. */
@Serializable
data class StatsDay(val day: Long, val plays: Int = 0)
@Serializable
data class StatsTotal(val plays: Int = 0, val seconds: Int = 0, val away: Int = 0)
@Serializable
data class StatsTop(val key: String, val name: String, val seconds: Int = 0, val plays: Int = 0, val finished: Int = 0, val people: Int = 0, val last: Long = 0, val id: Int? = null, val type: String? = null, val poster: String? = null)
@Serializable
data class StatsPeak(val streams: Int = 0)
@Serializable
data class StatsStorage(val viewings: Int = 0, val bytes: Long = 0)

@Serializable
data class SessionState(val state: String = "", val username: String? = null, val role: String? = null, val shared: Boolean = false, val limits: Limits = Limits(), /** Only this profile, on this device. */ val lock: DeviceProfile? = null)

/** Settings > Admin (server/src/adminRoutes.ts): what's going on, and every signed-in device. */
@Serializable data class DeviceProfile(val id: String, val name: String = "")
@Serializable
data class AdminDevice(
    val id: String, val name: String = "", /** What it says it is. */ val model: String = "", val kind: String = "", val version: String? = null, val seen: Long = 0, val away: Boolean? = null,
    val account: String = "", val profile: String? = null, val profiles: List<DeviceProfile> = emptyList(), val lock: DeviceProfile? = null,
    /** The limits are a preference: something bigger still plays when that's all there is. */ val prefer: Boolean = false, /** What's set on the device itself. */ val own: DeviceOwn? = null,
    val limits: Limits = Limits(), /** Used instead away from home. 0 is the same as at home. */ val awayLimits: Limits = Limits(), val limitText: String = "", /** Null: up to the device. */ val noDts: Boolean? = null, val blocked: Boolean = false, /** The one you're using. */ val here: Boolean = false, val watching: String? = null,
    /** Left over from an earlier sign-in, or not used for a week (server/src/devices.ts). */ val old: Boolean = false,
)
/** `only`: for this device, not everywhere that profile is used. */
@Serializable data class OwnLimits(val id: String, val name: String = "", val text: String = "", val only: Boolean = false)
@Serializable data class DeviceOwn(val known: Boolean = false, val noDts: Boolean = false, /** What it goes by where the admin set nothing, as the profile using it. */ val now: HereLimits? = null, val profiles: List<OwnLimits> = emptyList())
@Serializable
data class AdminWatching(val key: String = "", val who: String = "", val title: String = "", val type: String = "", val season: Int? = null, val episode: Int? = null, val device: String = "", val state: String? = null, val percent: Int = 0, val away: Boolean = false)
@Serializable
data class AdminKept(val free: Double = 0.0, val size: Double = 0.0, val titles: Int = 0, val saving: Int = 0, val stuck: Int = 0)
@Serializable
data class AdminState(val watching: List<AdminWatching> = emptyList(), val kept: AdminKept = AdminKept(), val accounts: Int = 1, val devices: List<AdminDevice> = emptyList(), /** Only the Windows server updates itself. */ val server: ServerUpdate? = null)
/** `newest` is one that's newer than `version`. `failed`: why the last try didn't work, `wrong`: why it couldn't look. */
@Serializable
data class ServerUpdate(val version: String = "", val newest: String? = null, val auto: Boolean = false, val busy: Boolean = false, val step: String? = null, val failed: String? = null, val wrong: String? = null)

/** `locked`: needs the password it was made with. `here` and `there`: in the server's own folder, the second one, or both. */
@Serializable
data class Backup(val id: String, val at: Long = 0, val version: String = "", val kind: String = "", val size: Double = 0.0, val locked: Boolean = false, val here: Boolean = true, val there: Boolean = false)
/** `ready`: there is a second folder. `on`: copies go there. */
@Serializable
data class SecondFolder(val ready: Boolean = false, val on: Boolean = false, val wrong: String? = null)
@Serializable
data class Backups(val auto: Boolean = false, /** Why the last one failed. */ val wrong: String? = null, val second: SecondFolder = SecondFolder(), val list: List<Backup> = emptyList(), /** The one just uploaded. */ val id: String? = null)

/** Titles sorted into other profiles: `to` is who each belongs to. */
data class TitleMove(val type: String, val tmdbId: Int, val to: List<String>)

@Serializable
data class ImportResult(
    val movies: Int = 0, val shows: Int = 0, val plexTitles: Int = 0, val watched: Int = 0, val inProgress: Int = 0,
    val addedToList: Int = 0, val progressUpdated: Int = 0, val warnings: List<String> = emptyList(),
)

data class EpisodeRatings(val rated: String? = null, val imdb: Double? = null)
/** Out of 100, but IMDb's is out of 10. `popcorn` is Rotten Tomatoes' audience. */
@Serializable
data class Ratings(val imdb: Double? = null, val tomatoes: Int? = null, val popcorn: Int? = null, val metacritic: Int? = null, /** MDBList asks to be named. */ val mdblist: Boolean = false)

// ---- InfiniDysk (read-only status through the proxy) ----
@Serializable data class DyskRead(val id: String? = null, val path: String = "", val bps: Double = 0.0, val position: Double = 0.0, val size: Double = 0.0, val stalls: Int = 0)
@Serializable data class DyskProviderLive(val key: String = "", val name: String = "", val live: Int = 0, @SerialName("max_connections") val max: Int = 0, val bps: Double = 0.0, val failures: Int = 0)
@Serializable data class DyskImport(val id: String = "", val name: String? = null, val percent: Double? = null, val step: String? = null)
@Serializable data class DyskLive(@SerialName("fetch_bps") val fetchBps: Double = 0.0, val reads: List<DyskRead> = emptyList(), val providers: List<DyskProviderLive> = emptyList(), val imports: List<DyskImport> = emptyList())
@Serializable data class DyskTotals(
    val served: Double = 0.0, val fetched: Double = 0.0, val reads: Int = 0, val stalls: Int = 0,
    @SerialName("first_byte_ms_avg") val firstByteMs: Double? = null, @SerialName("peak_fetch_bps") val peakBps: Double = 0.0, val imports: Int = 0, @SerialName("import_failures") val importFailures: Int = 0,
)
@Serializable data class DyskPastRead(val path: String = "", val served: Double = 0.0, val stalls: Int = 0, @SerialName("first_byte_ms") val firstByteMs: Double? = null)
@Serializable data class DyskOverview(val totals: DyskTotals? = null, val lifetime: DyskTotals? = null, val reads: List<DyskPastRead> = emptyList())
@Serializable data class DyskQueueItem(val id: String = "", val name: String = "", val status: String = "", @SerialName("total_bytes") val totalBytes: Double = 0.0, @SerialName("last_error") val lastError: String? = null)
@Serializable data class DyskHealthCount(val state: String = "", val files: Int = 0)
@Serializable data class DyskProblem(@SerialName("item_id") val id: String = "", val name: String = "", val path: String = "", val reason: String? = null, @SerialName("size_bytes") val size: Double = 0.0)
@Serializable data class DyskProblems(val files: List<DyskProblem> = emptyList(), val total: Int = 0, @SerialName("in_progress") val inProgress: Int = 0)
@Serializable data class DyskMount(val mounted: Boolean = false, val reason: String? = null)
@Serializable data class DyskCache(@SerialName("used_bytes") val used: Double = 0.0, @SerialName("limit_bytes") val limit: Double = 0.0)
@Serializable data class DyskUpdate(val version: String? = null)
@Serializable data class DyskStatus(
    val version: String = "", @SerialName("started_ms") val startedMs: Double = 0.0, val mount: DyskMount? = null, @SerialName("disk_cache") val cache: DyskCache? = null,
    val update: DyskUpdate? = null,
)
@Serializable data class DyskProviderStatus(val id: String = "", val name: String? = null, val state: String = "", val error: String? = null)

/** Service settings, users and everything else the settings screens and InfiniDysk page ask the server. */
class Services(private val api: Api, private val servicesProfile: () -> String, private val profileId: () -> String) {
    private suspend fun proxy(service: String, path: String, params: Map<String, String> = emptyMap(), override: Pair<String, String>? = null): JsonElement =
        api.raw("POST", "/api/proxy/${servicesProfile()}/$service", buildJsonObject {
            put("path", path)
            put("method", "GET")
            putJsonObject("params") { params.forEach { (k, v) -> put(k, v) } }
            override?.let { (url, key) -> putJsonObject("configOverride") { put("baseUrl", url); if (key.isNotEmpty()) put("apiKey", key) } }
        })

    suspend fun config(service: String): ServiceConfig = api.get("/api/config/${servicesProfile()}/$service")

    suspend fun saveConfig(service: String, baseUrl: String, apiKey: String) {
        api.raw("PUT", "/api/config/${servicesProfile()}/$service", buildJsonObject {
            put("baseUrl", baseUrl.trim().trimEnd('/'))
            if (apiKey.isNotBlank()) put("apiKey", apiKey.trim())
        })
    }

    suspend fun removeConfig(service: String) { api.raw("DELETE", "/api/config/${servicesProfile()}/$service") }

    /** Test Connection with what's typed (a blank key uses the saved one). Throws what went wrong. */
    suspend fun test(service: String, baseUrl: String, apiKey: String) {
        val o = baseUrl.trim().trimEnd('/') to apiKey.trim()
        when (service) {
            "tmdb" -> proxy("tmdb", "/authentication", override = o)
            "mdblist" -> proxy("mdblist", "/user", override = o)
            "omdb" -> proxy("omdb", "", mapOf("i" to "tt0111161"), o).jsonObject.let { r ->
                if (r["Response"]?.jsonPrimitive?.contentOrNull == "False") throw ApiError(r["Error"]?.jsonPrimitive?.contentOrNull ?: "OMDb refused the key")
            }
            "infinidysk" -> proxy("infinidysk", "/api/v1/status", override = o)
            else -> api.raw("POST", "/api/play/${servicesProfile()}/test-indexer", buildJsonObject { put("service", service); put("baseUrl", o.first); put("apiKey", o.second) })
        }
    }

    /** What the server says, or [otherwise] from one that can't. No connection still throws, so it isn't taken for an answer. */
    private suspend fun <T> ask(otherwise: T, go: suspend () -> T): T =
        try { go() } catch (e: java.io.IOException) { throw e } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { otherwise }

    /** What the admin turned on for this profile. */
    private suspend fun allows(what: String, profile: String) = ask(false) { profile in api.get<Access>("/api/$what/access").profiles }

    /** The profile's sections, all asked for at once: the app waits for these to open. */
    suspend fun loadSections(): Sections = coroutineScope {
        val p = profileId()
        val names = async { ask(emptyMap()) { api.get<Map<String, String>>("/api/section-names/$p") } }
        val enabled = async { ask(emptyMap()) { api.get<Map<String, Boolean>>("/api/service-enabled/$p") } }
        val order = async { ask(emptyList()) { api.raw("GET", "/api/tab-order/$p").jsonObject["order"]?.let { json.decodeFromJsonElement<List<String>>(it) }.orEmpty() } }
        val start = async { ask(null) { api.raw("GET", "/api/startup-screen/$p").jsonObject["id"]?.jsonPrimitive?.contentOrNull } }
        val stats = async { allows("stats", p) }
        val lists = async { allows("lists", p) }
        Sections(normaliseOrder(order.await()), names.await(), start.await()?.takeIf { it in DEFAULT_ORDER } ?: "library", enabled.await(), stats.await(), lists.await())
    }

    suspend fun saveSections(old: Sections, new: Sections) {
        val p = profileId()
        if (old.names != new.names) api.raw("PUT", "/api/section-names/$p", json.encodeToJsonElement(new.names))
        if (old.enabled != new.enabled) api.raw("PUT", "/api/service-enabled/$p", json.encodeToJsonElement(new.enabled))
        if (old.order != new.order) api.raw("PUT", "/api/tab-order/$p", buildJsonObject { put("order", json.encodeToJsonElement(new.order)) })
        if (old.startup != new.startup) api.raw("PUT", "/api/startup-screen/$p", buildJsonObject { put("id", new.startup) })
    }

    // ---- Keep on server ----
    suspend fun keep(key: String): KeepInfo = api.get("/api/keep/$key")
    suspend fun kept(): KeepAll = api.get("/api/keep")
    suspend fun saveKeep(t: KeptTitle, year: Int?, poster: String?) {
        api.raw("PUT", "/api/keep/${t.key}", buildJsonObject {
            put("title", t.title); year?.let { put("year", it) }; poster?.let { put("poster", it) }; put("quality", t.quality)
            put("seasons", json.encodeToJsonElement(t.seasons)); put("all", t.all); t.from?.let { put("from", it) }
        })
    }
    suspend fun dropKeep(key: String, files: Boolean = false, season: Int? = null, episode: Int? = null) { api.raw("DELETE", "/api/keep/$key?${if (files) "files=1" else ""}${season?.let { "&season=$it" } ?: ""}${episode?.let { "&episode=$it" } ?: ""}") }
    private fun part(k: KeepFor, release: Release? = null) = buildJsonObject {
        put("title", k.title); k.year?.let { put("year", it) }; k.poster?.let { put("poster", it) }; k.season?.let { put("season", it) }; k.episode?.let { put("episode", it) }
        release?.let { put("release", json.encodeToJsonElement(it)) }
    }
    /** What there is to choose from. For a season, only releases that have all of it. */
    suspend fun keepReleases(k: KeepFor): ReleasesResult = api.post("/api/keep/${k.key}/releases", part(k))
    /** Keeps it as this release, or without one as whichever WalkerFlix picks. */
    suspend fun chooseKeep(k: KeepFor, release: Release? = null) { api.raw("POST", "/api/keep/${k.key}/choose", part(k, release)) }
    suspend fun retryKeep(key: String) { api.raw("POST", "/api/keep/$key/retry") }

    // ---- Account ----
    suspend fun me(): SessionState = api.get("/api/auth/session")
    suspend fun changePassword(current: String, next: String) {
        api.raw("POST", "/api/auth/change-password", buildJsonObject { put("currentPassword", current); put("newPassword", next) })
    }
    /** `who` is a [StatsPerson.key], or empty for everyone; `before` asks for older history. */
    suspend fun stats(days: String, who: String, search: String = "", day: Long? = null, before: Long? = null): WatchStats =
        api.get("/api/stats?days=$days&who=${java.net.URLEncoder.encode(who, "UTF-8")}&search=${java.net.URLEncoder.encode(search, "UTF-8")}${day?.let { "&day=$it" } ?: ""}&tz=${java.util.TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60_000}${before?.let { "&before=$it" } ?: ""}")
    /** Who's watching now. While this is being asked for, players report every few seconds. */
    suspend fun watchingNow(): List<Viewing> = api.get<WatchingNow>("/api/stats/now").now
    /** Tells the server how this player is doing, for Watch Stats. Returns how many ms until it wants to hear again. */
    suspend fun nowPlaying(p: Progress, state: String, position: Double, duration: Double, rows: List<Pair<String, String>>, cast: Boolean = false): Long {
        val r = api.raw("POST", "/api/watch/${profileId()}/now", buildJsonObject {
            put("type", p.type); put("tmdbId", p.tmdbId); p.season?.let { put("season", it) }; p.episode?.let { put("episode", it) }
            put("state", state); if (cast) put("cast", true); put("position", position); put("duration", duration)
            put("rows", JsonArray(rows.map { (k, v) -> JsonArray(listOf(JsonPrimitive(k), JsonPrimitive(v))) }))
        })
        (r as? JsonObject)?.get("stop")?.let { throw StoppedByAdmin(it.jsonPrimitive.content) }
        return (r as? JsonObject)?.get("again")?.jsonPrimitive?.longOrNull?.coerceAtLeast(2000) ?: 60_000
    }
    private val aside = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    fun stoppedPlaying(p: Progress) { aside.launch { runCatching { nowPlaying(p, "closed", 0.0, 0.0, emptyList()) } } }
    /** Who the admin turned something on for: "stats/viewers" or "lists/adders". */
    suspend fun accessChoices(what: String): List<AccessChoice> = api.get("/api/$what")
    suspend fun setAccess(what: String, key: String, on: Boolean): List<AccessChoice> =
        json.decodeFromJsonElement(api.raw("PUT", "/api/$what", buildJsonObject { put("key", key); put("on", on) }))
    suspend fun others(type: String, id: Int): List<OtherList> = api.get("/api/lists/${profileId()}/others?type=$type&id=$id")
    suspend fun addToOther(key: String, item: ListItem, over: Boolean = false): List<OtherList> =
        json.decodeFromJsonElement(api.raw("POST", "/api/lists/${profileId()}/others", buildJsonObject { put("key", key); if (over) put("over", true); put("item", json.encodeToJsonElement(item)) }))
    /** Everything on this kids profile's list now is fine for it. Returns how many titles that is. */
    suspend fun allowList(profile: String): Int =
        api.raw("POST", "/api/lists/allow", buildJsonObject { put("profileId", profile) }).jsonObject["count"]!!.jsonPrimitive.int
    /** The account's kids profiles, and what's hidden from each. */
    suspend fun hidden(): List<KidHidden> = api.get("/api/lists/hidden")
    suspend fun setHidden(profile: String, item: ListItem, on: Boolean): List<KidHidden> =
        json.decodeFromJsonElement(api.raw("PUT", "/api/lists/hidden", buildJsonObject { put("profileId", profile); put("item", json.encodeToJsonElement(item)); put("hidden", on) }))
    suspend fun admin(): AdminState = api.get("/api/admin")
    /** Changes what's given: `name`, `limits`, `awayLimits`, `prefer`, `noDts`, `blocked`, or `lock` (a profile's id, or JsonNull to let it go). */
    suspend fun changeDevice(id: String, vararg what: Pair<String, JsonElement>): List<AdminDevice> = json.decodeFromJsonElement(api.raw("PATCH", "/api/admin/devices/$id", JsonObject(mapOf(*what))))
    /** All the ones left over from earlier. */
    suspend fun signOutOld() = signOutDevice("old")
    suspend fun signOutDevice(id: String): List<AdminDevice> = json.decodeFromJsonElement(api.raw("DELETE", "/api/admin/devices/$id"))
    suspend fun lookForUpdate(): ServerUpdate = json.decodeFromJsonElement(api.raw("POST", "/api/admin/server/look"))
    suspend fun updateServer(): ServerUpdate = json.decodeFromJsonElement(api.raw("POST", "/api/admin/server/update"))
    suspend fun setAutoUpdate(on: Boolean): ServerUpdate = json.decodeFromJsonElement(api.raw("PUT", "/api/admin/server/auto", buildJsonObject { put("on", on) }))

    private val backupsAt = "/api/admin/backups"
    private suspend fun backups(method: String, path: String = "", body: JsonObject? = null): Backups = json.decodeFromJsonElement(api.raw(method, backupsAt + path, body))
    suspend fun backups() = backups("GET")
    suspend fun backUpNow() = backups("POST")
    suspend fun setNightly(on: Boolean) = backups("PUT", "/auto", buildJsonObject { put("on", on) })
    /** Null turns the copies off. */
    suspend fun setSecondPassword(password: String?) = backups("PUT", "/second", buildJsonObject { put("password", password) })
    suspend fun deleteBackup(id: String) = backups("DELETE", "/$id")
    /** Everyone is signed out afterwards, this device too. */
    suspend fun restoreBackup(id: String, password: String?) { api.raw("POST", "$backupsAt/$id/restore", buildJsonObject { password?.let { put("password", it) } }) }
    /** The file, locked with the password unless it's locked already. */
    suspend fun downloadBackup(id: String, password: String?, to: java.io.OutputStream) = api.download("$backupsAt/$id/download", buildJsonObject { password?.let { put("password", it) } }, to)
    suspend fun uploadBackup(file: ByteArray): Backups = json.decodeFromJsonElement(api.upload("$backupsAt/upload", file))

    /** Returns how many moved, and how many of them this profile keeps too. */
    suspend fun moveTitles(moves: List<TitleMove>): Pair<Int, Int> {
        val r = api.raw("POST", "/api/watch/${profileId()}/move", buildJsonObject {
            put("moves", JsonArray(moves.map { m -> buildJsonObject { put("type", m.type); put("tmdbId", m.tmdbId); put("to", JsonArray(m.to.map { JsonPrimitive(it) })) } }))
        }).jsonObject
        return r["moved"]!!.jsonPrimitive.int to r["copied"]!!.jsonPrimitive.int
    }
    /** Keeps this device to one profile until the account's password is typed on it, or the admin lets it go. */
    suspend fun lockDevice(profile: String) { api.raw("POST", "/api/auth/lock", buildJsonObject { put("profileId", profile) }) }
    suspend fun unlockDevice(password: String) { api.raw("POST", "/api/auth/unlock", buildJsonObject { put("password", password) }) }
    suspend fun users(): List<ServerUser> = api.get("/api/auth/users")
    suspend fun addUser(name: String, password: String, shared: Boolean, home: Boolean, limits: Limits) {
        api.raw("POST", "/api/auth/users", buildJsonObject { put("username", name.trim()); put("password", password); put("shared", shared); put("home", home); put("limits", json.encodeToJsonElement(limits)) })
    }
    suspend fun changeUser(id: String, shared: Boolean? = null, home: Boolean? = null, limits: Limits? = null, password: String? = null): ServerUser =
        json.decodeFromJsonElement(api.raw("PATCH", "/api/auth/users/$id", buildJsonObject {
            shared?.let { put("shared", it) }
            home?.let { put("home", it) }
            limits?.let { put("limits", json.encodeToJsonElement(it)) }
            password?.let { put("password", it) }
        }))
    suspend fun deleteUser(id: String) { api.raw("DELETE", "/api/auth/users/$id") }

    /** One-time import. Only the pairs that are filled in are sent; nothing here is saved. */
    suspend fun import(radarr: Pair<String, String>, sonarr: Pair<String, String>, plex: Pair<String, String>): ImportResult =
        json.decodeFromJsonElement(api.raw("POST", "/api/watch/${profileId()}/import", buildJsonObject {
            fun add(name: String, v: Pair<String, String>, key: String) {
                if (v.first.isNotBlank() && v.second.isNotBlank()) putJsonObject(name) { put("url", v.first.trim().trimEnd('/')); put(key, v.second.trim()) }
            }
            add("radarr", radarr, "apiKey")
            add("sonarr", sonarr, "apiKey")
            add("plex", plex, "token")
        }))

    // ---- Ratings ----
    private val episodeRatings = HashMap<String, EpisodeRatings>()
    /** An episode's own content rating and IMDb score, from OMDb (TMDB only rates whole shows). */
    suspend fun episodeRatings(imdbId: String, season: Int, episode: Int): EpisodeRatings {
        val key = "$imdbId|$season|$episode"
        episodeRatings[key]?.let { return it }
        val r = runCatching { proxy("omdb", "", mapOf("i" to imdbId, "Season" to "$season", "Episode" to "$episode")).jsonObject }.getOrNull() ?: return EpisodeRatings()
        fun text(k: String) = r[k]?.jsonPrimitive?.contentOrNull
        return EpisodeRatings(rated(text("Rated")), text("imdbRating")?.toDoubleOrNull()).also { episodeRatings[key] = it }
    }
    /** Put together by the server (server/src/ratingsRoutes.ts). */
    suspend fun ratings(type: String, id: Int, imdbId: String?): Ratings = api.get("/api/ratings/${profileId()}/$type/$id${imdbId?.let { "?imdb=$it" } ?: ""}")

    // ---- InfiniDysk ----
    private fun rows(e: JsonElement, vararg keys: String): JsonElement = if (e is JsonObject) keys.firstNotNullOfOrNull { e[it] } ?: kotlinx.serialization.json.JsonArray(emptyList()) else e
    suspend fun dyskLive(): DyskLive = json.decodeFromJsonElement(proxy("infinidysk", "/api/v1/live"))
    suspend fun dyskOverview(): DyskOverview = json.decodeFromJsonElement(proxy("infinidysk", "/api/v1/overview", mapOf("window" to "24h")))
    suspend fun dyskQueue(): List<DyskQueueItem> = json.decodeFromJsonElement(rows(proxy("infinidysk", "/api/v1/queue"), "items", "queue"))
    suspend fun dyskHealth(): List<DyskHealthCount> = json.decodeFromJsonElement(rows(proxy("infinidysk", "/api/v1/health/summary"), "states", "summary"))
    suspend fun dyskProblems(): DyskProblems = json.decodeFromJsonElement(proxy("infinidysk", "/api/v1/health/action-needed", mapOf("limit" to "50")))
    suspend fun dyskStatus(): DyskStatus = json.decodeFromJsonElement(proxy("infinidysk", "/api/v1/status"))
    suspend fun dyskProviders(): List<DyskProviderStatus> = json.decodeFromJsonElement(rows(proxy("infinidysk", "/api/v1/providers/status"), "providers"))
}
