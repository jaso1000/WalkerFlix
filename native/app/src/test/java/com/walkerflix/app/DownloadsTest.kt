package com.walkerflix.app

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import coil3.annotation.DelicateCoilApi
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.Dl
import com.walkerflix.app.data.PlayRequest
import com.walkerflix.app.data.Progress
import com.walkerflix.app.ui.Screen
import kotlinx.coroutines.runBlocking
import org.junit.Assume.assumeFalse
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Downloads to the phone: fetching, carrying on, and watching them with no server. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@OptIn(ExperimentalTestApi::class, DelicateCoilApi::class)
class DownloadsTest : Screens() {
    private val app get() = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
    private fun start(q: String = "w400dp-h860dp-port-xxhdpi") {
        assumeFalse(BuildConfig.TV)
        server.playing = """{"step":"linking","done":true,"stream":{"url":"${server.web.url("/video.mkv")}","fileName":"A.mkv","size":300000,"path":"/x/A.mkv","release":{"service":"indexer1","title":"Some.Title.2024.1080p.WEB","size":300000,"link":"http://i/1","guid":"g1"}}}"""
        open(q); app.downloads.setWifiOnly(false)
    }
    private fun until(what: String, ms: Long = 20_000, ok: () -> Boolean) { val end = System.currentTimeMillis() + ms; while (!ok()) { if (System.currentTimeMillis() > end) { shot("FAILED-dl"); error("$what never happened: ${app.downloads.list.value} ${server.fileAsks} ${server.watchOps}") }; settle(200) } }
    private fun page(s: Screen) { app.external.value = s; settle(1500) }

    @Test fun fetchCarryOnAndPlay() {
        server.down = false; start(); server.cuts += 120_000 // the first go is cut off
        page(Screen.Detail("movie", 3)); see("Download"); shot("dl-movie"); tap("Download"); see("1080p"); shot("dl-quality"); tap("720p")
        until("download", 30_000) { app.downloads.list.value.singleOrNull()?.state == Dl.READY }
        val d = app.downloads.list.value.single()
        check(server.starts.last().let { "\"maxMbps\":4" in it && "\"needAudio\":\"en\"" in it }) { server.starts.last() }
        check(server.fileAsks.size == 2 && server.fileAsks.last().startsWith("bytes=") && "save=1" in server.fileAsks.last()) { server.fileAsks.toString() }
        check(app.downloads.video(d).readBytes().contentEquals(server.film)) { "the file isn't the same" }
        check(d.segments?.intro != null && d.probe?.duration == 2700.0) { d.toString() }
        settle(800); see("Saved"); shot("dl-done")
        val s = app.downloads.ready(PlayRequest("movie", 3, "x"))!!
        check(s.url.startsWith("file:") && s.release!!.service == "disk" && s.release!!.title == "Some.Title.2024.1080p.WEB") { s.toString() }
        // Play uses it: the server isn't asked for a stream again.
        val asked = server.starts.size
        page(Screen.Player(PlayRequest("movie", 3, "x"))); settle(1500); check(server.starts.size == asked) { "asked the server for a stream" }
        back(); page(Screen.Section("downloads")); see("0 MB"); shot("dl-page"); tap("Download options"); see("Delete download"); shot("dl-menu"); tap("Delete download")
        until("delete") { app.downloads.list.value.isEmpty() && !app.downloads.video(d).exists() }; see("Nothing here yet")
    }

    @Test fun season() {
        start("w344dp-h780dp-port-xhdpi"); page(Screen.Detail("tv", 200)); see("Download Season 1"); shot("dl-season-card"); tap("Download Season 1"); settle(500); shot("dl-season"); tap("The next 3"); see("Download 3 episodes"); shot("dl-season-quality"); tap("1080p")
        until("three") { app.downloads.list.value.let { l -> l.size == 3 && l.all { it.state == Dl.READY } } }
        see("3 saved"); shot("dl-season-done"); tap("3 saved"); see("3 of 3 on this device"); tap("Cancel"); settle()
        val (a, b, c) = app.downloads.list.value; check(app.downloads.after(a)?.id == b.id && app.downloads.after(c) == null)
        page(Screen.Section("downloads")); shot("dl-season-page")
        // Another profile has its own.
        check(app.downloads.list.value.none { app.downloads.isMine(it, "p3") })
        back(); see("3 saved"); back(); tap("More"); see("Downloads"); shot("dl-more")
    }

    @Test fun brokenRelease() {
        start(); repeat(60) { server.cuts += 0 } // enough that the next release is still at it when it's paused
        page(Screen.Detail("movie", 3)); app.downloads.add(listOf(PlayRequest("movie", 3, "x") to null), 1080)
        until("another release", 60_000) { server.failed.isNotEmpty() }
        check("Stopped while downloading" in server.failed.last()) { server.failed.toString() }
        app.downloads.pause(app.downloads.list.value.map { it.id }); settle(500); check(app.downloads.list.value.single().state == Dl.PAUSED)
    }

    /** Started with no server: downloads still play, and what's watched goes up with the time it happened. */
    @Test fun offlineAndBack() {
        start(); app.downloads.add(listOf(PlayRequest("tv", 200, "Night Shift", season = 1, episode = 1, episodeTitle = "One") to null), 720)
        until("download") { app.downloads.list.value.single().state == Dl.READY }; Thread.sleep(1500); settle(500)
        scenario!!.close(); server.down = true
        // As if the app had been closed: everything in memory is new.
        val fresh = AppState(ApplicationProvider.getApplicationContext()); ApplicationProvider.getApplicationContext<WalkerFlixApp>().state = fresh
        scenario = ActivityScenario.launch(MainActivity::class.java); settle(3000)
        check(found("No connection to your server")) { "ready ${fresh.downloads.anyReady} ${fresh.account} ${fresh.downloads.list.value} ${fresh.disk.dir.list()?.toList()} idx ${java.io.File(fresh.context.filesDir, "downloads.json").readText().take(300)}" }; see("S1 E1 · One"); shot("dl-offline"); check(app.offline.value && app.profile.value?.name == "Sam"); check(app.watch.state.value.list.isNotEmpty()) { "forgot My List" }
        val p = Progress(200, "tv", "Night Shift", season = 1, episode = 1, release = app.downloads.ready(PlayRequest("tv", 200, "x", season = 1, episode = 1))!!.release)
        // Only time spent playing: 90 s, a long pause, then 30 s more, whatever the position says.
        var ms = 0L; val clock = com.walkerflix.app.data.PlayClock { ms }
        clock.playing(true); ms += 90_000; clock.playing(false); ms += 900_000; clock.playing(true); ms += 30_000
        check(clock.seconds == 120L) { "${clock.seconds}" }
        for (i in 1..12) app.watch.record(p, 60.0 + i * 10, 2700.0, clock)
        Thread.sleep(1500); settle(1000); check(server.watchOps.isEmpty());
        // Unsent changes are on disk, thinned out, and marked late once they're old.
        val f = app.disk.dir.listFiles()!!.single { it.name.startsWith("unsent-") }
        val text = f.readText(); check(Regex("progress-set").findAll(text).count() in 1..3 && "\"position\":180" in text) { text }
        scenario!!.close()
        f.writeText(text.replace(Regex("\"at\":(\\d+)")) { "\"at\":${it.groupValues[1].toLong() - 3_600_000}" })
        val again = AppState(ApplicationProvider.getApplicationContext()); ApplicationProvider.getApplicationContext<WalkerFlixApp>().state = again
        scenario = ActivityScenario.launch(MainActivity::class.java); settle(2500);
        server.down = false; tap("No connection to your server"); until("sync") { server.watchOps.any { "\"late\":" in it } }
        check(server.watchOps.first { "\"late\":" in it }.let { "\"played\":120" in it && "\"play\":\"${clock.id}\"" in it }) { "${server.watchOps}" }
        check(server.watchOps.first { "\"late\":" in it }.let { it.startsWith("/api/watch/default/ops") && "\"late\":" in it && "\"at\":" !in it && "\"service\":\"disk\"" in it }) { server.watchOps.toString() }
        until("online") { !app.offline.value }; settle(2000); check(runBlocking { app.watch.flushAll() }); check(server.watchOps.count { "\"late\":" in it } == 1) { server.watchOps.toString() }; shot("dl-back-online")
    }
}
