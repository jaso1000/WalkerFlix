package com.walkerflix.app.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.walkerflix.app.R
import com.walkerflix.app.data.AppState
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(app: AppState, done: () -> Unit) {
    var server by remember { mutableStateOf(app.session.server) }
    var user by remember { mutableStateOf(app.session.username ?: "") }
    var pass by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val submit = {
        if (!busy) {
            busy = true
            error = null
            scope.launch {
                try { app.login(server, user, pass); done() } catch (e: Exception) { error = e.message ?: "Couldn’t sign in" }
                busy = false
            }
        }
    }
    val head: @Composable () -> Unit = {
        Image(painterResource(R.drawable.walkerflix_icon), null, Modifier.size(72.dp).clip(RoundedCornerShape(16.dp)))
        Text(buildAnnotatedString { append("Walker"); withStyle(SpanStyle(color = C.brand)) { append("Flix") } }, color = C.text, fontSize = 30.sp, fontWeight = FontWeight.ExtraBold)
        Text("Sign in to your WalkerFlix server", color = C.textSecondary, fontSize = 14.sp)
    }
    val form: @Composable () -> Unit = {
        val w = Modifier.widthIn(max = 420.dp).fillMaxWidth()
        Field(server, { server = it }, w, "http://192.168.1.10:3000", label = "Server address", keyboard = KeyboardType.Uri, imeAction = ImeAction.Next)
        Field(user, { user = it }, w, label = "Username", imeAction = ImeAction.Next)
        Field(pass, { pass = it }, w, label = "Password", secret = true, imeAction = ImeAction.Go, onSubmit = submit)
        error?.let { Text(it, color = C.danger, fontSize = 14.sp, textAlign = TextAlign.Center) }
        ActionButton("Sign in", primary = true, modifier = w, busy = busy, enabled = server.isNotBlank() && user.isNotBlank(), onClick = submit)
    }
    val page = Modifier.fillMaxSize().background(C.background).systemBarsPadding().imePadding()
    if (LocalTv.current) Row(page.padding(horizontal = 48.dp), Arrangement.spacedBy(56.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) {
        QrSignIn(app, server.trim(), done)
        Column(Modifier.width(400.dp).fillMaxHeight().verticalScroll(rememberScrollState()).padding(vertical = 24.dp), Arrangement.spacedBy(12.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { head(); form() }
    }
    else Column(page.verticalScroll(rememberScrollState()).padding(24.dp), Arrangement.spacedBy(14.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) { head(); form() }
}
