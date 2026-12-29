package expo.modules.playerextras

import android.app.SearchManager
import android.content.Intent

// Android TV search hand-off between MainActivity (patched in by plugins/withTvGlobalSearch.js) and
// JS (PlayerExtrasModule's "onTvSearch" event). Three things arrive here:
//  - the remote's search/mic key while WalkerFlix is open  -> { kind: "voice" }
//  - a typed/spoken search the system passed to us        -> { kind: "query", query }
//  - a WalkerFlix result picked from the TV's own search   -> { kind: "open", path }
// Anything that comes before JS is listening (e.g. the app was launched from a search result) is
// kept as `pending` until JS asks for it.
object SearchBus {
  const val ACTION_OPEN = "com.jaso1000.walkerplay.OPEN_TITLE"
  var listener: ((Map<String, String>) -> Unit)? = null
  var pending: Map<String, String>? = null

  fun emit(event: Map<String, String>) {
    val l = listener
    if (l != null) l(event) else pending = event
  }

  /** Returns true if the intent was a search hand-off (and has been consumed). */
  fun fromIntent(intent: Intent?): Boolean {
    if (intent == null) return false
    when (intent.action) {
      ACTION_OPEN -> {
        val path = intent.data?.let { "/" + (it.host ?: "") + (it.path ?: "") } ?: return false
        emit(mapOf("kind" to "open", "path" to path))
      }
      Intent.ACTION_SEARCH -> {
        val q = intent.getStringExtra(SearchManager.QUERY)?.trim().orEmpty()
        emit(if (q.isEmpty()) mapOf("kind" to "voice") else mapOf("kind" to "query", "query" to q))
      }
      else -> return false
    }
    intent.action = Intent.ACTION_MAIN
    intent.data = null
    return true
  }
}
