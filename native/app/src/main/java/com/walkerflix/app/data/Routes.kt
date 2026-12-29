package com.walkerflix.app.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.UnknownHostException
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.concurrent.thread

/** An address on a home network, rather than one that works from anywhere. */
fun isLocalUrl(url: String): Boolean {
    val h = url.toHttpUrlOrNull()?.host ?: return false
    return h == "localhost" || '.' !in h && ':' !in h || Regex("^(127\\.|10\\.|192\\.168\\.|169\\.254\\.|172\\.(1[6-9]|2\\d|3[01])\\.).*").matches(h) ||
        h.endsWith(".local") || h.endsWith(".lan") || h.endsWith(".home.arpa")
}

fun tidyUrl(s: String) = s.trim().trimEnd('/').let { if (it.isEmpty() || it.startsWith("http://") || it.startsWith("https://")) it else if (isLocalUrl("http://$it")) "http://$it" else "https://$it" }

private fun HttpUrl.hostHeader() = if (port == HttpUrl.defaultPort(scheme)) host else "$host:$port"
private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

/** What our server answers to prove it's ours: it knows this device's session. The address is part of it, so another box can't pass the question on. */
fun proofOf(token: String, nonce: String, hostHeader: String): String =
    hex(Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(token.toByteArray(), "HmacSHA256")) }.doFinal("walkerflix-here|$nonce|$hostHeader".toByteArray()))
fun sessionHash(token: String): String = hex(MessageDigest.getInstance("SHA-256").digest(token.toByteArray()))

/**
 * One server, two ways to it: the address signed in with (a tunnel, say), and optionally its address on
 * the home network, set in Settings > Connection. Everything in the app asks for `session.server`; [interceptor] sends it whichever way is
 * right just now. Home is only used once the box there has proved it's our server ([proofOf]): someone
 * else's Wi-Fi can have something at the same address, and it mustn't be sent the session.
 */
class Routes(ctx: Context, private val session: Session) {
    private val prefs = ctx.getSharedPreferences("session", Context.MODE_PRIVATE)
    private val net = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
    private val _atHome = MutableStateFlow(false)
    /** On the home network, talking to the server directly. */
    val atHome: StateFlow<Boolean> = _atHome

    private fun read(k: String) = prefs.getString(k, null)?.takeIf { it.isNotBlank() }
    private fun write(k: String, v: String?) = prefs.edit().putString(k, v?.let(::tidyUrl)?.ifEmpty { null }).apply()
    /** This device's optional address for the server on the home network. */
    var home: String
        get() = prefs.getString("home", null) ?: ""
        // A new address hasn't proved itself yet.
        set(v) { _atHome.value = false; prefs.edit().putString("home", tidyUrl(v)).apply() }
    /** Local Connection Switching. */
    var switching: Boolean
        get() = prefs.getBoolean("switching", false)
        set(v) { _atHome.value = false; prefs.edit().putBoolean("switching", v).apply() }
    /** The one signed in with, which works from anywhere (a tunnel). */
    private val elsewhere get() = session.server
    /** Two different ways to choose between. */
    private val choice get() = switching && home.isNotEmpty() && home != elsewhere

    /** The address in use, once it's known which. */
    fun base(): String { checking?.await(2500, TimeUnit.MILLISECONDS); return now }
    /** The addresses the server might be reached at from here by something else (a Chromecast), best first. */
    fun ways(): List<String> = listOf(base(), elsewhere).distinct()
    val now get() = if (_atHome.value && choice) home else elsewhere

    fun forget() { home = ""; switching = false; _atHome.value = false }

    @Volatile private var checking: CountDownLatch? = null
    @Volatile private var turn = 0
    @Volatile private var checkedAt = 0L

    /** Looks for the server at home. Anything asked for meanwhile waits a moment for the answer. */
    @Synchronized fun check(): CountDownLatch {
        val mine = ++turn
        val done = CountDownLatch(1)
        checkedAt = System.currentTimeMillis()
        if (!choice || session.token == null || onMobileData()) { _atHome.value = false; checking = null; done.countDown(); return done }
        checking = done
        val url = home
        val token = session.token!!
        thread(name = "home-check", isDaemon = true) {
            val ok = runCatching { proves(url, token) }.getOrDefault(false)
            synchronized(this) { if (mine == turn) { _atHome.value = ok; checking = null } }
            done.countDown()
        }
        return done
    }

    /** Told when there's a connection again (not on the main thread). */
    @Volatile var onNetwork: () -> Unit = {}
    /** Starts watching for changes of network: each one means asking again. */
    fun watch() {
        check()
        runCatching {
            net?.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) { left(); onNetwork() }
                override fun onLost(network: Network) { left() }
            })
        }
    }
    /** On another network now, so home isn't home until it proves it again. */
    fun left() { synchronized(this) { _atHome.value = false }; check() }

    /** Paying by the gigabyte, probably: a VPN over mobile data counts too. */
    val mobileData get() = runCatching { net?.getNetworkCapabilities(net.activeNetwork)?.let { it.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) && !it.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) } == true }.getOrDefault(false)

    private fun onMobileData(): Boolean = runCatching {
        val c = net?.getNetworkCapabilities(net.activeNetwork)
        c != null && c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) && !c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
    }.getOrDefault(false)

    private fun proves(url: String, token: String): Boolean {
        val nonce = hex(ByteArray(16).also { SecureRandom().nextBytes(it) })
        val u = "$url/api/auth/here".toHttpUrl().newBuilder().addQueryParameter("id", sessionHash(token)).addQueryParameter("n", nonce).build()
        return prober.newCall(Request.Builder().url(u).build()).execute().use { r ->
            if (!r.isSuccessful) return false
            val said = json.parseToJsonElement(r.body?.string().orEmpty()).jsonObject["proof"]?.jsonPrimitive?.content ?: return false
            MessageDigest.isEqual(said.toByteArray(), proofOf(token, nonce, u.hostHeader()).toByteArray())
        }
    }

    /** Home stopped answering: go the other way, and look again shortly. */
    private fun homeFailed() = synchronized(this) { _atHome.value = false }

    private fun onto(url: HttpUrl, base: String): HttpUrl {
        val b = base.toHttpUrl()
        return url.newBuilder().scheme(b.scheme).host(b.host).port(b.port).build()
    }

    /** Requests to the server, sent the way that works from here. */
    val interceptor = Interceptor { chain ->
        val req = chain.request()
        val mine = session.server.toHttpUrlOrNull()
        if (mine == null || !choice || req.tag(Direct::class.java) != null || req.url.host != mine.host || req.url.port != mine.port || req.url.scheme != mine.scheme) return@Interceptor chain.proceed(req)
        val base = base()
        val viaHome = _atHome.value
        // Away on Wi-Fi: every so often, see whether home is back (its server may have been restarting).
        if (!viaHome && System.currentTimeMillis() - checkedAt > 60_000) checkQuietly()
        try {
            (if (viaHome) chain.withConnectTimeout(3, TimeUnit.SECONDS) else chain).proceed(req.newBuilder().url(onto(req.url, base)).build())
        } catch (e: IOException) {
            if (!viaHome || chain.call().isCanceled()) throw e
            homeFailed()
            // Only what can't have arrived is sent again, unless asking twice does no harm.
            if (req.method != "GET" && !neverArrived(e)) throw e
            chain.proceed(req.newBuilder().url(onto(req.url, elsewhere)).build())
        }
    }

    private fun checkQuietly() { check().also { synchronized(this) { checking = null } } }

    /**
     * The film itself. A link to InfiniDysk on the home network plays straight from it at home, and comes
     * through the server anywhere else. A public link does the opposite, to stay off the tunnel at home. Decided per request, so leaving home mid-film carries on.
     */
    fun film(direct: String, relayPath: String): Interceptor { var unreachable = false; return Interceptor { chain ->
        val req = chain.request()
        if (req.url != direct.toHttpUrlOrNull()) return@Interceptor chain.proceed(req)
        fun relay(): Response = chain.proceed(req.newBuilder().url(base() + relayPath).header("Authorization", "Bearer ${session.token}").build())
        val near = isLocalUrl(base())
        if (unreachable || isLocalUrl(direct) != near && (near || choice)) return@Interceptor relay()
        try {
            chain.withConnectTimeout(4, TimeUnit.SECONDS).proceed(req)
        } catch (e: IOException) {
            if (chain.call().isCanceled()) throw e
            if (choice) check()
            // InfiniDysk can't be reached from here: don't keep trying it for every part of this film.
            relay().also { unreachable = it.isSuccessful }
        }
    } }

    private fun neverArrived(e: IOException) = e is ConnectException || e is NoRouteToHostException || e is UnknownHostException

    /** Marks a request that must go exactly where it says (signing in to a server). */
    object Direct

    private companion object {
        val prober: OkHttpClient by lazy { OkHttpClient.Builder().connectTimeout(1200, TimeUnit.MILLISECONDS).readTimeout(1500, TimeUnit.MILLISECONDS).followRedirects(false).build() }
    }
}
