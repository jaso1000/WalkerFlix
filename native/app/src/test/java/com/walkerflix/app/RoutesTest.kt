package com.walkerflix.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.test.core.app.ApplicationProvider
import com.google.zxing.BinaryBitmap
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import com.walkerflix.app.data.*
import com.walkerflix.app.ui.qrOf
import kotlinx.coroutines.runBlocking
import okhttp3.Request
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowNetworkCapabilities
import java.util.concurrent.TimeUnit

/** Robolectric's phone starts on mobile data. */
fun onWifi(wifi: Boolean) {
    val cm = ApplicationProvider.getApplicationContext<Context>().getSystemService(ConnectivityManager::class.java)
    val caps = ShadowNetworkCapabilities.newInstance()
    shadowOf(caps).addTransportType(if (wifi) NetworkCapabilities.TRANSPORT_WIFI else NetworkCapabilities.TRANSPORT_CELLULAR)
    shadowOf(cm).setNetworkCapabilities(cm.activeNetwork, caps)
}

/** Picking between the server's address and its home one. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class RoutesTest {
    private val out = FakeServer()
    private val home = FakeServer()
    private lateinit var app: AppState
    private val homeUrl get() = "http://127.0.0.1:${home.web.port}"

    @Before fun before() {
        out.start(); home.start(); onWifi(true)
        app = ApplicationProvider.getApplicationContext<WalkerFlixApp>().state
        app.session.server = "http://localhost:${out.web.port}"; app.session.token = "t"
    }
    @After fun after() { out.web.shutdown(); runCatching { home.web.shutdown() } }

    private fun use(url: String): Boolean { app.routes.switching = true; app.routes.home = url; app.routes.check().await(5, TimeUnit.SECONDS); return app.routes.atHome.value }
    private fun ask() = runBlocking { app.api.raw("GET", "/api/profiles") }

    @Test fun goesHome() { assertEquals(true, use(homeUrl)); ask(); assertEquals(listOf("/api/profiles"), home.trusted.toList()); assertEquals(0, out.trusted.size) }

    @Test fun mobileData() { onWifi(false); assertEquals(false, use(homeUrl)); ask(); assertEquals(0, home.requests.size); assertEquals(1, out.trusted.size) }

    @Test fun switchedOff() { use(homeUrl); app.routes.switching = false; ask(); assertEquals(0, home.trusted.size); assertEquals(1, out.trusted.size) }

    /** Halfway through typing another address, nothing is sent to it. */
    @Test fun newAddressIsCheckedFirst() { use(homeUrl); app.routes.home = "http://127.0.0.1:1"; ask(); assertEquals(1, out.trusted.size) }

    @Test fun noHomeAddress() { assertEquals(false, use("")); ask(); assertEquals(1, out.trusted.size); assertEquals(0, home.requests.size) }

    /** Someone else's box at the same address never sees the session. */
    @Test fun strangerGetsNothing() {
        home.impostor = true
        assertEquals(false, use(homeUrl)); ask()
        assertEquals(listOf("GET /api/auth/here"), home.requests.toList()); assertEquals(0, home.trusted.size); assertEquals(1, out.trusted.size)
        // Nor after coming home and going somewhere like that.
        home.impostor = false; assertEquals(true, use(homeUrl)); home.impostor = true; app.routes.left(); ask()
        assertEquals(0, home.trusted.size); assertEquals(2, out.trusted.size)
    }

    @Test fun homeGoesAway() { use(homeUrl); home.web.shutdown(); ask(); assertEquals(false, app.routes.atHome.value); assertEquals(1, out.trusted.size) }

    @Test fun signingInGoesWhereItSays() { use(homeUrl); runCatching { runBlocking { app.login("http://localhost:${out.web.port}", "sam", "x") } }; assertEquals(true, "POST /api/auth/login" in out.requests); assertEquals(false, "POST /api/auth/login" in home.requests) }

    /** Straight from InfiniDysk where it can be reached, through the server otherwise. */
    @Test fun film() {
        val dysk = MockWebServer().apply { dispatcher = object : Dispatcher() { override fun dispatch(request: RecordedRequest) = MockResponse().setBody("direct ${request.getHeader("Authorization")}") }; start() }
        val link = dysk.url("/dl/x").toString()
        fun get(): String = Http.client.newBuilder().addInterceptor(app.routes.film(link, "/api/stream/default/file?path=x")).build().newCall(Request.Builder().url(link).header("Range", "bytes=5-").build()).execute().use { it.body!!.string() }
        use(homeUrl)
        assertEquals("the session isn't sent to InfiniDysk", "direct null", get())
        dysk.shutdown(); get()
        assertEquals(listOf("/api/stream/default/file"), home.trusted.toList())
    }

    @Test fun addresses() {
        assertEquals(listOf(true, true, true, true, true, false, false, false), listOf("http://192.168.1.10:3310", "http://10.0.0.2", "http://172.20.1.1", "http://tower:3310", "http://tower.local", "https://flix.example.com", "http://172.32.0.1", "http://1.2.3.4").map(::isLocalUrl))
        assertEquals(listOf("http://192.168.1.10:3310", "https://flix.example.com", "", "http://a.example.com"), listOf(" 192.168.1.10:3310/ ", "flix.example.com", " ", "http://a.example.com").map(::tidyUrl))
    }

    @Test fun qrReadsBack() {
        val text = "https://flix.example.com/link?code=ABCD-EFGH"
        val m = qrOf(text); val s = 6; val n = (m.width + 8) * s
        val px = IntArray(n * n) { i -> val x = i % n / s - 4; val y = i / n / s - 4; if (x in 0 until m.width && y in 0 until m.height && m[x, y]) 0xFF000000.toInt() else -1 }
        assertEquals(text, QRCodeReader().decode(BinaryBitmap(HybridBinarizer(RGBLuminanceSource(n, n, px)))).text)
    }
}
