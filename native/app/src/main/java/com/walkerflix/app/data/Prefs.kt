package com.walkerflix.app.data

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import java.io.File
import java.util.Locale

/** How a profile likes its video: quality limits, subtitles, languages and auto-play. Follows the profile onto every device. */
@Serializable
data class PlayerPrefs(
    val subSize: String = "normal", // xsmall | small | normal | large | huge
    val subColor: String = "white", // white | yellow
    val subLook: String = "outline", // outline | shadow | box
    val subPos: String = "bottom", // bottom | raised
    /** Start the next episode by itself, this many seconds after Up next appears. */
    val autoPlay: Boolean = true,
    val nextAfter: Int = 10,
    /** "Are you still watching?" after this many episodes with nobody touching anything. 0 = never. */
    val stillAfter: Int = 3,
    /** English, until another is picked in the player. */
    val audioLang: String? = "en",
    /** Play passes over releases without sound in this language. "any" = don't check. */
    val needAudio: String = "en",
    /** "off", "forced" (foreign parts only) or a language code. */
    val subs: String = "en",
    /** Switch the TV to the video's frame rate. Off unless asked for: most TVs go black for a few seconds each time.
     *  (Until 0.3.21 it was saved as "matchFps" and on for everyone.) */
    @SerialName("fitFps") val matchFps: Boolean = false,
    /** Limits for what Play picks. 0 = no limit. */
    val maxHeight: Int = 0,
    val maxMbps: Int = 0,
    /** The same two on mobile data. -1 = as on Wi-Fi. */
    val cellHeight: Int = AS_WIFI,
    val cellMbps: Int = AS_WIFI,
) {
    /** With this device's own limits, if it has any. */
    fun limited(here: HereLimits?) = copy(maxHeight = here?.maxHeight ?: maxHeight, maxMbps = here?.maxMbps ?: maxMbps, cellHeight = here?.cellHeight ?: cellHeight, cellMbps = here?.cellMbps ?: cellMbps)
    /** It has limits of its own for mobile data. */
    val hasMobile get() = cellHeight != AS_WIFI || cellMbps != AS_WIFI
    /** As it plays on mobile data. */
    fun onMobile() = copy(maxHeight = if (cellHeight != AS_WIFI) cellHeight else maxHeight, maxMbps = if (cellMbps != AS_WIFI) cellMbps else maxMbps)
    val scale get() = when (subSize) { "xsmall" -> 0.6f; "small" -> 0.8f; "large" -> 1.3f; "huge" -> 1.6f; else -> 1f }
}
const val AS_WIFI = -1
const val SUBS_OFF = "off"
const val SUBS_FORCED = "forced"

val SUB_SIZES = listOf("xsmall" to "Extra small", "small" to "Small", "normal" to "Normal", "large" to "Large", "huge" to "Huge")
val SUB_COLORS = listOf("white" to "White", "yellow" to "Yellow")
val SUB_LOOKS = listOf("outline" to "Outline", "shadow" to "Shadow", "box" to "Dark box")
val SUB_POSITIONS = listOf("bottom" to "Bottom", "raised" to "Higher up")
val NEXT_AFTER = listOf(5, 10, 15, 20, 30).map { it to "$it seconds" }
val STILL_AFTER = listOf(1 to "After 1 episode") + listOf(2, 3, 4, 5, 6, 8, 10).map { it to "After $it episodes" } + (0 to "Never")
val HEIGHTS = listOf(0 to "Best for this screen", 2160 to "4K", 1080 to "1080p", 720 to "720p")
val BITRATES = listOf(
    0 to "No limit",
    80 to "80 Mbps (most 4K remuxes)",
    40 to "40 Mbps (4K encodes, 1080p remuxes)",
    20 to "20 Mbps (1080p Blu-ray encodes)",
    10 to "10 Mbps (1080p web)",
    5 to "5 Mbps (720p, mobile data)",
)

/** What a limit for mobile data can be: any of those, or as on Wi-Fi. */
fun forMobile(options: List<Pair<Int, String>>) = listOf(AS_WIFI to "Same as Wi-Fi") + options

/** Settings > Audio language (the web's src/lib/subtitlePrefs.ts has the same list). */
const val AUDIO_ANY = "any"
val AUDIO_LANGS by lazy { listOf(AUDIO_ANY to "Any (don’t check)") + "en ar zh cs da nl fi fr de el he hi hu id it ja ko no pl pt ro ru es sv th tr uk vi".split(' ').map { it to languageName(it) } }

/** What the admin set for this device (Settings > Admin). 0 = up to the device. `cell...`: it stands in for the mobile data ones too. */
@Serializable
data class AdminSet(val noDts: Boolean? = null, val maxHeight: Int = 0, val maxMbps: Int = 0, val cellHeight: Boolean = false, val cellMbps: Boolean = false) {
    /** In words, for Settings to show in place of the device's own. Null where it's up to the device. */
    val heightText get() = if (maxHeight >= 2160) "4K" else if (maxHeight > 0) "${maxHeight}p" else null
    val mbpsText get() = if (maxMbps > 0) "$maxMbps Mbps" else null
    fun over(p: PlayerPrefs) = p.copy(maxHeight = if (maxHeight > 0) maxHeight else p.maxHeight, maxMbps = if (maxMbps > 0) maxMbps else p.maxMbps, cellHeight = if (cellHeight) AS_WIFI else p.cellHeight, cellMbps = if (cellMbps) AS_WIFI else p.cellMbps)
}

/** Settings that belong to this device, not to a profile. */
class DevicePrefs(ctx: Context) {
    private val prefs = ctx.getSharedPreferences("device", Context.MODE_PRIVATE)
    private inline fun <reified T> read(key: String, default: T): T =
        prefs.getString(key, null)?.let { runCatching { json.decodeFromString<T>(it) }.getOrNull() } ?: default

    /** What this device had before these settings moved to the profile (0.3.6): a profile's starting point, once. */
    val old: PlayerPrefs by lazy {
        val limits = read("playback", OldLimits())
        read("player", PlayerPrefs()).copy(
            audioLang = prefs.getString("audioLang", null) ?: "en", subs = prefs.getString("subs", null) ?: "en",
            maxHeight = limits.maxHeight ?: 0, maxMbps = limits.maxMbps ?: 0,
        )
    }

    /** Region for streaming services and New to Watch at Home (Settings > TMDB). */
    private val _region = MutableStateFlow(prefs.getString("region", null) ?: homeRegion())
    val region: StateFlow<String> = _region
    /** Never send DTS out of this device: a TV can say it takes DTS when the soundbar on it doesn't. */
    private val _noDts = MutableStateFlow(prefs.getBoolean("noDts", false))
    /** Chosen on this device. */
    val ownNoDts: StateFlow<Boolean> = _noDts
    fun setNoDts(v: Boolean) { _noDts.value = v; prefs.edit().putBoolean("noDts", v).apply(); onOwn() }
    /** This app on this device, so the server knows it when it signs in again instead of listing it twice. The same after it's put in again. */
    val unit: String by lazy {
        val android = runCatching { android.provider.Settings.Secure.getString(ctx.contentResolver, android.provider.Settings.Secure.ANDROID_ID) }.getOrNull()?.takeIf { it.isNotEmpty() }
        val id = android ?: prefs.getString("unit", null) ?: java.util.UUID.randomUUID().toString().also { prefs.edit().putString("unit", it).apply() }
        java.security.MessageDigest.getInstance("SHA-256").digest("${ctx.packageName}|${com.walkerflix.app.BuildConfig.TV}|$id".toByteArray()).joinToString("") { "%02x".format(it) }
    }
    /** Something set on this device changed (AppState.tellOwn). */
    var onOwn: () -> Unit = {}
    /** Chosen by the admin, and used instead of this device's own. Every answer from the server says, and it's remembered for the next start. */
    private val _admin = MutableStateFlow(read("admin", AdminSet()))
    val admin: StateFlow<AdminSet> = _admin
    fun setAdmin(noDts: Boolean?, limits: String) {
        val l = limits.split(',').mapNotNull { it.toIntOrNull() }.takeIf { it.size == 4 } ?: listOf(0, 0, 0, 0)
        val new = AdminSet(noDts, l[0], l[1], l[2] == 1, l[3] == 1)
        if (_admin.value != new) { _admin.value = new; prefs.edit().putString("admin", json.encodeToString(new)).apply() }
    }
    val noDts get() = _admin.value.noDts ?: _noDts.value
    fun setRegion(v: String) { _region.value = v; prefs.edit().putString("region", v).apply() }
}

/** A profile's quality limits for this device only. 0 = no limit; null = whatever the profile has everywhere. */
@Serializable
data class HereLimits(val maxHeight: Int? = null, val maxMbps: Int? = null, val cellHeight: Int? = null, val cellMbps: Int? = null) {
    val none get() = maxHeight == null && maxMbps == null && cellHeight == null && cellMbps == null
}

@Serializable
private data class OldLimits(val maxHeight: Int? = null, val maxMbps: Int? = null)

/** The active profile's player settings, saved on the server (with a copy here for when it can't be reached). */
class ProfilePrefs(ctx: Context, private val api: Api, private val session: Session, private val device: DevicePrefs, private val mobileData: () -> Boolean = { false }) {
    private val store = ctx.getSharedPreferences("profilePlayer", Context.MODE_PRIVATE)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val lock = Mutex() // saves go in order, and reads wait for them
    private val _value = MutableStateFlow(PlayerPrefs())
    val value: StateFlow<PlayerPrefs> = _value
    /** Quality limits kept on this device, which win over the profile's. Null = it has none. */
    private val _here = MutableStateFlow<HereLimits?>(null)
    val here: StateFlow<HereLimits?> = _here
    private val now get() = device.admin.value.over(_value.value.limited(_here.value))
    /** What Play goes by just now. */
    val limits get() = now.let { if (onMobile) it.onMobile() else it }
    /** The limits for mobile data are the ones that count. */
    val onMobile get() = now.hasMobile && mobileData()
    fun hereFor(id: String): HereLimits? = store.getString("here|" + key(id), null)?.let { runCatching { json.decodeFromString<HereLimits>(it) }.getOrNull() }?.takeIf { !it.none }
    fun setHere(l: HereLimits?, id: String? = profile) {
        val own = l?.takeIf { !it.none }
        if (id == profile) _here.value = own
        store.edit().apply { if (id != null) { if (own == null) remove("here|" + key(id)) else putString("here|" + key(id), json.encodeToString(own)) } }.apply()
        device.onOwn()
    }
    /** Changes the limits wherever they're kept now. */
    fun setLimits(change: (PlayerPrefs) -> PlayerPrefs) {
        if (_here.value == null) return set(change(_value.value))
        keepHere(change(_value.value.limited(_here.value)))
    }
    /** From here on this device has its own, starting from these. */
    fun keepHere(p: PlayerPrefs) = setHere(HereLimits(p.maxHeight, p.maxMbps, p.cellHeight, p.cellMbps))
    private var profile: String? = null
    private var onServer = false // this profile has settings saved, so only changes need sending
    private var edits = 0

    // Every account's first profile is called "default", so the account is part of the name.
    private fun key(id: String) = "${session.server}|${session.username}|$id"
    private fun keep(id: String, p: PlayerPrefs) = store.edit().putString(key(id), json.encodeToString(p)).apply()

    suspend fun load(id: String) {
        profile = id
        onServer = false
        edits++
        _here.value = hereFor(id)
        _value.value = store.getString(key(id), null)?.let { runCatching { json.decodeFromString<PlayerPrefs>(it) }.getOrNull() } ?: device.old
        refresh()
    }

    /** Reads them again: another device may have changed them. Never holds things up for long. */
    suspend fun refresh() {
        val id = profile ?: return
        withTimeoutOrNull(3000) {
            lock.withLock {
                val at = edits
                val r = runCatching { api.raw("GET", "/api/player-prefs/$id").jsonObject["prefs"] }.getOrNull() ?: return@withLock
                if (id != profile || at != edits) return@withLock
                val saved = (r as? JsonObject)?.let { runCatching { json.decodeFromJsonElement<PlayerPrefs>(it) }.getOrNull() }
                onServer = saved != null
                _value.value = saved ?: device.old
                keep(id, _value.value)
            }
        }
    }

    fun set(p: PlayerPrefs) {
        val before = json.encodeToJsonElement(_value.value).jsonObject
        val all = json.encodeToJsonElement(p).jsonObject
        val changed = JsonObject(all.filter { (k, v) -> before[k] != v })
        if (changed.isEmpty()) return
        _value.value = p
        edits++
        val id = profile ?: return
        keep(id, p)
        // The first save for a profile sends everything, so it's the same everywhere from then on.
        scope.launch {
            lock.withLock {
                val here = id == profile
                if (runCatching { api.raw("PUT", "/api/player-prefs/$id", if (onServer && here) changed else all) }.isSuccess && id == profile) onServer = true
            }
        }
    }
}

/** The English name of a language code ("eng" -> "English"). */
fun languageName(code: String?): String {
    if (code.isNullOrBlank() || code == "und") return ""
    val n = Locale.forLanguageTag(code).getDisplayLanguage(Locale.ENGLISH)
    return if (n.isBlank() || n.equals(code, true)) code.uppercase() else n
}

/** Files say "eng", track lists often "en" - the same language. */
fun sameLang(a: String?, b: String?): Boolean {
    if (a.isNullOrBlank() || b.isNullOrBlank()) return false
    fun n(x: String): String {
        val l = x.lowercase().split('-', '_')[0]
        val alt = mapOf("fre" to "fra", "ger" to "deu", "dut" to "nld", "chi" to "zho", "gre" to "ell", "mao" to "mri", "nob" to "nor", "cze" to "ces", "rum" to "ron", "per" to "fas", "ice" to "isl")[l] ?: l
        return runCatching { Locale.forLanguageTag(alt).isO3Language }.getOrNull()?.ifEmpty { null }?.let { if (it == "nob") "nor" else it } ?: alt
    }
    return n(a) == n(b)
}

/** Takes the other file's place. Windows, where the tests run, won't rename over one. */
fun File.replaces(old: File): Boolean = renameTo(old) || (old.delete() && renameTo(old))

/** Small JSON files kept on the device, written a moment after the last change. */
/** Where the device is, by its time zone: plenty of phones here are set to English (United States), and kids profiles go by this region's ratings. */
fun homeRegion(zone: String = java.util.TimeZone.getDefault().id): String =
    runCatching { android.icu.util.TimeZone.getRegion(zone) }.getOrNull()?.takeIf { it.length == 2 } ?: Locale.getDefault().country.ifEmpty { "US" }

class DiskCache(ctx: Context) {
    val dir = File(ctx.filesDir, "cache").apply { mkdirs() }
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val jobs = HashMap<String, Job>()

    inline fun <reified T> read(name: String): T? =
        runCatching { json.decodeFromString<T>(File(dir, "$name.json").readText()) }.getOrNull()

    inline fun <reified T> write(name: String, crossinline value: () -> T) = schedule(name) {
        runCatching {
            val tmp = File(dir, "$name.tmp")
            tmp.writeText(json.encodeToString(value()))
            tmp.replaces(File(dir, "$name.json"))
        }
    }

    @Synchronized
    fun schedule(name: String, work: () -> Unit) {
        jobs[name]?.cancel()
        jobs[name] = scope.launch { delay(1000); work() }
    }
}
