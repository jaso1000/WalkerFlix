package com.walkerflix.app

import android.content.Context
import android.graphics.SurfaceTexture
import android.hardware.display.DisplayManager
import android.media.MediaCodecInfo.CodecCapabilities
import android.media.MediaCodecInfo.CodecProfileLevel
import android.media.MediaFormat
import android.net.Uri
import android.os.Looper
import android.view.Display
import android.view.Surface
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.test.core.app.ApplicationProvider
import com.walkerflix.app.ui.DolbyVision
import com.walkerflix.app.ui.Recovery
import com.walkerflix.app.ui.renderers
import com.walkerflix.app.ui.sources
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.MediaCodecInfoBuilder
import org.robolectric.shadows.ShadowMediaCodec
import org.robolectric.shadows.ShadowMediaCodecList
import java.io.File
import java.nio.ByteBuffer
import java.time.Duration

/** Disc Dolby Vision (profile 7) to 8.1, against what dovi_tool 2.3.5 makes of the same frames. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class DolbyVisionTest {
    private fun units(a: ByteArray): List<ByteArray> {
        val at = (0..a.size - 4).filter { a[it].toInt() == 0 && a[it + 1].toInt() == 0 && a[it + 2].toInt() == 0 && a[it + 3].toInt() == 1 }
        return at.mapIndexed { i, s -> a.copyOfRange(s + 4, at.getOrElse(i + 1) { a.size }) }
    }
    private fun file(n: String) = DolbyVisionTest::class.java.getResource("/$n")!!.readBytes()
    private fun hex(a: ByteArray) = a.joinToString("") { "%02x".format(it) }
    private fun nal(a: ByteArray) = if (a[0].toInt() == 0x7c) a else byteArrayOf(0x7c, 1) + a

    /** dv7.bin and dv81.bin: colour instructions from five films, with an empty extra layer and with a full one. */
    @Test fun sameAsDoviTool() {
        val from = units(file("dv7.bin")).map(::nal); val to = units(file("dv81.bin")).map(::nal)
        assertEquals(from.size, to.size); assertTrue("${from.size}", from.size >= 10)
        for ((i, f) in from.withIndex()) {
            val made = DolbyVision.to81(f, 0, f.size)
            assertEquals("frame $i", hex(to[i]), hex(made))
        }
    }

    private fun direct(vararg parts: ByteArray, room: Int = 0): ByteBuffer { val all = parts.fold(ByteArray(0)) { a, b -> a + b }; return ByteBuffer.allocateDirect(all.size + room).apply { put(all); flip() } }
    private fun left(b: ByteBuffer) = ByteArray(b.remaining()).also { b.duplicate().get(it) }
    private val long = byteArrayOf(0, 0, 0, 1); private val short = byteArrayOf(0, 0, 1)
    private val picture = byteArrayOf(0x26, 1) + ByteArray(400) { (it * 7 + 5).toByte() }
    private val extra = byteArrayOf(0x7e, 1, 0x26, 1, 9, 9, 9)

    @Test fun onlyTheExtraLayerGoes() {
        val f = nal(units(file("dv7.bin"))[0]); val t = nal(units(file("dv81.bin"))[0])
        val b = direct(long, picture, short, extra, short, extra, short, picture, long, extra, short, f)
        assertTrue(DolbyVision.convert(b)); assertEquals(hex(long + picture + short + picture + short + t), hex(left(b)))
        // In the middle, and nothing of the kind.
        val c = direct(long, f, short, picture); assertTrue(DolbyVision.convert(c)); assertEquals(hex(long + t + short + picture), hex(left(c)))
        val d = direct(long, picture, short, picture); assertTrue(DolbyVision.convert(d)); assertEquals(hex(long + picture + short + picture), hex(left(d)))
    }

    @Test fun whatCantBeReadIsLeftOut() {
        val f = nal(units(file("dv7.bin"))[0]).also { it[20] = (it[20] + 1).toByte() }
        val b = direct(long, picture, short, extra, short, f)
        assertFalse(DolbyVision.convert(b)); assertEquals(hex(long + picture), hex(left(b)))
        for (n in 0..12) { val e = direct(ByteArray(n)); assertTrue(DolbyVision.convert(e)); assertEquals(n, e.remaining()) }
        for (n in 0 until f.size) assertFalse(DolbyVision.convert(direct(short, f.copyOf(n.coerceAtLeast(2)))))
    }

    /** With films to hand (never kept here): DV=<folder> holding name.hevc and dovi_tool's name.p81.hevc. */
    @Test fun wholeFilms() {
        val dir = System.getenv("DV")?.let(::File) ?: return
        for (f in dir.listFiles()!!.filter { it.name.endsWith(".hevc") && !it.name.endsWith(".p81.hevc") }) {
            val b = f.readBytes().let { a -> ByteBuffer.allocateDirect(a.size).apply { put(a); flip() } }
            val started = System.nanoTime(); assertTrue(f.name, DolbyVision.convert(b)); val ms = (System.nanoTime() - started) / 1_000_000
            // dovi_tool writes every start code with four bytes, so compare the units.
            val mine = nals(left(b)); val theirs = nals(File(dir, f.name.replace(".hevc", ".p81.hevc")).readBytes())
            assertEquals(f.name, theirs.size, mine.size)
            for (i in mine.indices) assertArrayEquals("${f.name} unit $i", theirs[i], mine[i])
            println("DV ${f.name}: ${mine.size} units the same, $ms ms")
        }
    }

    /** The kinds of unit each decoder was given, playing [f] on a device with the projector's decoders. */
    private fun played(f: File, dolby: DolbyVision.Use): Map<String, Set<Int>> {
        val ctx: Context = ApplicationProvider.getApplicationContext()
        val got = java.util.concurrent.ConcurrentHashMap<String, MutableSet<Int>>()
        ShadowMediaCodecList.reset(); ShadowMediaCodec.clearCodecs()
        shadowOf(ctx.getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)).setDisplayHdrCapabilities(Display.DEFAULT_DISPLAY, 1000f, 500f, 0f, Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION, Display.HdrCapabilities.HDR_TYPE_HDR10)
        for ((name, mime, p) in listOf(Triple("dvav.se", "video/dolby-vision", CodecProfileLevel.DolbyVisionProfileDvavSe), Triple("dvhe.st", "video/dolby-vision", CodecProfileLevel.DolbyVisionProfileDvheSt), Triple("hevc", "video/hevc", CodecProfileLevel.HEVCProfileMain10))) {
            val format = MediaFormat().apply { setString(MediaFormat.KEY_MIME, mime) }
            val level = CodecProfileLevel().apply { profile = p; level = 1 shl 25 }
            ShadowMediaCodecList.addCodec(MediaCodecInfoBuilder.newBuilder().setName(name).setCapabilities(MediaCodecInfoBuilder.CodecCapabilitiesBuilder.newBuilder().setMediaFormat(format).setProfileLevels(arrayOf(level)).setColorFormats(intArrayOf(CodecCapabilities.COLOR_FormatYUV420Flexible)).build()).build())
            ShadowMediaCodec.addDecoder(name, ShadowMediaCodec.CodecConfig(8_000_000, 64) { i, _ ->
                val b = ByteArray(i.remaining()).also { i.get(it) }
                nals(b).forEach { u -> if (u.isNotEmpty()) got.getOrPut(name) { java.util.concurrent.ConcurrentHashMap.newKeySet() } += (u[0].toInt() shr 1 and 0x3f).let { t -> if (t != 62) t else if (runCatching { DolbyVision.to81(u, 0, u.size) }.getOrNull()?.contentEquals(u) == true) CONVERTED else AS_IT_WAS } }
            })
        }
        val player = ExoPlayer.Builder(ctx, renderers(ctx, false, dolby)).setMediaSourceFactory(sources(DefaultDataSource.Factory(ctx))).build()
        var failed: Exception? = null
        player.addListener(Recovery(player, {}, {}, dolby) { failed = it })
        player.setVideoSurface(Surface(SurfaceTexture(0)))
        player.setMediaItem(MediaItem.fromUri(Uri.fromFile(f))); player.prepare(); player.play()
        val end = System.currentTimeMillis() + 15_000
        while (failed == null && player.currentPosition < 1_500 && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10)); Thread.sleep(2) }
        println("DV ${f.name} played: $got state=${player.playbackState} on=${dolby.on} off=${dolby.off} ${failed?.cause}")
        said = dolby.line(player.videoFormat)
        player.release(); ShadowMediaCodecList.reset(); ShadowMediaCodec.clearCodecs()
        assertNull(failed)
        return got
    }
    private var said: String? = null
    private val CONVERTED = 8100
    private val AS_IT_WAS = 700

    /** With clips of discs to hand (never kept here): DV_CLIPS=<folder of .mkv>. */
    @Test fun throughThePlayer() {
        val dir = System.getenv("DV_CLIPS")?.let(::File) ?: return
        for (f in dir.listFiles()!!.filter { it.extension == "mkv" }) {
            val made = played(f, DolbyVision.Use())
            assertEquals("the streaming kind's decoder, and only that one", setOf("dvhe.st"), made.keys)
            assertEquals("Converting from disc format (profile 7 to 8)", said)
            assertTrue("$made", made["dvhe.st"]!!.let { 63 !in it && AS_IT_WAS !in it && CONVERTED in it })
            assertEquals("told to use HDR10", setOf("hevc"), played(f, DolbyVision.Use().apply { off = true }).keys)
            // One that can't be read, from the first frame on: HDR10 by itself.
            val bad = File.createTempFile("bad", ".mkv").apply { deleteOnExit(); writeBytes(f.readBytes().also { a -> for (i in 0 until a.size - 40) if (a[i].toInt() == 0x7c && a[i + 1].toInt() == 1 && a[i + 2].toInt() == 25 && a[i + 3].toInt() == 8 && a[i + 4].toInt() == 9) a[i + 25] = (a[i + 25] + 1).toByte() }) }
            val use = DolbyVision.Use(); assertTrue("hevc" in played(bad, use).keys); assertTrue(use.off)
            assertEquals("Converting didn’t work here, playing as HDR10", said)
        }
    }

    private fun nals(a: ByteArray): List<ByteArray> {
        val at = ArrayList<Int>(); var i = 0
        while (i < a.size - 3) { if (a[i].toInt() == 0 && a[i + 1].toInt() == 0 && a[i + 2].toInt() == 1) { at += i; i += 3 } else i++ }
        return at.mapIndexed { k, s -> var e = at.getOrElse(k + 1) { a.size }; while (e > s + 3 && a[e - 1].toInt() == 0) e--; a.copyOfRange(s + 3, e) }
    }
}
