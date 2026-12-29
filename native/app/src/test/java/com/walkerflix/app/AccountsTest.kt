package com.walkerflix.app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.walkerflix.app.data.*
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList

/** Two accounts on one device, a server that can't be reached, and what's worth remembering. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class AccountsTest {
    private val ctx get() = ApplicationProvider.getApplicationContext<Context>()
    private val web = MockWebServer()
    private val sent = CopyOnWriteArrayList<String>()
    private var opsWork = true
    private var answer: (String) -> MockResponse = { MockResponse().setBody("{}") }
    private val disk by lazy { DiskCache(ctx) }
    private val api by lazy { Api(Session(ctx).apply { server = web.url("/").toString(); token = "t" }) }

    @Before fun start() {
        Http.init(ctx)
        web.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (!request.path!!.endsWith("/ops")) return answer(request.path!!)
                if (!opsWork) return MockResponse().setResponseCode(503)
                sent += request.body.readUtf8()
                return MockResponse().setBody("{}")
            }
        }
        web.start()
    }
    @After fun stop() { runCatching { web.shutdown() } }

    @Test fun aSecondAccountStartsClean() = runBlocking {
        var account = "sam"
        val watch = WatchStore(api, disk, { account }) {}
        opsWork = false
        watch.load("default")
        watch.toggleList(ListItem(7, "movie", "Sam's film"))
        watch.flush()
        assertTrue(watch.hasUnsent)
        Thread.sleep(1500) // the disk is written a second later
        watch.close()
        assertTrue(watch.state.value.list.isEmpty()); assertFalse(watch.hasUnsent)
        // Everyone's first profile is called "default".
        account = "robin"; opsWork = true
        watch.load("default")
        assertTrue("sent $sent for someone else", sent.isEmpty() && watch.state.value.list.isEmpty())
        watch.close()
        account = "sam"
        watch.load("default")
        assertTrue("$sent", sent.size == 1 && "Sam's film" in sent[0])
    }

    @Test fun noConnectionIsNoAnswer() = runBlocking {
        val services = Services(api, { "default" }, { "default" })
        answer = { p -> if (p.startsWith("/api/section-names")) MockResponse().setBody("""{"movies":"Films"}""") else MockResponse().setResponseCode(404) }
        services.loadSections().let { assertEquals("Films", it.names["movies"]); assertEquals("library", it.startup) } // an older server
        web.shutdown()
        try { services.loadSections(); fail("made something up") } catch (_: IOException) {}
    }

    @Test fun aMissingRatingIsAskedForAgain() = runBlocking {
        var rated = "[]"
        answer = { MockResponse().setBody("""{"results":$rated}""") }
        suspend fun allowed() = KidsFilter(disk) { "AU" }.let { k -> k.setLevel("older"); k.allowed("tv", 5, emptyList(), Tmdb(api, { "default" }, k, disk)) }
        assertFalse(allowed())
        Thread.sleep(1500)
        rated = """[{"iso_3166_1":"AU","rating":"G"}]"""
        assertTrue(allowed())
        Thread.sleep(1500)
        rated = "[]"
        assertTrue("a found one is kept", allowed())
    }
}
