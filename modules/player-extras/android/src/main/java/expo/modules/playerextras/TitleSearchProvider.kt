package expo.modules.playerextras

import android.app.SearchManager
import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.provider.BaseColumns
import org.json.JSONArray

// The Android TV system search ("Search" / the remote's mic on the home screen) asks this for
// WalkerFlix results. It searches a small index the app keeps up to date (My List, Continue
// Watching and Home's rows - set from JS with setSearchIndex), so it answers instantly and offline.
// Picking a result opens that title's page in WalkerFlix (SearchBus.ACTION_OPEN). Declared in the
// TV build's manifest only (plugins/withTvGlobalSearch.js).
class TitleSearchProvider : ContentProvider() {
  override fun onCreate() = true

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor {
    val raw = (selectionArgs?.firstOrNull() ?: uri.lastPathSegment ?: "").trim()
    val q = if (raw == SearchManager.SUGGEST_URI_PATH_QUERY) "" else raw.lowercase()
    val limit = uri.getQueryParameter("limit")?.toIntOrNull() ?: 20
    val cols = arrayOf(
      BaseColumns._ID,
      SearchManager.SUGGEST_COLUMN_TEXT_1,
      SearchManager.SUGGEST_COLUMN_TEXT_2,
      SearchManager.SUGGEST_COLUMN_RESULT_CARD_IMAGE,
      SearchManager.SUGGEST_COLUMN_CONTENT_TYPE,
      SearchManager.SUGGEST_COLUMN_PRODUCTION_YEAR,
      SearchManager.SUGGEST_COLUMN_DURATION,
      SearchManager.SUGGEST_COLUMN_INTENT_ACTION,
      SearchManager.SUGGEST_COLUMN_INTENT_DATA,
    )
    val cursor = MatrixCursor(cols)
    if (q.isEmpty()) return cursor
    val ctx = context ?: return cursor
    val json = ctx.getSharedPreferences(PREFS, 0).getString(KEY, null) ?: return cursor
    val items = try { JSONArray(json) } catch (e: Exception) { return cursor }
    // Whole words first ("office" -> The Office), then anything containing the text.
    val hits = (0 until items.length()).map { items.getJSONObject(it) }
      .filter { it.optString("title").lowercase().contains(q) }
      .sortedBy { o ->
        val t = o.optString("title").lowercase()
        when { t == q -> 0; t.startsWith(q) || t.removePrefix("the ").startsWith(q) -> 1; Regex("\\b" + Regex.escape(q)).containsMatchIn(t) -> 2; else -> 3 }
      }
      .take(limit)
    hits.forEachIndexed { i, o ->
      val type = o.optString("type")
      val year = o.optString("year")
      cursor.addRow(arrayOf<Any?>(
        i + 1,
        o.optString("title"),
        listOf(if (type == "tv") "TV show" else "Movie", year, o.optString("note")).filter { it.isNotEmpty() }.joinToString(" · "),
        o.optString("poster").ifEmpty { null },
        if (type == "tv") "video/tvshow" else "video/movie",
        year.toIntOrNull(),
        null,
        SearchBus.ACTION_OPEN,
        "walkerplay://discover/$type/${o.optLong("id")}",
      ))
    }
    return cursor
  }

  override fun getType(uri: Uri): String = SearchManager.SUGGEST_MIME_TYPE
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = 0

  companion object {
    const val PREFS = "walkerplay_search"
    const val KEY = "index"
  }
}
