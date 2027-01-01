package com.walkerflix.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.walkerflix.app.data.Dl
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Keeps downloads going (data/Downloads.kt does the work) with the app in the background, and shows how far they are. Phones only. */
class DownloadService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var watching: Job? = null
    /** Lets the phone sleep again. Null when it already can. */
    private var release: (() -> Unit)? = null
    private val downloads get() = (application as WalkerFlixApp).state.downloads

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val shown = runCatching { ServiceCompat.startForeground(this, NOTE, note(), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0) }.isSuccess
        if (!shown) { stopSelf(); return START_NOT_STICKY }
        if (intent?.action == PAUSE) downloads.pause(downloads.list.value.map { it.id })
        if (watching?.isActive != true) watching = scope.launch {
            var stuckSince = 0L
            while (downloads.waiting) {
                // Waiting for Wi-Fi can take all day: after a while the phone may sleep. A short gap doesn't count.
                val now = SystemClock.elapsedRealtime()
                if (downloads.hold.value == null) { stuckSince = 0; hold() } else if (stuckSince == 0L) stuckSince = now else if (now - stuckSince > PATIENCE) release?.invoke()
                getSystemService(NotificationManager::class.java).notify(NOTE, note())
                delay(1500)
            }
            stopSelf()
        }
        return START_NOT_STICKY
    }

    /** Asleep in a pocket, the phone would otherwise stop halfway. */
    @Suppress("DEPRECATION")
    private fun hold() {
        if (release != null) return
        val cpu = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "WalkerFlix:download").apply { setReferenceCounted(false); acquire(6 * 3_600_000L) }
        val wifi = (applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager)?.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "WalkerFlix:download")?.apply { setReferenceCounted(false); acquire() }
        release = { runCatching { cpu.release() }; runCatching { wifi?.release() }; release = null }
    }

    private fun note(): Notification {
        getSystemService(NotificationManager::class.java).let { if (Build.VERSION.SDK_INT >= 26) it.createNotificationChannel(NotificationChannel("downloads", "Downloads", NotificationManager.IMPORTANCE_LOW)) }
        val all = downloads.list.value
        val d = all.find { it.state == Dl.GOING || it.state == Dl.FINDING }
        val left = all.count { it.active }
        val name = d?.let { it.title + (it.season?.let { s -> " · S$s E${d.episode}" } ?: "") }
        val words = downloads.hold.value ?: when (d?.state) { Dl.GOING -> "${d.percent}%" + if (left > 1) " · ${left - 1} more to go" else ""; Dl.FINDING -> "Finding a release…"; else -> "Starting…" }
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java).setAction(OPEN_DOWNLOADS), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val pause = PendingIntent.getService(this, 1, Intent(this, DownloadService::class.java).setAction(PAUSE), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, "downloads").setSmallIcon(R.drawable.ic_notice).setColor(0xFF5B8CFF.toInt()).setContentTitle(name ?: "Downloads").setContentText(words)
            .setProgress(100, d?.percent ?: 0, d?.state != Dl.GOING).setOngoing(true).setOnlyAlertOnce(true).setContentIntent(open).addAction(0, "Pause", pause).build()
    }

    // Android allows six hours a day in the background; opening the app carries on.
    override fun onTimeout(startId: Int, fgsType: Int) { stopSelf() }

    override fun onDestroy() { release?.invoke(); scope.cancel(); super.onDestroy() }

    companion object {
        const val OPEN_DOWNLOADS = "com.walkerflix.app.DOWNLOADS"
        private const val PAUSE = "com.walkerflix.app.PAUSE"
        private const val NOTE = 7
        private const val PATIENCE = 10 * 60_000L
        /** Not allowed from the background: the copying itself still goes on while Android lets the app live. */
        fun start(ctx: Context) { runCatching { ContextCompat.startForegroundService(ctx, Intent(ctx, DownloadService::class.java)) } }
    }
}

/** Watched offline and closed the app: sent the next time there's a connection, without opening it. */
class SyncJob : JobService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    override fun onStartJob(p: JobParameters): Boolean {
        val app = (application as WalkerFlixApp).state
        scope.launch { val ok = !app.session.signedIn || runCatching { app.watch.flushAll() }.getOrDefault(false); jobFinished(p, !ok) }
        return true
    }
    override fun onStopJob(p: JobParameters): Boolean { scope.cancel(); return true }

    companion object {
        fun plan(ctx: Context) {
            if (BuildConfig.TV) return
            runCatching { ctx.getSystemService(JobScheduler::class.java).schedule(JobInfo.Builder(8, ComponentName(ctx, SyncJob::class.java)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build()) }
        }
    }
}
