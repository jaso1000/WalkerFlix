package com.walkerflix.app.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.util.concurrent.TimeUnit

val json = Json { ignoreUnknownKeys = true; isLenient = true; explicitNulls = false; encodeDefaults = true; coerceInputValues = true }

/** "Sony BRAVIA 4K" */
val deviceModel: String = listOf(android.os.Build.MANUFACTURER, android.os.Build.MODEL).filter { !it.isNullOrBlank() }.distinct().joinToString(" ").ifEmpty { "Android" }
/** What Watch Stats calls this device. Headers take plain letters only. */
private val deviceHeader = "${if (com.walkerflix.app.BuildConfig.TV) "TV" else "Phone"} app - $deviceModel".filter { it in ' '..'~' }.take(60)

class ApiError(message: String, val status: Int = 0) : Exception(message)
/** Playing on this device was turned off (Settings > Admin). */
class StoppedByAdmin(message: String) : Exception(message)

/** The signed-in WalkerFlix server: its address and session token (Bearer). Stored on the device. */
class Session(ctx: Context) {
    private val prefs = ctx.getSharedPreferences("session", Context.MODE_PRIVATE)
    var server: String
        get() = prefs.getString("server", "") ?: ""
        set(v) = prefs.edit().putString("server", v.trimEnd('/')).apply()
    var token: String?
        get() = prefs.getString("token", null)
        set(v) = prefs.edit().putString("token", v).apply()
    var username: String?
        get() = prefs.getString("username", null)
        set(v) = prefs.edit().putString("username", v).apply()
    /** Who's watching on THIS device (like the Expo apps' per-device active profile). */
    var activeProfile: String?
        get() = prefs.getString("profile", null)
        set(v) = prefs.edit().putString("profile", v).apply()
    val signedIn get() = server.isNotEmpty() && !token.isNullOrEmpty()
}

/** One OkHttp client for the API, images (Coil) and video (Media3) - shared connection pool and cache. */
object Http {
    lateinit var client: OkHttpClient
    var routes: Routes? = null
    fun init(ctx: Context) {
        client = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .cache(okhttp3.Cache(File(ctx.cacheDir, "http"), 50L * 1024 * 1024))
            .addInterceptor { chain -> routes?.interceptor?.intercept(chain) ?: chain.proceed(chain.request()) }
            .build()
    }
}

class Api(private val session: Session, private val onLocked: (path: String) -> Unit = {}, /** What the admin set for this device: avoiding DTS (null = up to the device), and limits as server/src/limits.ts says them. */ private val onRules: (noDts: Boolean?, limits: String) -> Unit = { _, _ -> }, private val onSignedOut: () -> Unit = {}) {
    val base get() = session.server
    val authHeader get() = "Bearer ${session.token}"
    private val JSON_TYPE = "application/json".toMediaType()

    suspend fun raw(method: String, path: String, body: JsonElement? = null, server: String = session.server, auth: Boolean = true, quick: Boolean = false): JsonElement =
        send(method, path, body?.let { json.encodeToString(JsonElement.serializer(), it).toRequestBody(JSON_TYPE) }, server, auth, quick) { read(it) }
    /** Sends a file. */
    suspend fun upload(path: String, file: ByteArray): JsonElement = send("POST", path, file.toRequestBody("application/octet-stream".toMediaType())) { read(it) }
    /** Asks for a file, and writes it out. */
    suspend fun download(path: String, body: JsonElement, to: java.io.OutputStream) { send("POST", path, json.encodeToString(JsonElement.serializer(), body).toRequestBody(JSON_TYPE)) { res -> res.body!!.byteStream().use { it.copyTo(to) } } }

    private fun read(res: okhttp3.Response): JsonElement = runCatching { json.parseToJsonElement(res.body?.string().orEmpty()) }.getOrNull() ?: JsonObject(emptyMap())
    private suspend fun <T> send(method: String, path: String, rb: okhttp3.RequestBody?, server: String = session.server, auth: Boolean = true, quick: Boolean = false, answer: (okhttp3.Response) -> T): T =
        withContext(Dispatchers.IO) {
            val b = Request.Builder().url(server + path)
            if (!auth) b.tag(Routes.Direct::class.java, Routes.Direct)
            if (auth) session.token?.let { b.header("Authorization", "Bearer $it").header("X-WalkerFlix-Device", deviceHeader).header("X-WalkerFlix-Version", com.walkerflix.app.BuildConfig.VERSION_NAME) }
            b.method(method, rb ?: if (method == "GET" || method == "DELETE") null else "{}".toRequestBody(JSON_TYPE))
            (if (quick) Http.client.newBuilder().callTimeout(6, TimeUnit.SECONDS).build() else Http.client).newCall(b.build()).execute().use { res ->
                // Not from an answer kept earlier: what it says may have changed since.
                if (auth && res.networkResponse != null) res.header("X-WalkerFlix-Limits")?.let { onRules(when (res.header("X-WalkerFlix-No-DTS")) { "1" -> true; "0" -> false; else -> null }, it) }
                if (!res.isSuccessful) {
                    val msg = (read(res) as? JsonObject)?.get("error")?.jsonPrimitive?.content ?: "Server error ${res.code}"
                    // Only the server's own "your session is gone" carries this header; a wrong password doesn't.
                    if (res.code == 403 && auth && res.header("X-WalkerFlix-Locked") != null) onLocked(path)
                    if (res.code == 401 && auth && res.header("WWW-Authenticate") != null) onSignedOut()
                    throw ApiError(msg, res.code)
                }
                answer(res)
            }
        }

    suspend inline fun <reified T> get(path: String): T = json.decodeFromJsonElement(raw("GET", path))
    suspend inline fun <reified T> post(path: String, body: JsonElement): T = json.decodeFromJsonElement(raw("POST", path, body))
}
