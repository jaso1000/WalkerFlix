package com.walkerflix.app.ui

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat

private fun request() = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)

/**
 * Listens without leaving the app. Google's own voice page on a TV can stay open after hearing something,
 * and only hands the words over once Back is pressed.
 */
private class Listener(private val ctx: Context, private val onWords: (String) -> Unit, private val onEnd: (error: Int?) -> Unit) : RecognitionListener {
    private var ear: SpeechRecognizer? = null

    fun start() {
        stop()
        ear = SpeechRecognizer.createSpeechRecognizer(ctx).also {
            it.setRecognitionListener(this)
            it.startListening(request().putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true))
        }
    }
    fun stop() { ear?.run { cancel(); destroy() }; ear = null }

    private fun words(b: Bundle?) = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()?.ifEmpty { null }
    private fun end(error: Int?) { if (ear != null) { stop(); onEnd(error) } }
    override fun onPartialResults(b: Bundle?) { if (ear != null) words(b)?.let(onWords) }
    override fun onResults(b: Bundle?) { if (ear != null) { val w = words(b); w?.let(onWords); end(if (w == null) SpeechRecognizer.ERROR_NO_MATCH else null) } }
    override fun onError(error: Int) = end(error)
    override fun onReadyForSpeech(b: Bundle?) = Unit
    override fun onBeginningOfSpeech() = Unit
    override fun onRmsChanged(db: Float) = Unit
    override fun onBufferReceived(b: ByteArray?) = Unit
    override fun onEndOfSpeech() = Unit
    override fun onEvent(type: Int, b: Bundle?) = Unit
}

/** A microphone button using the device's own speech recognition: heard here on a TV, on Google's page on a phone. */
@Composable
fun VoiceButton(auto: Boolean = false, onText: (String) -> Unit) {
    val ctx = LocalContext.current
    val tv = LocalTv.current
    val say by rememberUpdatedState(onText)
    val tell = { t: String -> Toast.makeText(ctx, t, Toast.LENGTH_SHORT).show() }
    val page = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == Activity.RESULT_OK) r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let { say(it) }
    }
    val openPage = {
        SteppedOut.open { page.launch(request().putExtra(RecognizerIntent.EXTRA_PROMPT, "Search WalkerFlix")) }.onFailure { tell("Voice search isn’t available on this device") }
        Unit
    }
    var listening by remember { mutableStateOf(false) }
    val listener = remember {
        Listener(ctx, { say(it) }) { error ->
            listening = false
            when (error) {
                null -> Unit
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> tell("Didn’t catch that. Try again.")
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> tell("Voice search needs the internet")
                else -> openPage() // can't be used from here on this device
            }
        }
    }
    DisposableEffect(Unit) { onDispose { listener.stop() } }
    val hear = { listening = true; runCatching { listener.start() }.onFailure { listening = false; listener.stop(); openPage() }; Unit }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { if (it) hear() else openPage() }
    val listen = {
        when {
            listening -> { listening = false; listener.stop() }
            !tv || !SpeechRecognizer.isRecognitionAvailable(ctx) -> openPage()
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED -> hear()
            else -> { SteppedOut.open { ask.launch(Manifest.permission.RECORD_AUDIO) }.onFailure { openPage() }; Unit }
        }
    }
    var asked by rememberSaveable { mutableStateOf(false) }
    if (auto) LaunchedEffect(Unit) { if (!asked) { asked = true; listen() } }
    Focusable(shape = RoundedCornerShape(10.dp), memoryKey = "mic", initial = auto, onClick = listen) {
        Row(Modifier.height(46.dp).widthIn(min = 46.dp).background(if (listening) C.brand else C.surfaceAlt).padding(horizontal = 13.dp), Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) {
            Icon(Ion.mic, 20.dp, C.text, label = "Voice search")
            if (listening) Text("Listening…", color = C.text, fontSize = 14.sp)
        }
    }
}
