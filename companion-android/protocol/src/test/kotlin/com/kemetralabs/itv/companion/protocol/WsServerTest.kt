package com.kemetralabs.itv.companion.protocol

import java.io.DataInputStream
import java.io.EOFException
import java.io.OutputStream
import java.net.InetAddress
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** RFC 6455 framing and handshake against a raw TCP client (so we can send what browsers never would). */
class WsServerTest {
    private val texts = CopyOnWriteArrayList<String>()
    private val closes = CopyOnWriteArrayList<Int>()
    private val closed = CountDownLatch(1)
    private val handler = object : WsHandler {
        override fun onOpen(conn: WsConnection) {}
        override fun onText(conn: WsConnection, text: String) { texts.add(text); conn.send("echo:$text") }
        override fun onClose(conn: WsConnection, code: Int, reason: String) { closes.add(code); closed.countDown() }
    }
    private val server = WsServer(InetAddress.getLoopbackAddress(), 0, handler, maxMessage = 1024, pingMs = 0).also { it.start() }

    @AfterTest fun stop() = server.stop()

    private class Raw(port: Int) {
        val s = Socket(InetAddress.getLoopbackAddress(), port).also { it.soTimeout = 5000 }
        val out: OutputStream = s.getOutputStream()
        val inp = DataInputStream(s.getInputStream())

        fun request(head: String): String {
            out.write(head.toByteArray(Charsets.ISO_8859_1)); out.flush()
            val sb = StringBuilder()
            while (!sb.endsWith("\r\n\r\n")) { val b = inp.read(); if (b < 0) break; sb.append(b.toChar()) }
            return sb.toString()
        }

        fun upgrade(extra: String = ""): String = request("GET /itv/v1 HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\n" +
            "Connection: keep-alive, Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n$extra\r\n")

        fun frame(op: Int, data: ByteArray, fin: Boolean = true, masked: Boolean = true, rsv: Int = 0, lenOverride: Long? = null, minimal: Boolean = true) {
            out.write((if (fin) 0x80 else 0) or rsv or op)
            val len = lenOverride ?: data.size.toLong()
            val m = if (masked) 0x80 else 0
            when {
                len < 126 && minimal -> out.write(m or len.toInt())
                len <= 0xffff -> { out.write(m or 126); out.write((len shr 8).toInt()); out.write(len.toInt() and 0xff) }
                else -> { out.write(m or 127); for (i in 7 downTo 0) out.write(((len shr (8 * i)) and 0xff).toInt()) }
            }
            val key = byteArrayOf(0x12, 0x34, 0x56, 0x78)
            if (masked) out.write(key)
            out.write(if (masked) ByteArray(data.size) { (data[it].toInt() xor key[it and 3].toInt()).toByte() } else data)
            out.flush()
        }

        fun text(s: String, fin: Boolean = true, op: Int = 1) = frame(op, s.toByteArray(Charsets.UTF_8), fin)

        /** Reads one server frame: (opcode, payload). Server frames must be unmasked. */
        fun read(): Pair<Int, ByteArray> {
            val b0 = inp.readUnsignedByte(); val b1 = inp.readUnsignedByte()
            assertEquals(0, b1 and 0x80, "server frames are not masked")
            var len = (b1 and 0x7f).toLong()
            if (len == 126L) len = inp.readUnsignedShort().toLong() else if (len == 127L) len = inp.readLong()
            val d = ByteArray(len.toInt()); inp.readFully(d)
            return (b0 and 0x0f) to d
        }

        fun readClose(): Int {
            while (true) {
                val (op, d) = read()
                if (op == 8) return if (d.size >= 2) ((d[0].toInt() and 0xff) shl 8) or (d[1].toInt() and 0xff) else 1005
            }
        }
    }

    private fun raw(): Raw = Raw(server.localPort)
    private fun open(): Raw = raw().also { assertTrue(it.upgrade().startsWith("HTTP/1.1 101")) }

    @Test fun acceptKeyFromRfc6455() {
        assertEquals("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", Handshake.accept("dGhlIHNhbXBsZSBub25jZQ=="))
        val r = raw().upgrade()
        assertTrue(r.contains("Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo="), r)
        assertTrue(!r.contains("Sec-WebSocket-Extensions"), "never negotiates extensions")
    }

    @Test fun handshakeRefusals() {
        assertTrue(raw().request("GET /other HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n").startsWith("HTTP/1.1 404"))
        assertTrue(raw().request("GET /itv/v1 HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 8\r\n\r\n").startsWith("HTTP/1.1 426"))
        assertTrue(raw().request("GET /itv/v1 HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n\r\n").startsWith("HTTP/1.1 400"))
        assertTrue(raw().request("GET /itv/v1 HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: c2hvcnQ=\r\nSec-WebSocket-Version: 13\r\n\r\n").startsWith("HTTP/1.1 400"))
        assertTrue(raw().request("POST /itv/v1 HTTP/1.1\r\nHost: x\r\n\r\n").startsWith("HTTP/1.1 400"))
        assertTrue(raw().upgrade("Sec-WebSocket-Protocol: chat\r\n").startsWith("HTTP/1.1 400"))
        val ok = raw().upgrade("Sec-WebSocket-Protocol: chat, itv.v1\r\nSec-WebSocket-Extensions: permessage-deflate\r\n")
        assertTrue(ok.startsWith("HTTP/1.1 101") && ok.contains("Sec-WebSocket-Protocol: itv.v1") && !ok.contains("Extensions"), ok)
    }

    @Test fun textEchoAndUnicode() {
        val c = open()
        c.text("مرحبا 😀")
        val (op, d) = c.read()
        assertEquals(1, op); assertEquals("echo:مرحبا 😀", String(d, Charsets.UTF_8))
    }

    @Test fun fragmentedMessageWithInterleavedPing() {
        val c = open()
        c.text("one-", fin = false)
        c.frame(9, "hi".toByteArray())          // control frame between fragments is allowed
        val (pop, pd) = c.read()
        assertEquals(10, pop); assertEquals("hi", String(pd))
        c.text("two-", fin = false, op = 0)
        c.text("three", op = 0)
        val (op, d) = c.read()
        assertEquals(1, op); assertEquals("echo:one-two-three", String(d))
        assertEquals(listOf("one-two-three"), texts)
    }

    private fun expectClose(code: Int, send: (Raw) -> Unit) {
        val c = open()
        send(c)
        assertEquals(code, c.readClose())
        assertTrue(closed.await(5, TimeUnit.SECONDS))
        assertEquals(code, closes.single())
        assertTrue(texts.isEmpty())
    }

    @Test fun unmaskedFrameIsAProtocolError() = expectClose(1002) { it.frame(1, "x".toByteArray(), masked = false) }
    @Test fun rsvBitsAreAProtocolError() = expectClose(1002) { it.frame(1, "x".toByteArray(), rsv = 0x40) }
    @Test fun binaryIsRefused() = expectClose(1003) { it.frame(2, byteArrayOf(1, 2, 3)) }
    @Test fun unknownOpcode() = expectClose(1002) { it.frame(3, byteArrayOf()) }
    @Test fun continuationWithoutStart() = expectClose(1002) { it.text("x", op = 0) }
    @Test fun newMessageInsideFragmented() = expectClose(1002) { it.text("a", fin = false); it.text("b") }
    @Test fun fragmentedControlFrame() = expectClose(1002) { it.frame(9, byteArrayOf(), fin = false) }
    @Test fun longControlFrame() = expectClose(1002) { it.frame(9, ByteArray(126)) }
    @Test fun nonMinimalLength() = expectClose(1002) { it.frame(1, "abc".toByteArray(), minimal = false) }
    @Test fun invalidUtf8() = expectClose(1007) { it.frame(1, byteArrayOf(0xC3.toByte(), 0x28)) }
    @Test fun oversizedFrameIsRefusedBeforeReadingIt() = expectClose(1009) { it.frame(1, ByteArray(0), lenOverride = 5_000_000_000L) }
    @Test fun oversizedFragmentedMessage() = expectClose(1009) { c ->
        c.text("a".repeat(600), fin = false); c.text("b".repeat(600), op = 0)
    }
    @Test fun oneByteClosePayload() = expectClose(1002) { it.frame(8, byteArrayOf(3)) }
    @Test fun invalidCloseCode() = expectClose(1002) { it.frame(8, byteArrayOf(0x03, 0xED.toByte())) } // 1005 may not be sent

    @Test fun cleanCloseIsEchoed() {
        val c = open()
        c.frame(8, byteArrayOf(0x03, 0xE8.toByte()) + "bye".toByteArray())
        assertEquals(1000, c.readClose())
        assertTrue(closed.await(5, TimeUnit.SECONDS))
        assertEquals(1000, closes.single())
    }

    @Test fun serverInitiatedClose() {
        val latch = CountDownLatch(1)
        var got: WsConnection? = null
        val s2 = WsServer(InetAddress.getLoopbackAddress(), 0, object : WsHandler {
            override fun onOpen(conn: WsConnection) { got = conn; latch.countDown() }
            override fun onText(conn: WsConnection, text: String) {}
            override fun onClose(conn: WsConnection, code: Int, reason: String) { closes.add(code); closed.countDown() }
        }, pingMs = 0).also { it.start() }
        try {
            val c = Raw(s2.localPort); c.upgrade()
            assertTrue(latch.await(5, TimeUnit.SECONDS))
            got!!.close(4007, "busy")
            assertEquals(4007, c.readClose())
            c.frame(8, byteArrayOf(0x0F, 0xA7.toByte()))
            assertTrue(closed.await(5, TimeUnit.SECONDS))
            assertEquals(4007, closes.single())
        } finally { s2.stop() }
    }

    @Test fun extraSocketsAreDropped() {
        val a = open(); val b = open()
        val c = Raw(server.localPort)
        val r = try { c.inp.read() } catch (e: Exception) { -1 }
        assertEquals(-1, r)
        a.text("still"); assertEquals("echo:still", String(a.read().second)); b.s.close()
    }

    @Test fun serverPings() {
        val s2 = WsServer(InetAddress.getLoopbackAddress(), 0, handler, pingMs = 100).also { it.start() }
        try {
            val c = Raw(s2.localPort); c.upgrade()
            assertEquals(9, c.read().first)
        } finally { s2.stop() }
    }

    @Test fun eofIsReported() {
        val c = open()
        c.s.close()
        assertTrue(closed.await(5, TimeUnit.SECONDS))
        assertEquals(1006, closes.single())
    }

    @Suppress("unused") private fun unused(e: EOFException) = e
}
