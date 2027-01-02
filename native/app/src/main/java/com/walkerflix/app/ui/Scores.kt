package com.walkerflix.app.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.walkerflix.app.data.*
import java.net.URLEncoder

// A title's age rating, its scores with each source's mark, and its reviews. The marks are drawn here, in
// the style of the real ones. The web app's are in src/components/TitleScores.tsx and Reviews.tsx.

private val STAR = Color(0xFFF5C518)

/** One source's score. `mark` is written on its own colour; `emoji` stands on its own. */
class Score(val label: String, val value: String, val url: String, val emoji: String? = null, val mark: String? = null, val back: Color = Color.Transparent, val ink: Color = Color.Black, /** One that's a picture. */ val drawn: (@Composable () -> Unit)? = null)

private fun inAddress(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")

fun scoresOf(r: Ratings?, d: Detail, type: String, id: Int, imdb: String?): List<Score> {
    val q = inAddress(d.label)
    val rotten = "https://www.rottentomatoes.com/search?search=$q"
    return listOfNotNull(
        r?.imdb?.let { Score("IMDb", "%.1f".format(it), if (imdb != null) "https://www.imdb.com/title/$imdb/" else "https://www.imdb.com/find/?q=$q", mark = "IMDb", back = STAR) },
        r?.tomatoes?.let { Score("Rotten Tomatoes critics", "$it%", rotten, "🍅") },
        r?.popcorn?.let { Score("Rotten Tomatoes audience", "$it%", rotten, "🍿") },
        d.voteAverage?.takeIf { it > 0 }?.let { Score("TMDB", "%.1f".format(it), "https://www.themoviedb.org/$type/$id", drawn = { TmdbMark() }) },
        r?.metacritic?.let { Score("Metacritic", "$it", "https://www.metacritic.com/search/$q/", drawn = { MetacriticMark() }) },
    )
}

/** An episode has IMDb's and TMDB's, and nobody else's. */
fun episodeScores(imdb: Double?, tmdb: Double?, show: Int, s: Int, e: Int, showImdb: String?): List<Score> = listOfNotNull(
    imdb?.let { Score("IMDb", "%.1f".format(it), if (showImdb != null) "https://www.imdb.com/title/$showImdb/episodes/?season=$s" else "https://www.imdb.com/", mark = "IMDb", back = STAR) },
    tmdb?.takeIf { it > 0 }?.let { Score("TMDB", "%.1f".format(it), "https://www.themoviedb.org/tv/$show/season/$s/episode/$e", drawn = { TmdbMark() }) },
)

// TMDB's own logo, which it lets apps that credit it show (README.md). The web app's is in TitleScores.tsx.
private val TMDB_LETTERS by lazy { PathParser().parsePathString("M0 1.25H9M4.5 1.25V8.5M12.25 8.5V1.2L16 5.8L19.75 1.2V8.5M24.25 12.75H26.8a3 3 0 0 1 0 6H24.25ZM35.25 12.75H39.6a1.5 1.5 0 0 1 0 3H35.25M39.6 15.75H40.5a1.5 1.5 0 0 1 0 3H35.25V12.75").toPath() }
private val TMDB_PILLS by lazy { PathParser().parsePathString("M28.25 4.25H39.75M4.25 15.75H15.75").toPath() }

@Composable
private fun TmdbMark() = Canvas(Modifier.size(32.dp, 14.5.dp)) {
    val fade = Brush.horizontalGradient(0f to Color(0xFF90CEA1), 0.56f to Color(0xFF3CBEC9), 1f to Color(0xFF00B3E5), startX = 0f, endX = 44f)
    scale(size.width / 44f, Offset.Zero) {
        drawPath(TMDB_LETTERS, fade, style = Stroke(2.3f))
        drawPath(TMDB_PILLS, fade, style = Stroke(8.5f, cap = StrokeCap.Round))
    }
}

// In the style of Metacritic's: a gold ring round a leaning M.
private val LEANING_M by lazy { PathParser().parsePathString("M6.2 14.2V6.6L10 11L13.8 6.6V14.2").toPath() }

@Composable
private fun MetacriticMark() = Canvas(Modifier.size(16.dp)) {
    scale(size.width / 20f, Offset.Zero) {
        drawCircle(Color(0xFF1A1A1A), 8.7f, Offset(10f, 10f))
        drawCircle(Color(0xFFFFBD3F), 8.7f, Offset(10f, 10f), style = Stroke(2.6f))
        rotate(-25f, Offset(10f, 10f)) { drawPath(LEANING_M, Color.White, style = Stroke(2.3f)) }
    }
}

/** A mark and its number. */
@Composable
fun ScoreMark(s: Score) = Row(Modifier.clearAndSetSemantics { contentDescription = "${s.label} ${s.value}" }, Arrangement.spacedBy(5.dp), Alignment.CenterVertically) {
    if (s.emoji != null) Text(s.emoji, fontSize = 14.sp, lineHeight = 17.sp)
    s.drawn?.invoke()
    if (s.mark != null) Text(s.mark, color = s.ink, fontSize = 10.sp, lineHeight = 13.sp, fontWeight = FontWeight.Black, maxLines = 1, modifier = Modifier.clip(RoundedCornerShape(3.dp)).background(s.back).padding(horizontal = 4.dp, vertical = 1.dp))
    Text(s.value, color = C.text, fontSize = 13.sp, lineHeight = 17.sp, fontWeight = FontWeight.Bold, maxLines = 1)
}

/** PG-13 in a box. Pressing it says what that means. Common Sense Media's own rating isn't free to show, so it leads to theirs. */
@Composable
fun AgeBadge(app: AppState, type: String, age: String, title: String, region: String) {
    var open by remember { mutableStateOf(false) }
    // Other sites aren't kept to a kids profile's limits.
    Focusable(shape = RoundedCornerShape(5.dp), zoom = 1.1f, memoryKey = "age", enabled = app.profile.value?.kids == null, onClick = { open = true }) {
        Text(age, color = C.text, fontSize = 12.sp, lineHeight = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, modifier = Modifier.border(1.dp, C.textMuted, RoundedCornerShape(5.dp)).padding(horizontal = 6.dp, vertical = 1.dp).semantics { contentDescription = "Rated $age" })
    }
    if (!open) return
    val meaning by produceState("") { value = try { app.tmdb.ageMeaning(type, age, region) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { "" } }
    val guide = "https://www.commonsensemedia.org/search/${inAddress(title)}"
    val uri = LocalUriHandler.current
    Menu("Rated $age", { open = false }, cancel = false) {
        if (meaning.isNotEmpty()) Text(meaning, color = C.text, fontSize = 15.sp, lineHeight = 22.sp, modifier = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 14.dp))
        if (LocalTv.current) Row(Modifier.padding(start = 14.dp, end = 14.dp, bottom = 14.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically) {
            Box(Modifier.clip(RoundedCornerShape(10.dp)).background(Color.White).padding(10.dp)) { QrPicture(guide, 120.dp) }
            Text("Scan for Common Sense Media’s guide for parents: what’s in it, and who it’s for.", color = C.textSecondary, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.weight(1f))
        } else MenuItem("Common Sense Media", "A guide for parents: what’s in it, and who it’s for", icon = Ion.openOutline) { open = false; SteppedOut.open { uri.openUri(guide) } }
        MenuItem("Close") { open = false }
    }
}

@Composable
fun QrPicture(text: String, size: Dp) {
    val m = remember(text) { qrOf(text) }
    Canvas(Modifier.size(size).semantics { contentDescription = "QR code" }) {
        val s = this.size.width / m.width
        for (y in 0 until m.height) for (x in 0 until m.width) if (m[x, y]) drawRect(Color.Black, Offset(x * s, y * s), Size(s + 0.5f, s + 0.5f))
    }
}

@Composable
fun ReviewRow(reviews: List<Review>) {
    var open by remember { mutableStateOf<Review?>(null) }
    val tv = LocalTv.current
    MediaRow("Reviews", reviews, { it.id }, fromStart = true) { _, r ->
        Focusable(Modifier.width(if (tv) 320.dp else 290.dp), shape = RoundedCornerShape(14.dp), zoom = 1.03f, memoryKey = "review-${r.id}", onClick = { open = r }) {
            Column(Modifier.fillMaxWidth().background(C.surface).padding(14.dp), Arrangement.spacedBy(10.dp)) {
                Reviewer(r)
                Text(r.text.replace(Regex("\n+"), " "), color = C.textSecondary, fontSize = 13.sp, lineHeight = 19.sp, minLines = 4, maxLines = 4, overflow = TextOverflow.Ellipsis)
            }
        }
    }
    open?.let { r ->
        Menu(null, { open = null }, cancel = false) {
            Box(Modifier.padding(14.dp)) { Reviewer(r) }
            // In pieces on TV, for the remote to step down through.
            if (tv) inPieces(r.text).forEach { p -> Focusable(Modifier.fillMaxWidth(), shape = RoundedCornerShape(8.dp), zoom = 1f, onClick = { open = null }) { Words(p) } } else Words(r.text)
            MenuItem("Close") { open = null }
        }
    }
}

@Composable
private fun Words(s: String) = Text(s, color = C.text, fontSize = 15.sp, lineHeight = 22.sp, modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp))

private val COLOURS = listOf(0xFFC2455B, 0xFF3F6FD8, 0xFF2F8F6B, 0xFF9A5BC7, 0xFFB9772B, 0xFF2C8CA6)

@Composable
private fun Reviewer(r: Review) = Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
    Box(Modifier.size(36.dp).clip(CircleShape).background(if (r.face != null) C.surfaceAlt else Color(COLOURS[r.who.sumOf { it.code } % COLOURS.size])), contentAlignment = Alignment.Center) {
        if (r.face != null) AsyncImage(Img.face(r.face), null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        else Text(String(Character.toChars(r.who.codePointAt(0))).uppercase(), color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
    }
    Column(Modifier.weight(1f)) {
        Text(r.who, color = C.text, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        longDate(r.date)?.let { Text(it, color = C.textMuted, fontSize = 12.sp, lineHeight = 16.sp) }
    }
    if (r.score != null) Row(Modifier.clip(RoundedCornerShape(6.dp)).background(STAR.copy(alpha = 0.16f)).padding(horizontal = 7.dp, vertical = 3.dp).clearAndSetSemantics { contentDescription = "${r.score} out of 10" }, Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
        Icon(Ion.star, 12.dp, STAR); Text("${r.score}", color = STAR, fontSize = 13.sp, lineHeight = 16.sp, fontWeight = FontWeight.ExtraBold)
    }
}
