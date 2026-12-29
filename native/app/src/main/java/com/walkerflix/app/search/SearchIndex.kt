package com.walkerflix.app.search

import android.content.Context
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.HomeData
import com.walkerflix.app.data.Img
import com.walkerflix.app.data.Progress
import com.walkerflix.app.data.WatchState
import com.walkerflix.app.data.continueLabel
import com.walkerflix.app.data.json
import kotlinx.serialization.Serializable

@Serializable
data class IndexItem(val type: String, val id: Int, val title: String, val year: String? = null, val poster: String? = null, val note: String? = null)

/**
 * Titles Android TV's own search can find in WalkerFlix (see TitleSearchProvider): what you're
 * watching, My List and what's on Home. Filled from the profile in use, so a kids profile only offers
 * what it can see.
 */
object SearchIndex {
    private const val PREFS = "titlesearch"
    private var last = 0

    fun update(app: AppState, cont: List<Progress>, w: WatchState, home: HomeData) {
        val items = buildList {
            cont.forEach { add(IndexItem(it.type, it.tmdbId, it.title, it.year?.toString(), Img.any(it.poster), continueLabel(it))) }
            w.list.forEach { add(IndexItem(it.type, it.tmdbId, it.title, it.year, Img.any(it.poster), "In My List")) }
            home.rows.values.flatten().forEach { add(IndexItem(it.typeOr("movie"), it.id, it.label, it.date?.take(4), Img.poster(it.posterPath))) }
        }.filter { it.title.isNotEmpty() }.distinctBy { "${it.type}:${it.id}" }
        if (items.hashCode() == last) return
        last = items.hashCode()
        app.context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("index", json.encodeToString(items)).apply()
    }

    fun find(ctx: Context, query: String, limit: Int): List<IndexItem> {
        val q = query.trim().lowercase()
        if (q.length < 2) return emptyList()
        val all = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("index", null)?.let { runCatching { json.decodeFromString<List<IndexItem>>(it) }.getOrNull() } ?: return emptyList()
        return all.mapNotNull { i ->
            val t = i.title.lowercase()
            val rank = when { t == q -> 0; t.startsWith(q) -> 1; t.split(' ').any { it.startsWith(q) } -> 2; q in t -> 3; else -> return@mapNotNull null }
            rank to i
        }.sortedBy { it.first }.take(limit).map { it.second }
    }

    fun clear(ctx: Context) { last = 0; ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply() }
}

const val OPEN_TITLE = "com.jaso1000.walkerplay.OPEN_TITLE"
