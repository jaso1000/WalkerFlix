package com.walkerflix.app.data

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.walkerflix.app.BuildConfig
import com.walkerflix.app.MainActivity
import com.walkerflix.app.R
import com.walkerflix.app.WalkerFlixApp
import com.walkerflix.app.search.OPEN_TITLE
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import okhttp3.Request

/** What a profile hears about, on every device (server/src/notices.ts). */
@Serializable
data class NoticePrefs(val episodes: Boolean = true, val seasons: Boolean = true, val home: Boolean = true, val cinema: Boolean = true)
@Serializable
data class Notice(val id: Long, val title: String, val body: String, val type: String, val tmdbId: Int, val season: Int? = null, val poster: String? = null)
@Serializable
private data class NewNotices(val last: Long = 0, val notices: List<Notice> = emptyList(), val name: String? = null)

/**
 * Settings > Notifications on a phone. The server works out what's new; this phone asks it now and then,
 * also with the app closed. (Being told at once would take a Google account for every server.)
 */
class Notices(private val ctx: Context, private val app: AppState) {
    private val prefs = ctx.getSharedPreferences("notices", Context.MODE_PRIVATE)
    /** By account, so another sign-in doesn't get these. */
    private fun key(profile: String) = "on|${app.account}|$profile"
    private val mine get() = prefs.all.keys.filter { it.startsWith("on|${app.account}|") }

    fun isOn(profile: String) = prefs.contains(key(profile)) && allowed
    /** Also about new versions of the app itself. */
    var versions: Boolean
        get() = prefs.getBoolean("versions", true)
        set(v) = prefs.edit().putBoolean("versions", v).apply()
    val allowed get() = NotificationManagerCompat.from(ctx).areNotificationsEnabled() && (Build.VERSION.SDK_INT < 33 || ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)

    suspend fun load(profile: String): NoticePrefs = json.decodeFromJsonElement(app.api.raw("GET", "/api/notices/$profile").jsonObject["prefs"]!!)
    suspend fun save(profile: String, p: NoticePrefs) {
        app.api.raw("PUT", "/api/notices/$profile", buildJsonObject { put("prefs", json.encodeToJsonElement(p)); put("region", app.prefs.region.value) })
    }

    suspend fun turnOn(profile: String, p: NoticePrefs) {
        save(profile, p)
        // From here on: not what came out before.
        val now = app.api.get<NewNotices>("/api/notices/$profile/new")
        prefs.edit().putLong(key(profile), now.last).apply()
        plan()
    }
    suspend fun turnOff(profile: String) {
        prefs.edit().remove(key(profile)).apply()
        plan()
        runCatching { app.api.raw("POST", "/api/notices/$profile/stop") }
    }

    fun plan() {
        if (BuildConfig.TV) return
        val jobs = ctx.getSystemService(JobScheduler::class.java)
        if (mine.isEmpty()) return jobs.cancel(JOB)
        if (jobs.allPendingJobs.any { it.id == JOB && it.intervalMillis == EVERY }) return
        runCatching { jobs.schedule(JobInfo.Builder(JOB, ComponentName(ctx, NoticeJob::class.java)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(EVERY).setPersisted(true).build()) }
    }

    /** Asks for every profile that has it on here, and shows what's new. False: try again soon. */
    suspend fun look(): Boolean {
        if (!allowed || !app.session.signedIn) return true
        var ok = true
        val keys = mine
        // By title, then whose list it's on: one notification each, however many lists that is.
        val news = LinkedHashMap<String, LinkedHashMap<String, Notice>>()
        val names = HashMap<String, String>()
        val upTo = HashMap<String, Long>()
        for (k in keys) {
            val profile = k.substringAfterLast('|')
            val after = prefs.getLong(k, 0)
            try {
                val r = app.api.get<NewNotices>("/api/notices/$profile/new?after=$after")
                r.name?.let { names[profile] = it }
                r.notices.takeLast(MOST).forEach { news.getOrPut("${it.type}:${it.tmdbId}") { LinkedHashMap() }[profile] = it }
                upTo[k] = r.last
            } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) {
                // That profile is gone, or it's a server from before notifications.
                if ((e as? ApiError)?.status == 404) prefs.edit().remove(k).apply() else ok = false
            }
        }
        for (whose in news.values) {
            // Only one profile has it on here: there's nobody to tell apart.
            val text = if (keys.size < 2) whose.values.last().body
            else whose.entries.groupBy({ it.value.body }, { names[it.key] }).map { (body, who) -> listOfNotNull(together(who.filterNotNull()), body).joinToString(" · ") }.joinToString("\n")
            show(whose.values.last().copy(body = text))
        }
        for ((k, last) in upTo) if (prefs.contains(k)) prefs.edit().putLong(k, last).apply()
        if (versions && mine.isNotEmpty()) {
            app.updates.look()
            app.updates.newer.value?.takeIf { it.version != prefs.getString("told", null) }?.let {
                prefs.edit().putString("told", it.version).apply()
                post("version", 1, "New update available", "WalkerFlix ${it.version} · Tap to see what’s new", Intent(ctx, MainActivity::class.java).setAction(OPEN_UPDATES))
            }
        }
        return ok
    }

    /** "Sam", "Sam and Alex", "Sam, Alex and Jo". */
    private fun together(names: List<String>) = if (names.size < 2) names.firstOrNull() else names.dropLast(1).joinToString(", ") + " and " + names.last()

    private suspend fun show(n: Notice) {
        val art = withContext(Dispatchers.IO) { runCatching { Img.poster(n.poster)?.let { u -> Http.client.newCall(Request.Builder().url(u).build()).execute().use { r -> BitmapFactory.decodeStream(r.body!!.byteStream()) } } }.getOrNull() }
        post("${n.type}:${n.tmdbId}", 2, n.title, n.body, Intent(ctx, MainActivity::class.java).setAction(OPEN_TITLE).setData(Uri.parse("walkerplay://discover/${n.type}/${n.tmdbId}${n.season?.let { "?season=$it" }.orEmpty()}")), art)
    }
    fun test() = post("test", 3, "WalkerFlix", "Notifications are working on this device.", Intent(ctx, MainActivity::class.java))

    private fun post(tag: String, id: Int, title: String, text: String, open: Intent, art: Bitmap? = null) {
        val m = NotificationManagerCompat.from(ctx)
        val channel = if (id == 1) "versions" else "releases"
        if (Build.VERSION.SDK_INT >= 26) m.createNotificationChannel(NotificationChannel(channel, if (id == 1) "New versions of WalkerFlix" else "New on My List", NotificationManager.IMPORTANCE_DEFAULT))
        val go = PendingIntent.getActivity(ctx, tag.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val note = NotificationCompat.Builder(ctx, channel).setSmallIcon(R.drawable.ic_notice).setColor(0xFF5B8CFF.toInt()).setContentTitle(title).setContentText(text).setStyle(NotificationCompat.BigTextStyle().bigText(text)).setLargeIcon(art).setContentIntent(go).setAutoCancel(true).build()
        // Turned off in between.
        try { m.notify(tag, id, note) } catch (_: SecurityException) {}
    }

    companion object {
        const val OPEN_UPDATES = "com.walkerflix.app.UPDATES"
        const val JOB = 9
        /** As often as Android allows. */
        private const val EVERY = 15 * 60_000L
        /** After a long time off, only the newest. */
        private const val MOST = 5
    }
}

/** Every 15 minutes or so, as Android sees fit: less often while the phone is asleep. */
class NoticeJob : JobService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    override fun onStartJob(p: JobParameters): Boolean {
        val app = (application as WalkerFlixApp).state
        scope.launch { val ok = runCatching { app.notices.look() }.getOrDefault(false); jobFinished(p, !ok) }
        return true
    }
    override fun onStopJob(p: JobParameters): Boolean { scope.cancel(); return true }
}
