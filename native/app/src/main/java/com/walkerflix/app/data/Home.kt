package com.walkerflix.app.data

import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update

data class HomeData(
    val key: String = "",
    val at: Long = 0,
    val loading: Boolean = false,
    val rows: Map<String, List<TmdbItem>> = emptyMap(),
    val providers: List<Named> = emptyList(),
    val studios: List<Named> = emptyList(),
    val error: String? = null,
)

/**
 * Home's Discover rows. Kept while the app runs, so coming back to Home shows them at once; loaded
 * again after half an hour, or when the profile, kids level or region changes.
 */
class Home(private val tmdb: Tmdb, private val kids: KidsFilter, private val prefs: DevicePrefs) {
    private val _data = MutableStateFlow(HomeData())
    val data: StateFlow<HomeData> = _data

    suspend fun load(profile: String, w: WatchState) = coroutineScope {
        val region = prefs.region.value
        val key = "$profile|${kids.rule}|$region"
        val cur = _data.value
        if (cur.key == key && cur.rows.isNotEmpty() && System.currentTimeMillis() - cur.at < 30 * 60_000) return@coroutineScope
        _data.value = if (cur.key == key) cur.copy(loading = true, error = null) else HomeData(key, loading = true)
        fun put(name: String, items: List<TmdbItem>) = _data.update { if (it.key == key) it.copy(rows = it.rows + (name to items)) else it }
        var error: String? = null
        val seeds = pickSeeds(w)
        fun row(name: String, load: suspend () -> List<TmdbItem>) = async {
            try { put(name, load()) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message }
        }
        val jobs = listOf(
            row("picks") { tmdb.picksPage(seeds, pickSkip(w), "all", 1).items.take(20) },
            row("trending") { tmdb.category("trending", "all", 1).items.take(15) },
            row("athome") { tmdb.newAtHome(region).take(20) },
            row("popular") { tmdb.category("popular", "all", 1).items.take(15) },
            row("soon") { tmdb.comingSoon(region) },
            row("upcoming") { tmdb.category("upcoming", "all", 1).items.filter { it.known() }.take(15) },
            async { runCatching { tmdb.providers(null, region).take(20) }.onSuccess { p -> _data.update { if (it.key == key) it.copy(providers = p) else it } } },
            async { runCatching { tmdb.studios() }.onSuccess { s -> _data.update { if (it.key == key) it.copy(studios = s) else it } } },
        )
        jobs.forEach { it.await() }
        _data.update { if (it.key == key) it.copy(loading = false, at = if (it.rows.values.any { r -> r.isNotEmpty() }) System.currentTimeMillis() else 0, error = if (it.rows.values.all { r -> r.isEmpty() }) error else null) else it }
    }

    fun clear() { _data.value = HomeData() }
}
