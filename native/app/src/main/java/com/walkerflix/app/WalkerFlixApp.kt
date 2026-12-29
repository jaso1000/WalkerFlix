package com.walkerflix.app

import android.app.ActivityManager
import android.app.Application
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.memory.MemoryCache
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.Http
import okio.Path.Companion.toOkioPath

class WalkerFlixApp : Application(), SingletonImageLoader.Factory {
    lateinit var state: AppState

    override fun onCreate() {
        super.onCreate()
        Http.init(this)
        state = AppState(this)
    }

    // Images the Wholphin way: one shared OkHttp client, a memory cache sized to the device, a
    // disk cache so posters come back instantly next launch, and no crossfade (it costs frames on TV
    // boxes and makes scrolling feel slower).
    override fun newImageLoader(context: PlatformContext): ImageLoader =
        ImageLoader.Builder(context)
            // A quarter of an ordinary app's share: the large heap is for the player's buffer.
            .memoryCache { MemoryCache.Builder().maxSizeBytes((getSystemService(ACTIVITY_SERVICE) as ActivityManager).memoryClass * 1024L * 1024 / 4).build() }
            .diskCache { DiskCache.Builder().directory(cacheDir.resolve("images").toOkioPath()).maxSizeBytes(300L * 1024 * 1024).build() }
            .crossfade(false)
            .components { add(OkHttpNetworkFetcherFactory(callFactory = { Http.client })) }
            .build()
}
