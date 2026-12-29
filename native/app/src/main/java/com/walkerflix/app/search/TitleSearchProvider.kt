package com.walkerflix.app.search

import android.app.SearchManager
import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.provider.BaseColumns

/**
 * What Android TV's own search (home screen, the remote's mic) asks for WalkerFlix results. Read-only,
 * and answered from the small index the app keeps on the device. TV build only (src/tv manifest).
 */
class TitleSearchProvider : ContentProvider() {
    override fun onCreate() = true

    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, args: Array<out String>?, sort: String?): Cursor {
        val out = MatrixCursor(
            arrayOf(
                BaseColumns._ID, SearchManager.SUGGEST_COLUMN_TEXT_1, SearchManager.SUGGEST_COLUMN_TEXT_2, SearchManager.SUGGEST_COLUMN_RESULT_CARD_IMAGE, SearchManager.SUGGEST_COLUMN_CONTENT_TYPE,
                SearchManager.SUGGEST_COLUMN_PRODUCTION_YEAR, SearchManager.SUGGEST_COLUMN_DURATION, SearchManager.SUGGEST_COLUMN_INTENT_ACTION, SearchManager.SUGGEST_COLUMN_INTENT_DATA,
            )
        )
        val q = (args?.firstOrNull() ?: uri.lastPathSegment ?: "").let { if (it == SearchManager.SUGGEST_URI_PATH_QUERY) "" else it }
        val ctx = context ?: return out
        SearchIndex.find(ctx, q, uri.getQueryParameter("limit")?.toIntOrNull() ?: 20).forEachIndexed { i, t ->
            val tv = t.type == "tv"
            out.addRow(
                arrayOf<Any?>(
                    i + 1, t.title, listOfNotNull(if (tv) "TV show" else "Movie", t.year, t.note?.ifEmpty { null }).joinToString(" · "), t.poster, if (tv) "video/tvshow" else "video/movie",
                    t.year?.toIntOrNull(), null, OPEN_TITLE, "walkerplay://discover/${t.type}/${t.id}",
                )
            )
        }
        return out
    }

    override fun getType(uri: Uri): String = SearchManager.SUGGEST_MIME_TYPE
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, args: Array<out String>?) = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<out String>?) = 0
}
