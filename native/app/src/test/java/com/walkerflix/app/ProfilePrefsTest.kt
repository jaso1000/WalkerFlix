package com.walkerflix.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.walkerflix.app.data.*
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import org.junit.*
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Player settings belong to the profile, and follow it from one device to another. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ProfilePrefsTest {
    private val server = FakeServer()
    private val ctx = ApplicationProvider.getApplicationContext<Context>()
    @Before fun before() = server.start()
    @After fun after() = server.web.shutdown()

    /** A device signed in to the same account; clearing its storage makes the next one a different device. */
    private fun device(old: Map<String, String> = emptyMap()): ProfilePrefs {
        listOf("session", "device", "profilePlayer").forEach { ctx.getSharedPreferences(it, 0).edit().clear().commit() }
        ctx.getSharedPreferences("session", 0).edit().putString("server", server.web.url("/").toString().trimEnd('/')).putString("token", "t").putString("username", "sam").commit()
        ctx.getSharedPreferences("device", 0).edit().apply { old.forEach { (k, v) -> putString(k, v) } }.commit()
        val session = Session(ctx)
        return ProfilePrefs(ctx, Api(session) {}, session, DevicePrefs(ctx))
    }
    private fun wait(what: suspend () -> Unit) {
        val job = CoroutineScope(Dispatchers.Default).launch { what() }
        repeat(300) { if (job.isCompleted) return; Thread.sleep(10); shadowOf(android.os.Looper.getMainLooper()).idle() }
        error("took too long")
    }
    private fun saved(id: String) = server.playerPrefs[id].orEmpty()

    @Test fun eachProfileHasItsOwn() {
        val phone = device()
        wait { phone.load("default") }
        phone.set(phone.value.value.copy(autoPlay = false, subSize = "large"))
        wait { phone.load("p2") }
        check(phone.value.value.autoPlay && phone.value.value.subSize == "normal")
        phone.set(phone.value.value.copy(stillAfter = 5)); wait { phone.refresh() }
        // The other profile, and then the first, on a second device.
        val tablet = device()
        wait { tablet.load("p2") }
        check(tablet.value.value.stillAfter == 5 && tablet.value.value.autoPlay)
        wait { tablet.load("default") }
        check(tablet.value.value.let { !it.autoPlay && it.subSize == "large" && it.stillAfter == 3 })
        // A change made elsewhere shows up without undoing it.
        server.playerPrefs["default"] = JsonObject(saved("default") + ("subColor" to JsonPrimitive("yellow")))
        tablet.set(tablet.value.value.copy(nextAfter = 20)); wait { tablet.refresh() }
        check(tablet.value.value.let { it.subColor == "yellow" && it.nextAfter == 20 })
    }

    @Test fun everythingFollows() {
        val d = device()
        wait { d.load("p2") }
        val want = d.value.value.copy(subs = "off", audioLang = "jpn", matchFps = true, maxHeight = 1080, maxMbps = 20)
        d.set(want); wait { d.refresh() }
        val e = device()
        wait { e.load("p2") }
        check(e.value.value == want) { "${e.value.value}" }
        // And back to no limit.
        e.set(want.copy(maxMbps = 0)); wait { e.refresh() }
        check(e.value.value.maxMbps == 0 && saved("p2")["maxMbps"].toString() == "0")
        // Frame rate: off to begin with, and off again sticks.
        check(saved("p2")["fitFps"].toString() == "true")
        e.set(e.value.value.copy(matchFps = false)); wait { e.refresh(); d.refresh() }
        check(!d.value.value.matchFps)
    }

    /** English to begin with; a choice already made stays. */
    @Test fun englishByDefault() {
        val d = device()
        wait { d.load("p2") }
        check(d.value.value.let { it.subs == "en" && it.audioLang == "en" })
        server.playerPrefs["p3"] = JsonObject(mapOf("subSize" to JsonPrimitive("large"))) // saved before there was anything about language
        wait { d.load("p3") }
        check(d.value.value.let { it.subs == "en" && it.audioLang == "en" })
        server.playerPrefs["p4"] = JsonObject(mapOf("subs" to JsonPrimitive("off"), "audioLang" to JsonPrimitive("jpn")))
        wait { d.load("p4") }
        check(d.value.value.let { it.subs == "off" && it.audioLang == "jpn" })
        wait { d.load("p2") }
        d.set(d.value.value.copy(subs = SUBS_FORCED)); wait { d.refresh() }
        check(d.value.value.subs == SUBS_FORCED && saved("p2")["subs"]!!.jsonPrimitive.content == SUBS_FORCED)
    }

    @Test fun frameRateIsOffUnlessAskedFor() {
        server.playerPrefs["default"] = JsonObject(mapOf("matchFps" to JsonPrimitive(true), "subSize" to JsonPrimitive("large")))
        val d = device()
        wait { d.load("default") }
        check(!d.value.value.matchFps && d.value.value.subSize == "large")
    }

    @Test fun keepsWhatTheDeviceHad() {
        val old = mapOf("player" to """{"subSize":"huge","autoPlay":false,"matchFps":false}""", "subs" to "eng", "playback" to """{"maxHeight":1080,"maxMbps":null}""")
        val d = device(old)
        wait { d.load("default") }
        check(d.value.value.let { it.subSize == "huge" && !it.autoPlay && it.subs == "eng" && !it.matchFps && it.maxHeight == 1080 && it.maxMbps == 0 })
        d.set(d.value.value.copy(subPos = "raised")); wait { d.refresh() }
        check(saved("default")["subSize"]!!.jsonPrimitive.content == "huge") { "the first save sends everything" }
    }

    @Test fun serverUnreachable() {
        val d = device()
        wait { d.load("default") }
        d.set(d.value.value.copy(subSize = "xsmall")); wait { d.refresh() }
        server.web.shutdown()
        wait { d.load("default") }
        check(d.value.value.subSize == "xsmall" && d.value.value.scale == 0.6f)
    }
}
