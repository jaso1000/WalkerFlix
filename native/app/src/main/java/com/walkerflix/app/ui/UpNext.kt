package com.walkerflix.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.walkerflix.app.data.PlayRequest

/**
 * The next episode, over the end credits: its picture, name and a countdown. On a short screen (a
 * phone on its side) the picture goes beside the words instead of above them.
 */
@Composable
fun UpNextCard(modifier: Modifier, n: PlayRequest, image: String?, screen: Dp, short: Boolean, countdown: Int?, enabled: Boolean, onPlay: () -> Unit, onHide: () -> Unit, focus: FocusRequester? = null) {
    val shape = RoundedCornerShape(12.dp)
    val box = modifier.width(minOf(if (short) 460.dp else 400.dp, screen * 0.9f)).clip(shape).background(Color(0xF0131419)).border(1.dp, C.border, shape)
    val picture: @Composable (Modifier) -> Unit = { m ->
        Focusable(m, shape = RoundedCornerShape(if (short) 8.dp else 0.dp), enabled = !LocalTv.current, zoom = 1f, onClick = onPlay) {
            Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(C.surfaceAlt), Alignment.Center) {
                AsyncImage(image, "Next episode", Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
            }
        }
    }
    val words: @Composable (Modifier) -> Unit = { m ->
        Column(m, Arrangement.spacedBy(6.dp)) {
            Text("UP NEXT", color = C.brand, fontSize = 12.sp, fontWeight = FontWeight.Black, letterSpacing = 1.2.sp)
            Text(n.episodeTitle ?: "Episode ${n.episode}", color = Color.White, fontSize = if (short) 16.sp else 19.sp, fontWeight = FontWeight.Bold, maxLines = if (short) 1 else 2, overflow = TextOverflow.Ellipsis)
            Text(listOfNotNull("S${n.season} E${n.episode}", n.runtimeMinutes?.takeIf { it > 0 }?.let { "$it min" }).joinToString(" · "), color = C.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Row(Modifier.padding(top = 4.dp), Arrangement.spacedBy(8.dp)) {
                Focusable(shape = RoundedCornerShape(6.dp), enabled = enabled, focusRequester = focus, onClick = onPlay) {
                    Row(Modifier.background(C.brand).padding(horizontal = 16.dp, vertical = 10.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
                        Icon(Ion.play, 16.dp, Color.White)
                        Text(if (countdown != null) "Play now · $countdown" else "Play now", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1)
                    }
                }
                Focusable(shape = RoundedCornerShape(6.dp), enabled = enabled, onClick = onHide) { Text("Hide", color = C.textSecondary, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.background(C.surfaceAlt).padding(horizontal = 16.dp, vertical = 10.dp)) }
            }
        }
    }
    if (short) Row(box.padding(12.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) { picture(Modifier.weight(0.8f)); words(Modifier.weight(1f)) }
    else Column(box) { picture(Modifier.fillMaxWidth()); words(Modifier.padding(16.dp)) }
}

/** Netflix's question: several episodes have started by themselves and nobody's touched anything. */
@Composable
fun StillWatching(show: String, next: PlayRequest, onYes: () -> Unit, onNo: () -> Unit) {
    // Nothing underneath can be tapped through this. Its own memory, or the player's buttons having had focus leaves it without.
    CompositionLocalProvider(LocalFocusMemory provides remember { FocusMemory() }) { Centered(Modifier.background(Color(0xF0131419)).pointerInput(Unit) { detectTapGestures { } }) {
        Text("Are you still watching", color = C.textSecondary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
        Text("$show?", color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center, lineHeight = 34.sp)
        Text("Next: S${next.season} E${next.episode}" + (next.episodeTitle?.let { " · $it" } ?: ""), color = C.textMuted, fontSize = 14.sp, textAlign = TextAlign.Center)
        Column(Modifier.padding(top = 10.dp).width(IntrinsicSize.Max), Arrangement.spacedBy(10.dp)) {
            ActionButton("Continue watching", Ion.play, primary = true, modifier = Modifier.fillMaxWidth(), initial = true, onClick = onYes)
            ActionButton("I’m done", modifier = Modifier.fillMaxWidth(), onClick = onNo)
        }
    } }
}
