package com.walkerflix.app.ui

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer

/**
 * Turns Dolby Vision from a disc (profile 7) into the kind streaming services use (profile 8.1), a frame at a
 * time. The picture is left alone: it's HDR10 either way. The extra layer goes, and the colour instructions
 * (the "RPU") are rewritten to stand without it: for a full extra layer (FEL) their curves only make sense
 * together with it, so those go too. The same as `dovi_tool -m 2 convert --discard`; DolbyVisionTest compares.
 *
 * After libdovi (github.com/quietvoid/dovi_tool), Copyright (c) 2026 quietvoid, MIT licence: native/THIRD_PARTY.md.
 */
@OptIn(UnstableApi::class)
object DolbyVision {
    /** How one player is getting on with it. `off`: these play in HDR10 instead, because it didn't work out. */
    class Use {
        @Volatile var on = false
        @Volatile var off = false
        /** The kind of video its decoder takes, once there is one. */
        @Volatile var decoder: String? = null

        /** For stats for nerds: what's happening to a Dolby Vision file. Null for any other, or before it starts. */
        fun line(file: Format?): String? {
            if (file?.sampleMimeType != MimeTypes.VIDEO_DOLBY_VISION) return null
            val instead = if (file.colorInfo?.colorTransfer == C.COLOR_TRANSFER_HLG) "HLG" else "HDR10"
            return when {
                decoder == null -> null
                on -> "Converting from disc format (profile 7 to 8)"
                decoder == MimeTypes.VIDEO_DOLBY_VISION -> "Playing as it is" + (file.codecs?.split('.')?.getOrNull(1)?.toIntOrNull()?.let { " (profile $it)" } ?: "")
                off -> "Converting didn’t work here, playing as $instead"
                else -> "Not supported here, playing as $instead"
            }
        }
    }

    class Unreadable(why: String) : Exception(why)

    private const val RPU = 62
    private const val EXTRA_LAYER = 63

    /** Rewrites one frame (with start codes) in place. False when an RPU couldn't be read: it's left out then. */
    fun convert(frame: ByteBuffer, scratch: Scratch = Scratch()): Boolean {
        val from = frame.position()
        val n = frame.remaining()
        val a = scratch.of(n)
        frame.duplicate().get(a, 0, n)
        var ok = true
        var out = from // where the next unit goes; it only ever moves back
        fun put(b: ByteArray, start: Int, end: Int) {
            val d = frame.duplicate()
            d.position(out)
            d.put(b, start, end - start)
            out += end - start
        }
        var code = startCode(a, 0, n)
        if (code < 0) return true
        var unit = if (code > 0 && a[code - 1] == ZERO) code - 1 else code // start of its start code
        var kept = 0 // nothing is copied until something has to move
        var dirty = false
        while (code < n) {
            val body = code + 3
            val next = startCode(a, body, n).let { if (it < 0) n else it }
            val end = if (next < n && a[next - 1] == ZERO) next - 1 else next
            val type = if (body < n) a[body].toInt() shr 1 and 0x3f else -1
            if (type == RPU || type == EXTRA_LAYER) {
                if (dirty) put(a, kept, unit) else { dirty = true; out = from + unit }
                if (type == RPU) try {
                    val rpu = to81(a, body, end)
                    if (out + (body - unit) + rpu.size > from + end) throw Unreadable("grew") // never: it only loses parts
                    put(a, unit, body)
                    put(rpu, 0, rpu.size)
                } catch (e: Unreadable) { ok = false }
                kept = end
            }
            unit = end
            code = next
        }
        if (dirty) { put(a, kept, n); frame.limit(out) }
        return ok
    }

    /** Kept between frames: they're up to a few MB each. */
    class Scratch { private var a = ByteArray(0); fun of(n: Int): ByteArray { if (a.size < n) a = ByteArray(n + n / 2); return a } }

    private const val ZERO: Byte = 0

    /** Where the next 00 00 01 is, or -1. */
    private fun startCode(a: ByteArray, from: Int, n: Int): Int {
        var i = from + 2
        while (i < n) {
            val b = a[i].toInt()
            if (b and 0xfe != 0) i += 3
            else if (b == 1 && a[i - 1] == ZERO && a[i - 2] == ZERO) return i - 2
            else i++
        }
        return -1
    }

    /** One RPU unit, without its start code, as profile 8.1. One that already is comes back the same. */
    fun to81(a: ByteArray, start: Int, end: Int): ByteArray {
        // The unit's bytes without the ones put in to keep start codes from appearing in it.
        val raw = ByteArray(end - start - 2)
        var size = 0
        var zeros = 0
        for (i in start + 2 until end) {
            val b = a[i]
            if (zeros >= 2 && b.toInt() == 3) { zeros = 0; continue }
            zeros = if (b == ZERO) zeros + 1 else 0
            raw[size++] = b
        }
        while (size > 0 && raw[size - 1] == ZERO) size--
        need(size >= 7 && raw[0].toInt() == 25 && raw[size - 1] == 0x80.toByte(), "not an RPU")
        val crcAt = size - 5
        need(crc(raw, 1, crcAt) == ByteBuffer.wrap(raw, crcAt, 4).int, "checksum")

        val r = Bits(raw, crcAt * 8)
        val w = Out(size + 16)
        rewrite(r, w)
        w.align()
        val body = w.size
        w.put(crc(w.a, 1, body).toLong() and 0xffffffffL, 32)
        w.put(0x80, 8)

        val o = Out(w.size + w.size / 2 + 2)
        o.byte(a[start]); o.byte(a[start + 1])
        zeros = 0
        for (i in 0 until w.size) {
            val b = w.a[i]
            if (zeros >= 2 && b.toInt() and 0xfc == 0) { o.byte(3); zeros = 0 }
            zeros = if (b == ZERO) zeros + 1 else 0
            o.byte(b)
        }
        return o.a.copyOf(o.size)
    }

    private fun rewrite(r: Bits, w: Out) {
        // ---- header
        w.put(r.get(8), 8)
        need(r.get(6) == 2L, "type"); w.put(2, 6)
        val format = r.get(11); w.put(format, 11)
        need(r.get(4) == 1L, "profile"); w.put(1, 4)
        w.put(r.get(4), 4)
        need(r.flag(), "no sequence info"); w.put(1, 1)
        w.put(r.get(1), 1)
        val kind = r.get(2).toInt(); need(kind <= 1, "coefficients"); w.put(kind.toLong(), 2)
        val whole = kind == 0 // coefficients have a whole part too
        val frac = if (whole) r.ue().also { need(it <= 23, "coefficients"); w.ue(it) }.toInt() else 32
        w.put(r.get(3), 3)
        need(format and 0x700 == 0L, "format")
        val bl = r.ue(); w.ue(bl); need(bl == 2L, "depth")
        val el = r.ue(); w.ue(el); need(el and 0xff == 2L, "depth")
        w.ue(r.ue())
        w.put(r.get(1), 1)
        val reserved = r.get(3); w.put(reserved, 3)
        r.get(1); w.put(0, 1) // the extra layer's size
        val layered = !r.flag(); w.put(1, 1) // no extra layer now
        val dm = r.flag(); w.put(if (dm) 1 else 0, 1)
        val again = r.flag(); w.put(if (again) 1 else 0, 1)
        if (again) w.ue(r.ue()) else {
            // ---- curves
            repeat(3) { w.ue(r.ue()) }
            val curves = r.pos
            val pieces = IntArray(3)
            for (c in 0..2) { val p = r.ue(); need(p < 8, "pivots"); pieces[c] = p.toInt() + 1; r.skip((p.toInt() + 2) * 10) }
            val curvesEnd = r.pos
            if (layered) { need(r.get(3) == 0L, "method"); r.skip(20) }
            r.ue(); r.ue()
            val params = r.pos
            for (c in 0..2) repeat(pieces[c]) {
                fun signed() { if (whole) r.ue(); r.skip(frac) } // only passed over, and as long as an unsigned one
                when (r.ue()) {
                    0L -> {
                        val order = r.ue(); need(order <= 1, "order")
                        need(order != 0L || !r.flag(), "interpolation")
                        repeat(order.toInt() + 2) { signed() }
                    }
                    1L -> { val order = r.get(2).toInt(); need(order <= 2, "order"); repeat(1 + 7 * (order + 1)) { signed() } }
                    else -> throw Unreadable("curve")
                }
            }
            val paramsEnd = r.pos
            var full = false // the extra layer holds picture detail (FEL), not nothing (MEL)
            if (layered) repeat(3) {
                if (r.get(10) != 0L) full = true
                if (whole && r.ue() != 1L) full = true
                if (r.get(frac) != 0L) full = true
                repeat(2) { if (whole && r.ue() != 0L) full = true; if (r.get(frac) != 0L) full = true }
            }
            if (full) {
                repeat(3) { w.ue(0); w.put(0, 10); w.put(1023, 10) }
                w.ue(0); w.ue(0)
                repeat(3) { w.ue(0); w.ue(0); w.put(0, 1); if (whole) w.ue(0); w.put(0, frac); if (whole) w.ue(1); /* a signed 1 */ w.put(0, frac) }
            } else {
                w.copy(r, curves, curvesEnd)
                w.ue(0); w.ue(0)
                w.copy(r, params, paramsEnd)
            }
        }
        if (dm) {
            // ---- colour: how HDR10's picture becomes what Dolby Vision works in
            repeat(3) { w.ue(r.ue()) }
            if (reserved != 1L) {
                r.skip(9 * 16 + 3 * 32 + 9 * 16)
                for (v in intArrayOf(9574, 0, 13802, 9574, -1540, -5348, 9574, 17610, 0)) w.put(v.toLong() and 0xffff, 16)
                for (v in longArrayOf(16777216, 134217728, 134217728)) w.put(v, 32)
                for (v in intArrayOf(7222, 8771, 390, 2654, 12430, 1300, 0, 422, 15962)) w.put(v.toLong(), 16)
                w.copy(r, r.pos, r.pos + 16 * 3 + 32 + 5); r.skip(16 * 3 + 32 + 5)
                r.skip(2); w.put(0, 2)
                w.copy(r, r.pos, r.pos + 2 + 2 + 12 + 12 + 10); r.skip(2 + 2 + 12 + 12 + 10)
            }
            // ---- brightness by scene, and trims for lesser screens: as they were
            blocks(r, w)
            if (r.end - r.pos >= 16) blocks(r, w) // the newer list, if there is one
        }
        while (r.pos and 7 != 0) need(!r.flag(), "alignment")
        w.align()
        w.copy(r, r.pos, r.end)
    }

    private fun blocks(r: Bits, w: Out) {
        val n = r.ue(); w.ue(n); need(n <= 64, "blocks")
        while (r.pos and 7 != 0) need(!r.flag(), "alignment")
        w.align()
        repeat(n.toInt()) {
            val bytes = r.ue(); w.ue(bytes); need(bytes <= 255, "block")
            val bits = 8 + 8 * bytes.toInt()
            w.copy(r, r.pos, r.pos + bits); r.skip(bits)
        }
    }

    private fun need(ok: Boolean, what: String) { if (!ok) throw Unreadable(what) }

    private class Bits(val a: ByteArray, val end: Int) {
        var pos = 0
        fun skip(n: Int) { need(pos + n <= end, "short"); pos += n }
        fun get(n: Int): Long { need(pos + n <= end, "short"); var v = 0L; repeat(n) { v = v shl 1 or (a[pos shr 3].toInt() shr (7 - (pos and 7)) and 1).toLong(); pos++ }; return v }
        fun flag() = get(1) == 1L
        /** Exp-Golomb: as many bits as there were noughts before it. */
        fun ue(): Long { var z = 0; while (!flag()) { z++; need(z <= 32, "number") }; return (1L shl z) - 1 + get(z) }
    }

    private class Out(n: Int) {
        var a = ByteArray(n)
        private var pos = 0
        val size get() = (pos + 7) shr 3
        fun put(v: Long, n: Int) {
            if (pos + n > a.size * 8) a = a.copyOf(a.size * 2 + n)
            for (i in n - 1 downTo 0) { if (v shr i and 1 == 1L) a[pos shr 3] = (a[pos shr 3].toInt() or (0x80 shr (pos and 7))).toByte(); pos++ }
        }
        fun byte(b: Byte) = put(b.toLong() and 0xff, 8)
        fun byte(b: Int) = put(b.toLong(), 8)
        fun ue(v: Long) { val n = 64 - (v + 1).countLeadingZeroBits(); put(0, n - 1); put(v + 1, n) }
        fun copy(r: Bits, from: Int, to: Int) { need(to <= r.end, "short"); for (i in from until to) put((r.a[i shr 3].toInt() shr (7 - (i and 7)) and 1).toLong(), 1) }
        fun align() { pos = pos + 7 and 7.inv() }
    }

    private val TABLE = IntArray(256) { i -> var c = i shl 24; repeat(8) { c = if (c < 0) c shl 1 xor 0x04C11DB7 else c shl 1 }; c }
    private fun crc(a: ByteArray, from: Int, to: Int): Int { var c = -1; for (i in from until to) c = c shl 8 xor TABLE[c ushr 24 xor (a[i].toInt() and 0xff)]; return c }
}
