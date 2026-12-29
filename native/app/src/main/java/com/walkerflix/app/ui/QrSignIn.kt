package com.walkerflix.app.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.common.BitMatrix
import com.google.zxing.qrcode.QRCodeWriter
import com.walkerflix.app.data.ApiError
import com.walkerflix.app.data.AppState
import com.walkerflix.app.data.LinkStart
import kotlinx.coroutines.delay

fun qrOf(text: String): BitMatrix = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, mapOf(EncodeHintType.MARGIN to 0))

/**
 * Sign in with your phone: a QR code for the server's own page, where you sign in (if you need to) and
 * approve this TV. Follows [server] as it's typed, and swaps a code that has run out for a new one.
 */
@Composable
fun QrSignIn(app: AppState, server: String, done: () -> Unit) {
    var link by remember { mutableStateOf<LinkStart?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(server) {
        link = null
        problem = null
        if (server.isBlank()) return@LaunchedEffect
        delay(900) // still typing
        while (true) {
            try {
                val l = app.startLink(server)
                link = l
                problem = null
                val until = System.currentTimeMillis() + (l.expiresIn - 15) * 1000L
                while (System.currentTimeMillis() < until) {
                    delay(2000)
                    val r = try { app.collectLink(server, l.secret) } catch (e: ApiError) { if (e.status == 410) break else false } catch (e: java.io.IOException) { false }
                    if (r) { done(); return@LaunchedEffect }
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                link = null
                problem = if ((e as? ApiError)?.status == 404) "Update your WalkerFlix server to sign in with your phone." else "Can’t reach a WalkerFlix server at that address yet."
                delay(6000)
            }
        }
    }
    Column(Modifier.width(300.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
        Text("Sign in with your phone", color = C.text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Box(Modifier.size(210.dp).clip(RoundedCornerShape(14.dp)).background(if (link != null) Color.White else C.surface), contentAlignment = Alignment.Center) {
            val l = link
            when {
                l != null -> {
                    val m = remember(l) { qrOf(l.page) }
                    Canvas(Modifier.size(178.dp).semantics { contentDescription = "QR code" }) {
                        val s = size.width / m.width
                        for (y in 0 until m.height) for (x in 0 until m.width) if (m[x, y]) drawRect(Color.Black, Offset(x * s, y * s), Size(s + 0.5f, s + 0.5f))
                    }
                }
                server.isBlank() || problem != null -> Text(problem ?: "Enter your server’s address to get a code.", color = C.textSecondary, fontSize = 14.sp, lineHeight = 20.sp, textAlign = TextAlign.Center, modifier = Modifier.padding(18.dp))
                else -> CircularProgressIndicator(color = C.brand)
            }
        }
        link?.let {
            Text(it.code, color = C.text, fontSize = 24.sp, fontWeight = FontWeight.Bold, letterSpacing = 3.sp)
            Text("Scan this with your phone’s camera, sign in there and tap Sign in TV.", color = C.textSecondary, fontSize = 14.sp, lineHeight = 20.sp, textAlign = TextAlign.Center)
        }
    }
}
