package com.walkerflix.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CastConnected
import androidx.compose.material.icons.filled.Forward30
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.CastState
import com.walkerflix.app.data.CastTo
import com.walkerflix.app.data.CastTrack
import com.walkerflix.app.data.Img

val CAST_BAR = 64.dp

/** While something's on a Chromecast: what it is, on every page. Tapping it opens the whole remote. */
@Composable
fun CastBar(app: AppState, modifier: Modifier) {
    val c by app.casting.state.collectAsState()
    var open by remember { mutableStateOf(false) }
    c.error?.let { why ->
        Menu(null, { app.casting.dismissError() }, cancel = false) {
            Text("Casting stopped", color = C.text, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.padding(start = 14.dp, end = 14.dp, top = 12.dp))
            Text(why, color = C.textSecondary, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.padding(14.dp))
            MenuItem("OK") { app.casting.dismissError() }
        }
    }
    val r = c.request ?: run { SideEffect { open = false }; return }
    val shape = RoundedCornerShape(16.dp)
    Box(modifier.widthIn(max = 560.dp).fillMaxWidth().height(CAST_BAR).clip(shape).background(C.surface).border(1.dp, C.border, shape)) {
        Row(Modifier.fillMaxSize().padding(end = 10.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            Focusable(Modifier.weight(1f).fillMaxHeight(), shape = shape, zoom = 1f, feel = Haptics::tap, onClick = { open = true }) {
                Row(Modifier.fillMaxSize().padding(start = 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                    if (r.poster != null) AsyncImage(Img.any(r.poster), null, Modifier.size(32.dp, 46.dp).clip(RoundedCornerShape(5.dp)).background(C.surfaceAlt), contentScale = ContentScale.Crop)
                    else MIcon(Icons.Default.CastConnected, 24.dp, null)
                    Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
                        Text(listOfNotNull(r.title, c.episode).joinToString(" · "), color = C.text, fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(c.doing, color = C.textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            PlayRound(app, c, 42.dp, 22.dp)
        }
        if (c.duration > 0) Box(Modifier.align(Alignment.BottomStart).fillMaxWidth((c.position / c.duration).toFloat().coerceIn(0f, 1f)).height(3.dp).background(C.brand))
    }
    if (open) CastRemote(app, c) { open = false }
}

@Composable
private fun PlayRound(app: AppState, c: CastState, size: androidx.compose.ui.unit.Dp, icon: androidx.compose.ui.unit.Dp) {
    Focusable(shape = CircleShape, enabled = !c.busy, feel = Haptics::tap, onClick = { app.casting.toggle() }) {
        Box(Modifier.size(size).background(C.brand), contentAlignment = Alignment.Center) {
            if (c.busy) CircularProgressIndicator(Modifier.size(icon), color = Color.White, strokeWidth = 2.dp)
            else Icon(if (c.state == "playing") Ion.pause else Ion.play, icon, Color.White, if (c.state == "playing") Modifier else Modifier.offset(x = 1.dp), label = if (c.state == "playing") "Pause" else "Play")
        }
    }
}

@Composable
private fun CastRemote(app: AppState, c: CastState, onDismiss: () -> Unit) {
    var pick by remember { mutableStateOf<String?>(null) }
    val cast = app.casting
    val r = c.request ?: return
    if (pick != null) {
        val sound = pick == "Audio"
        Menu(pick, { pick = null }) {
            fun choose(t: CastTrack?) { cast.pick(t); pick = null }
            if (!sound) MenuItem("Off", selected = c.words.none { it.on }) { choose(null) }
            (if (sound) c.sound else c.words).forEachIndexed { i, t -> MenuItem(t.label(i + 1), selected = t.on) { choose(t) } }
        }
        return
    }
    Menu(null, onDismiss, cancel = false) {
        Row(Modifier.fillMaxWidth().padding(14.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
            if (r.poster != null) AsyncImage(Img.any(r.poster), null, Modifier.size(60.dp, 90.dp).clip(RoundedCornerShape(8.dp)).background(C.surfaceAlt), contentScale = ContentScale.Crop)
            Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
                Text(r.title, color = C.text, fontSize = 18.sp, lineHeight = 23.sp, fontWeight = FontWeight.ExtraBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                c.episode?.let { Text(listOfNotNull(it, r.episodeTitle).joinToString(" · "), color = C.textSecondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
                Text(c.doing, color = C.brand, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            }
        }
        Where(c) { cast.seek(it) }
        Row(Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 16.dp), Arrangement.spacedBy(28.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) {
            @Composable fun Side(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, by: Int) =
                Focusable(shape = CircleShape, enabled = !c.busy, feel = Haptics::tap, onClick = { cast.seek(cast.state.value.position + by) }) { Box(Modifier.size(52.dp).background(C.surfaceAlt), contentAlignment = Alignment.Center) { MIcon(icon, 30.dp, label) } }
            Side(Icons.Default.Replay10, "Back 10 seconds", -10)
            PlayRound(app, c, 68.dp, 32.dp)
            Side(Icons.Default.Forward30, "Forward 30 seconds", 30)
        }
        c.next?.takeIf { c.state != "finding" }?.let { n -> MenuItem("Next episode", listOfNotNull("S${n.season} E${n.episode}", n.episodeTitle).joinToString(" · "), icon = Ion.playSkipForward) { cast.playNext() } }
        if (c.sound.size > 1) MenuItem("Audio", c.sound.withIndex().find { it.value.on }?.let { it.value.label(it.index + 1) }, icon = Ion.musicalNotesOutline) { pick = "Audio" }
        if (c.words.isNotEmpty()) MenuItem("Subtitles", c.words.withIndex().find { it.value.on }?.let { it.value.label(it.index + 1) } ?: "Off", icon = Ion.textOutline) { pick = "Subtitles" }
        MenuItem("Stop casting", icon = Ion.close, tint = C.danger, danger = true) { onDismiss(); cast.stop() }
        MenuItem("Close", onClick = onDismiss)
    }
}

/** The timeline, with the times under it. */
@Composable
private fun Where(c: CastState, onSeek: (Double) -> Unit) {
    var scrub by remember { mutableStateOf<Double?>(null) }
    val at = scrub ?: c.position
    val part = if (c.duration > 0) (at / c.duration).toFloat().coerceIn(0f, 1f) else 0f
    Column(Modifier.padding(horizontal = 22.dp)) {
        BoxWithConstraints(
            Modifier.fillMaxWidth().height(36.dp).pointerInput(c.duration) {
                awaitEachGesture {
                    val down = awaitFirstDown()
                    if (c.duration <= 0) return@awaitEachGesture
                    fun time(x: Float) = (x / size.width).coerceIn(0f, 1f) * c.duration
                    var t = time(down.position.x)
                    down.consume()
                    scrub = t
                    while (true) {
                        val p = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                        t = time(p.position.x)
                        p.consume()
                        if (!p.pressed) break
                        scrub = t
                    }
                    scrub = null
                    onSeek(t)
                }
            },
            contentAlignment = Alignment.CenterStart,
        ) {
            Box(Modifier.fillMaxWidth().height(6.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.2f))) { Box(Modifier.fillMaxWidth(part).fillMaxHeight().background(C.brand)) }
            Box(Modifier.offset(x = maxWidth * part - 10.dp).size(20.dp).clip(CircleShape).background(Color.White))
        }
        Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
            Text(clock(at), color = C.textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            if (c.duration > 0) Text("-" + clock(c.duration - at), color = C.textSecondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

/** Which Chromecast? */
@Composable
fun CastMenu(app: AppState, onDismiss: () -> Unit, onPick: (CastTo) -> Unit) {
    val found by app.casting.found.collectAsState()
    Menu("Cast to", onDismiss) {
        found.forEach { MenuItem(it.name, icon = Ion.tvOutline, tint = C.brand) { onPick(it) } }
        if (found.isEmpty()) Row(Modifier.padding(14.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            CircularProgressIndicator(Modifier.size(18.dp), color = C.brand, strokeWidth = 2.dp)
            Text("Looking for Chromecasts on this Wi-Fi", color = C.textSecondary, fontSize = 14.sp)
        }
    }
}
