package com.walkerflix.app.data

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.walkerflix.app.BuildConfig
import com.walkerflix.app.WalkerFlixApp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.security.MessageDigest

/** A release on GitHub newer than this app. */
data class Newer(val version: String, val notes: String, val url: String, val size: Long, val sha256: String)

@Serializable private data class GitHubAsset(val name: String, val size: Long = 0, val digest: String? = null, @SerialName("browser_download_url") val url: String)
@Serializable private data class GitHubRelease(@SerialName("tag_name") val tag: String, val body: String? = null, val assets: List<GitHubAsset> = emptyList())

/** "v0.3.80" is newer than "0.3.79". */
fun isNewer(tag: String, than: String): Boolean {
    fun parts(v: String): List<Int>? = v.trim().removePrefix("v").split('.').map { it.toIntOrNull() ?: return null }
    val a = parts(tag) ?: return false
    val b = parts(than) ?: return false
    for (i in 0 until maxOf(a.size, b.size)) (a.getOrElse(i) { 0 } - b.getOrElse(i) { 0 }).let { if (it != 0) return it > 0 }
    return false
}

/**
 * Settings > App Updates: fetches the newest release from GitHub and hands it to Android to install.
 * Android asks first, and refuses anything not signed with the same key as this app.
 */
class Updates(private val ctx: Context) {
    companion object { const val RELEASES = "https://api.github.com/repos/jaso1000/WalkerFlix/releases/latest" }
    /** Where to ask, and what this version is called. Tests change them. */
    internal var source = RELEASES
    internal var current = BuildConfig.VERSION_NAME

    sealed interface State {
        data object Idle : State
        data class Fetching(val done: Float) : State
        /** Android is asking, or putting it in. */
        data object Installing : State
        data class Failed(val why: String) : State
    }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val _newer = MutableStateFlow<Newer?>(null)
    val newer: StateFlow<Newer?> = _newer
    private val _state = MutableStateFlow<State>(State.Idle)
    val state: StateFlow<State> = _state
    private var lookedAt = 0L
    private var job: Job? = null
    private val file get() = File(ctx.cacheDir, "update.apk")

    /** Quietly, and not more than once an hour. */
    suspend fun look() { if (System.currentTimeMillis() - lookedAt > 3_600_000) runCatching { check() }.onFailure { if (it is CancellationException) throw it } }

    /** A version that hasn't been mentioned yet. */
    fun sayOnce(): String? {
        val v = newer.value?.version ?: return null
        val p = ctx.getSharedPreferences("notices", Context.MODE_PRIVATE)
        // The same mark as its notification: one or the other.
        if (p.getString("told", null) == v) return null
        p.edit().putString("told", v).apply()
        return v
    }

    /** Null when this is the newest. */
    suspend fun check(): Newer? {
        val r = withContext(Dispatchers.IO) {
            Http.client.newBuilder().cache(null).build().newCall(Request.Builder().url(source).header("Accept", "application/vnd.github+json").build()).execute().use { res ->
                if (!res.isSuccessful) throw IOException(if (res.code == 403 || res.code == 429) "GitHub is busy. Try again in an hour." else "GitHub didn’t answer (${res.code}).")
                json.decodeFromString<GitHubRelease>(res.body!!.string())
            }
        }
        lookedAt = System.currentTimeMillis()
        val a = r.assets.find { it.name == if (BuildConfig.TV) "WalkerFlix-TV.apk" else "WalkerFlix-Phone.apk" }
        val sum = a?.digest?.removePrefix("sha256:")?.takeIf { it.length == 64 }
        _newer.value = if (a != null && sum != null && isNewer(r.tag, current)) Newer(r.tag.removePrefix("v"), r.body.orEmpty().trim(), a.url, a.size, sum) else null
        return _newer.value
    }

    /** Before Android 8 it asks by itself. */
    val allowed get() = Build.VERSION.SDK_INT < 26 || ctx.packageManager.canRequestPackageInstalls()
    /** Android's page for letting this app install things. Some TVs only have the general one. */
    fun askToAllow(): Boolean = listOfNotNull(
        if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${ctx.packageName}")) else null,
        Intent(Settings.ACTION_SECURITY_SETTINGS), Intent(Settings.ACTION_SETTINGS),
    ).any { i -> runCatching { ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess }

    fun install(n: Newer) {
        if (job?.isActive == true) return
        _state.value = State.Fetching(0f)
        job = scope.launch {
            _state.value = try {
                withContext(Dispatchers.IO) { fetch(n); hand() }
                State.Installing
            } catch (e: CancellationException) { State.Idle.also { _state.value = it }; throw e } catch (e: Exception) { file.delete(); State.Failed(e.message ?: "The update couldn’t be downloaded.") }
        }
    }
    fun cancel() { job?.cancel(); file.delete(); _state.value = State.Idle }
    /** Back from Android's box without an answer (some TVs don't say it was closed). */
    fun answered(why: String?) { file.delete(); _state.value = if (why == null) State.Idle else State.Failed(why) }

    private suspend fun fetch(n: Newer) {
        if (ctx.cacheDir.usableSpace < n.size * 3) throw IOException("There isn’t enough space for the update.")
        val sum = MessageDigest.getInstance("SHA-256")
        Http.client.newBuilder().cache(null).build().newCall(Request.Builder().url(n.url).build()).execute().use { r ->
            if (!r.isSuccessful) throw IOException("GitHub couldn’t send the update (${r.code}).")
            file.outputStream().use { out ->
                val from = r.body!!.byteStream()
                val b = ByteArray(64 * 1024)
                var done = 0L
                while (true) {
                    kotlin.coroutines.coroutineContext.ensureActive()
                    val got = from.read(b)
                    if (got < 0) break
                    out.write(b, 0, got); sum.update(b, 0, got); done += got
                    if (done > n.size) break
                    _state.value = State.Fetching(if (n.size > 0) done.toFloat() / n.size else 0f)
                }
            }
        }
        if (file.length() != n.size || sum.digest().joinToString("") { "%02x".format(it) } != n.sha256) throw IOException("The download was damaged. Try again.")
    }

    private fun hand() {
        val installer = ctx.packageManager.packageInstaller
        // Ones that were never finished take up room.
        installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
        // Only ever over this app.
        val id = installer.createSession(PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply { setAppPackageName(ctx.packageName); setSize(file.length()) })
        installer.openSession(id).use { s ->
            s.openWrite("app", 0, file.length()).use { out -> file.inputStream().use { it.copyTo(out) }; s.fsync(out) }
            val answer = Intent(ctx, InstallAnswer::class.java)
            // Android fills in the answer, so it has to be able to change it.
            s.commit(PendingIntent.getBroadcast(ctx, id, answer, PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)).intentSender)
        }
    }
}

/** What Android says about the install: it wants to ask, or how it went. */
class InstallAnswer : BroadcastReceiver() {
    override fun onReceive(ctx: Context, i: Intent) {
        val updates = (ctx.applicationContext as WalkerFlixApp).state.updates
        when (i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val ask = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                if (ask == null || runCatching { ctx.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isFailure) updates.answered("Android didn’t open its installer.")
            }
            PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_FAILURE_ABORTED -> updates.answered(null)
            PackageInstaller.STATUS_FAILURE_STORAGE -> updates.answered("There isn’t enough space for the update.")
            PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> updates.answered("Android won’t put this version over the one you have.")
            else -> updates.answered("Android couldn’t install the update.")
        }
    }
}
