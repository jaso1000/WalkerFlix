package com.walkerflix.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

/**
 * While something's on a Chromecast: keeps the app going with the phone locked, or it couldn't save how far
 * you've got or start the next episode (data/Casting.kt does the work). Its notification can pause and stop. Phones only.
 */
class CastService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var watching: Job? = null
    private var locks: () -> Unit = {}
    private val casting get() = (application as WalkerFlixApp).state.casting

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val shown = runCatching { ServiceCompat.startForeground(this, NOTE, note(), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0) }.isSuccess
        if (!shown) { stopSelf(); return START_NOT_STICKY }
        when (intent?.action) { TOGGLE -> casting.toggle(); STOP -> casting.stop() }
        if (watching == null) watching = scope.launch {
            casting.state.map { Triple(it.request, it.state, it.device) }.distinctUntilChanged().collect { (request, state, _) ->
                if (request == null) { stopSelf(); return@collect }
                if (state == "paused") locks() else hold()
                getSystemService(NotificationManager::class.java).notify(NOTE, note())
            }
        }
        return START_NOT_STICKY
    }

    @Suppress("DEPRECATION")
    private fun hold() {
        locks()
        val cpu = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "WalkerFlix:cast").apply { setReferenceCounted(false); acquire(4 * 3_600_000L) }
        val wifi = (applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager)?.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "WalkerFlix:cast")?.apply { setReferenceCounted(false); acquire() }
        locks = { runCatching { cpu.release() }; runCatching { wifi?.release() }; locks = {} }
    }

    private fun note(): Notification {
        getSystemService(NotificationManager::class.java).let { if (Build.VERSION.SDK_INT >= 26) it.createNotificationChannel(NotificationChannel("cast", "Casting", NotificationManager.IMPORTANCE_LOW)) }
        val c = casting.state.value
        fun does(code: Int, what: String) = PendingIntent.getService(this, code, Intent(this, CastService::class.java).setAction(what), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val open = PendingIntent.getActivity(this, 2, Intent(this, MainActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, "cast").setSmallIcon(R.drawable.ic_notice).setColor(0xFF5B8CFF.toInt())
            .setContentTitle(listOfNotNull(c.request?.title ?: "Casting", c.episode).joinToString(" · ")).setContentText(c.doing).setOngoing(true).setOnlyAlertOnce(true).setContentIntent(open)
            .apply { if (!c.busy) addAction(0, if (c.state == "playing") "Pause" else "Play", does(3, TOGGLE)) }.addAction(0, "Stop casting", does(4, STOP)).build()
    }

    override fun onDestroy() { locks(); scope.cancel(); super.onDestroy() }

    companion object {
        const val TOGGLE = "com.walkerflix.app.CAST_TOGGLE"
        const val STOP = "com.walkerflix.app.CAST_STOP"
        private const val NOTE = 9
        /** Not allowed from the background: it's started again the next time something's played. */
        fun start(ctx: Context) { runCatching { ContextCompat.startForegroundService(ctx, Intent(ctx, CastService::class.java)) } }
    }
}
