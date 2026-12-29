package com.walkerflix.app.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkerflix.app.BuildConfig
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.BITRATES
import com.walkerflix.app.data.HEIGHTS
import com.walkerflix.app.data.HereLimits
import com.walkerflix.app.data.KIDS_LEVELS
import com.walkerflix.app.data.PROFILE_COLORS
import com.walkerflix.app.data.Profile
import com.walkerflix.app.data.forMobile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

private val AVATARS = listOf("🦊", "🐼", "🐯", "🦁", "🐸", "🐙", "🦄", "🐶", "🐱", "🐨", "🐵", "🐧", "🦖", "🦈", "🐝", "🦉", "👾", "🤖", "👻", "🚀", "🦸", "🧙", "🎮", "⚽", "🍕", "🍩", "🌈", "⭐")

/** A new profile, sharing the services of the one in use. */
private fun newProfile(name: String, kids: String?, from: String?) = Profile(
    id = "p" + System.currentTimeMillis().toString(36) + (100..999).random().toString(36), name = name.trim().take(60), kids = kids, servicesFrom = from,
    color = PROFILE_COLORS.indices.random(), avatar = AVATARS.random(),
)

/** Puts a profile at [to] in the list everyone picks from (0 = first). */
internal fun moveProfile(all: List<Profile>, id: String, to: Int): List<Profile> {
    // A profile without a colour of its own gets one from its place in the list: keep the one it has.
    val fixed = all.mapIndexed { i, p -> if (p.color == null) p.copy(color = i) else p }
    return fixed.filter { it.id != id }.toMutableList().apply { add(to, fixed.first { it.id == id }) }
}

/** A square 256px JPEG of a photo, right way up, as the data URL the server stores. */
private fun readPhoto(ctx: Context, uri: Uri): String? = runCatching {
    val r = ctx.contentResolver
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    r.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, bounds) }
    val opts = BitmapFactory.Options().apply { inSampleSize = (minOf(bounds.outWidth, bounds.outHeight) / 512).coerceAtLeast(1).takeHighestOneBit() }
    val bmp = r.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, opts) }!!
    val turn = r.openInputStream(uri)!!.use { s ->
        when (runCatching { ExifInterface(s).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) }.getOrDefault(1)) { 3 -> 180f; 6 -> 90f; 8 -> 270f; else -> 0f }
    }
    val side = minOf(bmp.width, bmp.height)
    val m = Matrix().apply { postRotate(turn); postScale(256f / side, 256f / side) }
    val square = Bitmap.createBitmap(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, m, true)
    val out = ByteArrayOutputStream()
    square.compress(Bitmap.CompressFormat.JPEG, 80, out)
    "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
}.getOrNull()?.takeIf { it.length <= 200_000 }

/** Who's watching, and (Manage) adding, editing and removing profiles. */
@Composable
fun WhoScreen(app: AppState, manage: Boolean, again: Boolean, onBack: (() -> Unit)?, enter: () -> Unit) {
    val tv = LocalTv.current
    val profiles by app.profiles.collectAsState()
    val current by app.profile.collectAsState()
    var managing by remember { mutableStateOf(manage) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf<String?>(null) }
    var pinFor by remember { mutableStateOf<Pair<Profile, () -> Unit>?>(null) }
    var editing by remember { mutableStateOf<String?>(null) }
    var adding by remember { mutableStateOf(false) }
    var attempt by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(attempt) {
        error = null
        try { app.loadProfiles() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message }
    }
    // On a device a child was last using, profiles can't be changed until someone else signs in to theirs.
    val last = current ?: profiles.find { it.id == app.session.activeProfile }
    val canManage = last?.kids == null

    fun save(list: List<Profile>) = scope.launch { try { app.saveProfiles(list); error = null } catch (e: Exception) { error = e.message ?: "Couldn’t save" } }
    fun open(p: Profile) {
        busy = p.id
        scope.launch { try { app.switchTo(p); enter() } catch (e: Exception) { error = e.message ?: "Couldn’t open this profile" }; busy = null }
    }
    fun withPin(p: Profile, then: () -> Unit) { if (p.pin != null && (again || p.id != current?.id)) pinFor = p to then else then() }
    BackHandler(managing && !manage) { managing = false }

    Box(Modifier.fillMaxSize().background(C.background).systemBarsPadding()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(26.dp, Alignment.CenterVertically),
        ) {
            Text(if (managing) "Manage profiles" else "Who’s watching?", color = C.text, fontSize = if (tv) 30.sp else 26.sp, fontWeight = FontWeight.ExtraBold)
            if (profiles.isEmpty() && error == null) CircularProgressIndicator(color = C.brand)
            val size = if (tv) 112.dp else 96.dp
            val haptics = rememberHaptics()
            FlowRow(Modifier.widthIn(max = 760.dp), Arrangement.spacedBy(if (tv) 24.dp else 18.dp, Alignment.CenterHorizontally), Arrangement.spacedBy(18.dp)) {
                profiles.forEachIndexed { i, p -> key(p.id) {
                    val pick = { haptics.tap(); withPin(p) { if (managing) editing = p.id else open(p) } }
                    Column(Modifier.width(size + 8.dp).wholeCard(pick), horizontalAlignment = Alignment.CenterHorizontally) {
                        Focusable(shape = RoundedCornerShape(16.dp), memoryKey = "who-${p.id}", initial = p.id == (last?.id ?: profiles.first().id), onClick = pick) {
                            Avatar(p, i, size, 16.dp)
                            if (managing || busy == p.id) Box(Modifier.size(size).background(Color.Black.copy(alpha = 0.45f)), contentAlignment = Alignment.Center) {
                                if (busy == p.id) CircularProgressIndicator(Modifier.size(28.dp), color = Color.White) else Icon(Ion.pencil, 28.dp, Color.White)
                            }
                        }
                        Row(Modifier.padding(top = 9.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
                            Text(p.name, color = C.text, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                            if (p.pin != null) Icon(Ion.lockClosed, 12.dp, C.textMuted, label = "Has a PIN")
                        }
                        if (p.kids != null) Text("KIDS", color = C.brand, fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 1.sp)
                    }
                } }
            }
            error?.let { Text(it, color = C.danger, fontSize = 14.sp, textAlign = TextAlign.Center) }
            if (profiles.isEmpty() && error != null) ActionButton("Try again", Ion.refresh, initial = true) { attempt++ }
            if (canManage && profiles.isNotEmpty()) {
                FlowRow(Modifier, Arrangement.spacedBy(12.dp, Alignment.CenterHorizontally), Arrangement.spacedBy(12.dp)) {
                    SmallButton("Add profile", Ion.add, "who-add") { adding = true }
                    SmallButton(if (managing) "Done" else "Manage profiles", if (managing) Ion.checkmark else Ion.pencil, "who-manage") { if (manage && onBack != null) onBack() else managing = !managing }
                }
                if (profiles.any { it.kids != null } && last != null && last.pin == null) Text("Give your own profile a PIN so kids can’t switch to it.", color = C.textMuted, fontSize = 13.sp, textAlign = TextAlign.Center)
            }
        }
        if (onBack != null && !tv) Focusable(Modifier.padding(8.dp), shape = CircleShape, onClick = onBack) { Box(Modifier.size(44.dp), contentAlignment = Alignment.Center) { Icon(Ion.arrowBack, 24.dp, C.text, label = "Back") } }
    }

    pinFor?.let { (p, then) -> PinPad("Enter ${p.name}’s PIN", check = p.pin, onDismiss = { pinFor = null }) { pinFor = null; then() } }
    if (adding) AddProfile({ adding = false }) { name, kids -> adding = false; save(profiles + newProfile(name, kids, app.services.takeIf { s -> profiles.any { it.id == s } } ?: profiles.firstOrNull { it.servicesFrom == null }?.id)) }
    editing?.let { id -> profiles.find { it.id == id }?.let { p -> EditProfile(app, p, profiles, { editing = null }) { list ->
        val removed = list.none { it.id == app.profile.value?.id } && app.profile.value != null
        save(list).invokeOnCompletion { if (removed && error == null) scope.launch { list.firstOrNull { it.pin == null }?.let { open(it) } } }
    } } }
}

@Composable
private fun SmallButton(label: String, icon: String, key: String, onClick: () -> Unit) =
    Focusable(zoom = 1.04f, shape = RoundedCornerShape(8.dp), memoryKey = key, onClick = onClick) {
        Row(Modifier.border(1.dp, C.textMuted, RoundedCornerShape(8.dp)).padding(horizontal = 16.dp, vertical = 9.dp), Arrangement.spacedBy(7.dp), Alignment.CenterVertically) {
            Icon(icon, 16.dp, C.text)
            Text(label, color = C.text, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        }
    }

@Composable
private fun AddProfile(onDismiss: () -> Unit, onAdd: (String, String?) -> Unit) {
    var name by remember { mutableStateOf<String?>(null) }
    if (name == null) Prompt("Add profile", listOf(PromptField(placeholder = "Name")), "Next", onDismiss) { v -> if (v[0].isNotBlank()) name = v[0] }
    else Menu("Is $name for a child?", onDismiss) {
        MenuItem("No", "Everything your server can find") { onAdd(name!!, null) }
        KIDS_LEVELS.forEach { k -> MenuItem(k.label, k.detail) { onAdd(name!!, k.id) } }
    }
}

@Composable
private fun EditProfile(app: AppState, p: Profile, all: List<Profile>, onDismiss: () -> Unit, onSave: (List<Profile>) -> Unit) {
    var page by remember { mutableStateOf("menu") }
    fun put(n: Profile) = onSave(all.map { if (it.id == p.id) n else it })
    val back = { page = "menu" }
    // The kids settings have their own menu, once it is a kids profile.
    val toKids = { page = if (p.kids != null) "kidsmenu" else "menu" }
    var here by remember { mutableStateOf(app.player.hereFor(p.id)) }
    fun limit(l: HereLimits) { app.player.setHere(l, p.id); here = app.player.hereFor(p.id) }
    when (page) {
        "name" -> Prompt("Rename profile", listOf(PromptField(initial = p.name)), "Save", back) { v -> if (v[0].isNotBlank()) put(p.copy(name = v[0].trim().take(60))); back() }
        "order" -> Menu("Where should ${p.name} go?", { page = "look" }) {
            val at = all.indexOfFirst { it.id == p.id }
            // Closes, so the new order shows.
            val move = { to: Int -> if (to != at) onSave(moveProfile(all, p.id, to)); onDismiss() }
            MenuItem("First", selected = at == 0) { move(0) }
            all.filter { it.id != p.id }.forEachIndexed { i, o -> MenuItem("After ${o.name}", selected = at == i + 1) { move(i + 1) } }
        }
        "kids" -> Menu("Kids profile", toKids) {
            MenuItem("Not a kids profile", selected = p.kids == null) { put(p.copy(kids = null, listOnly = false, noSpin = false, noFranchises = false)); back() }
            KIDS_LEVELS.forEach { k -> MenuItem(k.label, k.detail, selected = p.kids == k.id) { put(p.copy(kids = k.id)); page = "kidsmenu" } }
        }
        "watch" -> Menu("What they can watch", toKids) {
            MenuItem("Anything for their age", "They can search and look around", selected = !p.listOnly) { put(p.copy(listOnly = false)); toKids() }
            MenuItem("Only what’s on their My List", "No search. You add titles for them.", selected = p.listOnly) { put(p.copy(listOnly = true)); toKids() }
        }
        "spin" -> Section("Spin", p, p.noSpin, toKids) { put(p.copy(noSpin = it)) }
        "franchises" -> Section("Franchises", p, p.noFranchises, toKids) { put(p.copy(noFranchises = it)) }
        "allow" -> AllowList(app, p, toKids)
        "hidden" -> HiddenFrom(app, p, toKids)
        "pin" -> PinPad("Choose a 4-digit PIN", null, back) { put(p.copy(pin = it)); back() }
        "services" -> Menu("Services", back) {
            MenuItem("Its own", "Set up under Settings > Services in this profile", selected = p.servicesFrom == null) { put(p.copy(servicesFrom = null)); back() }
            all.filter { it.id != p.id && it.servicesFrom == null }.forEach { o -> MenuItem("Same as ${o.name}", selected = p.servicesFrom == o.id) { put(p.copy(servicesFrom = o.id)); back() } }
        }
        "picture" -> PicturePicker(p, all.indexOf(p), back) { put(it) }
        "delete" -> Confirm("Delete ${p.name}?", "Its My List, watch history and any services set up under it are removed. This can’t be undone.", "Delete profile", back) {
            val rest = all.filter { it.id != p.id }
            // Profiles that used its services move to whoever still has some.
            val heir = rest.firstOrNull { it.servicesFrom == null }?.id ?: rest.first().id
            onSave(rest.map { if (it.servicesFrom == p.id) it.copy(servicesFrom = heir.takeIf { h -> h != it.id }) else it })
            onDismiss()
        }
        "look" -> Menu("Name & picture", back) {
            MenuItem("Change picture", icon = Ion.imageOutline) { page = "picture" }
            MenuItem("Rename", icon = Ion.pencil) { page = "name" }
            if (all.size > 1) MenuItem("Change order", icon = Ion.swapHorizontal) { page = "order" }
        }
        "kidsmenu" -> Menu("Kids settings for ${p.name}", back) {
            MenuItem("Age limit", KIDS_LEVELS.find { it.id == p.kids }?.label, icon = Ion.peopleOutline) { page = "kids" }
            MenuItem("What they can watch", if (p.listOnly) "Only what’s on their My List" else "Anything for their age", icon = Ion.albumsOutline) { page = "watch" }
            MenuItem("Allow everything on their list", "Even what’s rated above them", icon = Ion.checkmark) { page = "allow" }
            MenuItem("Hidden titles", "What you’ve hidden from them", icon = Ion.eyeOffOutline) { page = "hidden" }
            MenuItem("Spin", if (p.noSpin) "Removed" else "Shown", icon = Ion.shuffle) { page = "spin" }
            // Already gone when it's only their list.
            if (!p.listOnly) MenuItem("Franchises", if (p.noFranchises) "Removed" else "Shown", icon = Ion.map) { page = "franchises" }
        }
        "quality" -> Menu("${p.name} on this device", back) {
            MenuItem("Highest resolution", HEIGHTS.said(here?.maxHeight) ?: SAME, icon = Ion.tvOutline) { page = "height" }
            MenuItem("Bitrate limit", BITRATES.said(here?.maxMbps) ?: SAME, icon = Ion.speedometerOutline) { page = "rate" }
            if (!BuildConfig.TV) {
                MenuItem("Resolution on mobile data", forMobile(HEIGHTS).said(here?.cellHeight) ?: SAME, icon = Ion.phonePortraitOutline) { page = "cellHeight" }
                MenuItem("Bitrate on mobile data", forMobile(BITRATES).said(here?.cellMbps) ?: SAME, icon = Ion.phonePortraitOutline) { page = "cellRate" }
            }
        }
        "height" -> LimitHere("Highest resolution", HEIGHTS, here?.maxHeight, { page = "quality" }) { limit((here ?: HereLimits()).copy(maxHeight = it)) }
        "rate" -> LimitHere("Bitrate limit", BITRATES, here?.maxMbps, { page = "quality" }) { limit((here ?: HereLimits()).copy(maxMbps = it)) }
        "cellHeight" -> LimitHere("Resolution on mobile data", forMobile(HEIGHTS), here?.cellHeight, { page = "quality" }) { limit((here ?: HereLimits()).copy(cellHeight = it)) }
        "cellRate" -> LimitHere("Bitrate on mobile data", forMobile(BITRATES), here?.cellMbps, { page = "quality" }) { limit((here ?: HereLimits()).copy(cellMbps = it)) }
        "pinmenu" -> Menu("PIN", back) {
            MenuItem("Change PIN", icon = Ion.lockClosed) { page = "pin" }
            MenuItem("Remove PIN", icon = Ion.close) { put(p.copy(pin = null)); back() }
        }
        else -> Menu(p.name, onDismiss) {
            MenuItem("Name & picture", icon = Ion.imageOutline) { page = "look" }
            if (p.kids == null) MenuItem("Kids profile", "No", icon = Ion.peopleOutline) { page = "kids" }
            else MenuItem("Kids settings", listOfNotNull(KIDS_LEVELS.find { it.id == p.kids }?.label, if (p.listOnly) "only their My List" else null).joinToString(", "), icon = Ion.peopleOutline) { page = "kidsmenu" }
            MenuItem("Quality on this device", listOfNotNull(HEIGHTS.said(here?.maxHeight), BITRATES.said(here?.maxMbps), "own limits on mobile data".takeIf { (here?.cellHeight ?: here?.cellMbps) != null }).joinToString(", ").ifEmpty { SAME }, icon = if (LocalTv.current) Ion.tvOutline else Ion.phonePortraitOutline) { page = "quality" }
            MenuItem("PIN", if (p.pin == null) "Off" else "On", icon = Ion.lockClosed) { page = if (p.pin == null) "pin" else "pinmenu" }
            MenuItem("Services", p.servicesFrom?.let { s -> "Same as ${all.find { it.id == s }?.name ?: "another profile"}" } ?: "Its own", icon = Ion.serverOutline) { page = "services" }
            if (all.size > 1) MenuItem("Delete profile", icon = Ion.trashOutline, tint = C.danger, danger = true) { page = "delete" }
        }
    }
}

private const val SAME = "Same as their other devices"
private fun List<Pair<Int, String>>.said(v: Int?) = find { it.first == v }?.second?.substringBefore(" (")

/** One of a profile's quality limits, for this device only. */
@Composable
private fun LimitHere(title: String, options: List<Pair<Int, String>>, now: Int?, back: () -> Unit, set: (Int?) -> Unit) = Menu(title, back) {
    MenuItem(SAME, selected = now == null) { set(null); back() }
    options.forEach { (v, l) -> MenuItem(l, selected = v == now) { set(v); back() } }
}

/** Whether a kids profile has this section. */
@Composable
private fun Section(name: String, p: Profile, gone: Boolean, back: () -> Unit, onChange: (Boolean) -> Unit) = Menu("$name for ${p.name}", back) {
    MenuItem("Show it", selected = !gone) { onChange(false); back() }
    MenuItem("Remove it", "Gone from their menu", selected = gone) { onChange(true); back() }
}

@Composable
private fun PicturePicker(p: Profile, index: Int, onDismiss: () -> Unit, onChange: (Profile) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var error by remember { mutableStateOf<String?>(null) }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) scope.launch {
            val photo = withContext(Dispatchers.IO) { readPhoto(ctx, uri) }
            if (photo == null) error = "Couldn’t use that photo. Try another." else { error = null; onChange(p.copy(photo = photo, avatar = null)) }
        }
    }
    Menu(null, onDismiss, cancel = false) {
        Column(Modifier.fillMaxWidth().padding(12.dp), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) {
            Avatar(p, index, 96.dp, 16.dp)
            if (!LocalTv.current) ActionButton("Upload a photo", Ion.cameraOutline) { pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
            error?.let { Text(it, color = C.danger, fontSize = 13.sp) }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                fun chosen(on: Boolean) = if (on) C.brand.copy(alpha = 0.35f) else C.surfaceAlt
                Focusable(shape = RoundedCornerShape(10.dp), feel = Haptics::tap, onClick = { onChange(p.copy(photo = null, avatar = null)) }) {
                    Box(Modifier.size(48.dp).background(chosen(p.photo == null && p.avatar == null)), contentAlignment = Alignment.Center) { Text(p.name.take(1).uppercase(), color = C.text, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold) }
                }
                AVATARS.forEach { a -> Focusable(shape = RoundedCornerShape(10.dp), feel = Haptics::tap, onClick = { onChange(p.copy(photo = null, avatar = a)) }) { Box(Modifier.size(48.dp).background(chosen(p.photo == null && p.avatar == a)), contentAlignment = Alignment.Center) { Text(a, fontSize = 24.sp) } } }
            }
            if (p.photo == null) FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                PROFILE_COLORS.forEachIndexed { i, c ->
                    val on = Math.floorMod(p.color ?: index, PROFILE_COLORS.size) == i
                    Focusable(shape = CircleShape, feel = Haptics::tap, onClick = { onChange(p.copy(color = i)) }) { Box(Modifier.size(34.dp).clip(CircleShape).background(Color(c)), contentAlignment = Alignment.Center) { if (on) Icon(Ion.checkmark, 18.dp, Color.White) } }
                }
            }
            ActionButton("Done", primary = true, modifier = Modifier.fillMaxWidth(), onClick = onDismiss)
        }
    }
}

/** 4-digit PIN with an on-screen keypad (works with a remote, and with its number buttons or a keyboard's). `check` null: choosing a new one. */
@Composable
fun PinPad(title: String, check: String?, onDismiss: () -> Unit, onDone: (String) -> Unit) {
    var digits by remember { mutableStateOf("") }
    var wrong by remember { mutableStateOf(false) }
    fun press(k: Char) {
        if (k == '<') digits = digits.dropLast(1)
        else if (digits.length < 4) {
            digits += k
            wrong = false
            if (digits.length == 4) { if (check == null || digits == check) onDone(digits) else { wrong = true; digits = "" } }
        }
    }
    val typed = Modifier.onPreviewKeyEvent { e ->
        val k = when (val c = e.nativeKeyEvent.keyCode) {
            in android.view.KeyEvent.KEYCODE_0..android.view.KeyEvent.KEYCODE_9 -> '0' + (c - android.view.KeyEvent.KEYCODE_0)
            in android.view.KeyEvent.KEYCODE_NUMPAD_0..android.view.KeyEvent.KEYCODE_NUMPAD_9 -> '0' + (c - android.view.KeyEvent.KEYCODE_NUMPAD_0)
            android.view.KeyEvent.KEYCODE_DEL -> '<'
            else -> return@onPreviewKeyEvent false
        }
        if (e.type == KeyEventType.KeyDown && e.nativeKeyEvent.repeatCount == 0) press(k)
        true
    }
    Menu(null, onDismiss) {
        Column(typed.fillMaxWidth().padding(vertical = 14.dp), Arrangement.spacedBy(10.dp), Alignment.CenterHorizontally) {
            Text(title, color = C.text, fontSize = 18.sp, fontWeight = FontWeight.ExtraBold)
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) { repeat(4) { i -> Box(Modifier.size(14.dp).clip(CircleShape).background(if (i < digits.length) C.brand else if (wrong) C.danger else C.surfaceAlt)) } }
            Text(if (wrong) "Wrong PIN, try again" else " ", color = C.danger, fontSize = 13.sp)
            listOf("123", "456", "789", " 0<").forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    row.forEach { k ->
                        if (k == ' ') Spacer(Modifier.size(76.dp, 56.dp))
                        else Focusable(zoom = 1.05f, feel = Haptics::tap, onClick = { press(k) }) {
                            Box(Modifier.size(76.dp, 56.dp).background(C.surfaceAlt), contentAlignment = Alignment.Center) { if (k == '<') Icon(Ion.backspaceOutline, 22.dp, C.text, label = "Delete") else Text("$k", color = C.text, fontSize = 22.sp, fontWeight = FontWeight.Bold) }
                        }
                    }
                }
            }
        }
    }
}
