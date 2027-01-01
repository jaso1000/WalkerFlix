package com.walkerflix.app

import android.app.SearchManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.CompositionLocalProvider
import com.walkerflix.app.data.DeviceCaps
import com.walkerflix.app.data.Notices
import com.walkerflix.app.search.OPEN_TITLE
import com.walkerflix.app.ui.LocalTv
import com.walkerflix.app.ui.Root
import com.walkerflix.app.ui.Screen
import kotlin.math.roundToInt

/** On a TV everything is drawn a little smaller than Android's own size, so more fits on the screen. */
private const val TV_SCALE = 0.9f

class MainActivity : ComponentActivity() {
    private val app get() = (application as WalkerFlixApp).state

    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(base)
        if (!BuildConfig.TV && !DeviceCaps.isTelevision(base)) return
        // Here rather than in Compose, so menus (windows of their own) get it too.
        val c = base.resources.configuration
        applyOverrideConfiguration(Configuration().apply {
            fontScale = c.fontScale
            densityDpi = (c.densityDpi * TV_SCALE).roundToInt()
            screenWidthDp = (c.screenWidthDp / TV_SCALE).roundToInt()
            screenHeightDp = (c.screenHeightDp / TV_SCALE).roundToInt()
            smallestScreenWidthDp = (c.smallestScreenWidthDp / TV_SCALE).roundToInt()
        })
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val tv = BuildConfig.TV || DeviceCaps.isTelevision(this)
        if (savedInstanceState == null) read(intent)
        setContent { CompositionLocalProvider(LocalTv provides tv) { Root(app) } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        read(intent)
    }

    /** A notification pressed, or Android TV search: a title picked from its results, or a search to run here. */
    private fun read(i: Intent?) {
        when (i?.action) {
            OPEN_TITLE -> i.data?.pathSegments?.let { p ->
                val id = p.getOrNull(1)?.toIntOrNull()
                if (id != null && (p[0] == "tv" || p[0] == "movie")) app.external.value = Screen.Detail(p[0], id, i.data?.getQueryParameter("season")?.toIntOrNull())
            }
            Notices.OPEN_UPDATES -> app.external.value = Screen.Settings("updates")
            DownloadService.OPEN_DOWNLOADS -> app.external.value = Screen.Section("downloads")
            Intent.ACTION_SEARCH -> i.getStringExtra(SearchManager.QUERY)?.takeIf { it.isNotBlank() }?.let { app.external.value = Screen.Search(it) }
        }
    }

    // The remote's search key while WalkerFlix is open: its own voice search.
    override fun onSearchRequested(): Boolean {
        if (BuildConfig.TV) app.external.value = Screen.Search(voice = true)
        return BuildConfig.TV
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean =
        if (BuildConfig.TV && keyCode == KeyEvent.KEYCODE_SEARCH) onSearchRequested() else super.onKeyDown(keyCode, event)
}
