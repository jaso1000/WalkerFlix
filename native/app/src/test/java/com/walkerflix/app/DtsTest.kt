package com.walkerflix.app

import android.content.Context
import android.net.Uri
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.test.core.app.ApplicationProvider
import com.walkerflix.app.ui.NoDtsSink
import com.walkerflix.app.ui.StreamWatch
import com.walkerflix.app.ui.renderers
import com.walkerflix.app.ui.passthrough
import com.walkerflix.app.ui.soundOut
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File
import java.lang.reflect.Proxy
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class DtsTest {
    /** A TV that says it takes everything: with Avoid DTS on, only DTS is kept from it. */
    @Test fun onlyDtsIsKeptBack() {
        val tv = Proxy.newProxyInstance(javaClass.classLoader, arrayOf(AudioSink::class.java)) { _, m, _ ->
            when (m.name) { "supportsFormat" -> true; "getFormatSupport" -> AudioSink.SINK_FORMAT_SUPPORTED_DIRECTLY; else -> null }
        } as AudioSink
        val sink = NoDtsSink(tv)
        fun takes(mime: String) = Format.Builder().setSampleMimeType(mime).build().let { f -> sink.supportsFormat(f).also { check(it == (sink.getFormatSupport(f) != AudioSink.SINK_FORMAT_UNSUPPORTED)) } }
        for (m in listOf(MimeTypes.AUDIO_DTS, MimeTypes.AUDIO_DTS_HD, MimeTypes.AUDIO_DTS_EXPRESS, MimeTypes.AUDIO_DTS_X)) check(!takes(m)) { m }
        for (m in listOf(MimeTypes.AUDIO_E_AC3, MimeTypes.AUDIO_E_AC3_JOC, MimeTypes.AUDIO_AC3, MimeTypes.AUDIO_TRUEHD, MimeTypes.AUDIO_RAW)) check(takes(m)) { m }
    }

    /** What stats for nerds says about the sound. */
    @Test fun soundLine() {
        fun line(mime: String, ch: Int, encoding: Int?, out: Int = ch) = soundOut(Format.Builder().setSampleMimeType(mime).setChannelCount(ch).build(), encoding, out)
        assertEquals("DTS 5.1, converted on this device", line(MimeTypes.AUDIO_DTS, 6, C.ENCODING_PCM_16BIT))
        assertEquals("DTS-HD 7.1, converted on this device to Stereo", line(MimeTypes.AUDIO_DTS_HD, 8, C.ENCODING_PCM_FLOAT, 2))
        assertEquals("DTS 5.1, sent straight to your TV or soundbar", line(MimeTypes.AUDIO_DTS, 6, C.ENCODING_DTS))
        assertEquals("DTS-HD 7.1, sent straight to your TV or soundbar", line(MimeTypes.AUDIO_DTS_HD, 8, C.ENCODING_DTS_HD))
        assertEquals("DTS-HD 7.1, sent to your TV or soundbar as plain DTS", line(MimeTypes.AUDIO_DTS_HD, 8, C.ENCODING_DTS, 6))
        assertEquals("Dolby Digital+ 5.1, sent straight to your TV or soundbar", line(MimeTypes.AUDIO_E_AC3, 6, C.ENCODING_E_AC3))
        assertEquals("AAC Stereo, converted on this device", line(MimeTypes.AUDIO_AAC, 2, C.ENCODING_PCM_16BIT))
        assertNull("not started", line(MimeTypes.AUDIO_DTS, 6, null))
        assertNull("no sound", soundOut(null, C.ENCODING_PCM_16BIT, 2))
        fun through(mime: String, encoding: Int?) = passthrough(Format.Builder().setSampleMimeType(mime).build(), encoding)
        assertEquals("Yes, Dolby Digital+", through(MimeTypes.AUDIO_E_AC3, C.ENCODING_E_AC3))
        assertEquals("Yes, as plain DTS", through(MimeTypes.AUDIO_DTS_HD, C.ENCODING_DTS))
        assertEquals("No, this device decodes the sound", through(MimeTypes.AUDIO_E_AC3, C.ENCODING_PCM_16BIT))
        assertNull("not started", through(MimeTypes.AUDIO_E_AC3, null))
    }

    /** It comes from the audio output the player opened: plays two seconds of a made-up WAV file. */
    @Test fun saysWhatThePlayerDid() {
        val ctx: Context = ApplicationProvider.getApplicationContext()
        val n = 48000 * 2 * 2 * 2
        val wav = File(ctx.cacheDir, "t.wav").apply {
            writeBytes(ByteBuffer.allocate(44 + n).order(ByteOrder.LITTLE_ENDIAN).put("RIFF".toByteArray()).putInt(36 + n).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(2).putInt(48000).putInt(192000).putShort(4).putShort(16).put("data".toByteArray()).putInt(n).array())
        }
        val watch = StreamWatch()
        val player = ExoPlayer.Builder(ctx, renderers(ctx, true)).build()
        player.addAnalyticsListener(watch)
        assertNull(watch.sound(player.audioFormat))
        player.setMediaItem(MediaItem.fromUri(Uri.fromFile(wav))); player.prepare(); player.play()
        val end = System.currentTimeMillis() + 10_000
        while (watch.sound(player.audioFormat) == null && player.playerError == null && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10)); Thread.sleep(2) }
        val said = watch.sound(player.audioFormat)
        player.release()
        assertNull(player.playerError)
        assertEquals("PCM Stereo, played as it is", said)
    }
}
