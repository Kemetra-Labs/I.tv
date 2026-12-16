package com.kemetralabs.itv.companion.protocol

import java.io.DataInputStream
import java.io.IOException
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * Review findings SEC-1 and SEC-2: an untrusted LAN peer that never logs in, sends slowly or stops reading must
 * not hold a connection slot for ever, must not make send/close block (the engine calls them under its lock),
 * and must not keep the listening socket open after Stop.
 */
class WsDeadlineTest {
    private val opened = AtomicReference<WsConnection?>(null)
    private val openLatch = CountDownLatch(1)
    private val closes = CopyOnWriteArrayList<Int>()
    private val closed = CountDownLatch(1)
    private val handler = object : WsHandler {
        override fun onOpen(conn: WsConnection) { opened.set(conn); openLatch.countDown() }
        override fun onText(conn: WsConnection, text: String) { conn.send("echo:$text") }
        override fun onClose(conn: WsConnection, code: Int, reason: String) { closes.add(code); closed.countDown() }
    }
    private val servers = ArrayList<WsServer>()
    private val sockets = ArrayList<Socket>()

    private fun server(headMs: Long = 5_000, closeMs: Long = 2_000, writeMs: Long = 10_000): WsServer =
        WsServer(InetAddress.getLoopbackAddress(), 0, handler, maxMessage = 16384, pingMs = 0,
            headMs = headMs, closeMs = closeMs, writeMs = writeMs).also { it.start(); servers.add(it) }

    @AfterTest fun cleanup() {
        sockets.forEach { try { it.close() } catch (_: IOException) { } }
        servers.forEach { it.stop() }
    }

    private fun connect(port: Int, rcvBuf: Int? = null): Socket {
        val s = Socket()
        if (rcvBuf != null) s.receiveBufferSize = rcvBuf
        s.connect(InetSocketAddress(InetAddress.getLoopbackAddress(), port), 2000)
        s.soTimeout = 5000
        sockets.add(s)
        return s
    }

    private fun upgrade(s: Socket) {
        val out = s.getOutputStream()
        out.write(("GET /itv/v1 HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
            "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n").toByteArray(Charsets.ISO_8859_1))
        out.flush()
        val inp = s.getInputStream()
        val sb = StringBuilder()
        while (!sb.endsWith("\r\n\r\n")) { val b = inp.read(); if (b < 0) fail("no reply"); sb.append(b.toChar()) }
        assertTrue(sb.startsWith("HTTP/1.1 101"), sb.toString())
    }

    private fun maskedPing(out: OutputStream, payload: Int = 125) {
        val f = ByteArray(2 + 4 + payload)
        f[0] = 0x89.toByte(); f[1] = (0x80 or payload).toByte()
        out.write(f)
    }

    /** True when the server closed the socket within [ms] (read sees EOF or a reset). */
    private fun serverClosesWithin(s: Socket, ms: Long): Boolean {
        s.soTimeout = 200
        val end = System.nanoTime() + ms * 1_000_000
        val inp = s.getInputStream()
        val buf = ByteArray(65536)
        while (System.nanoTime() < end) {
            try { if (inp.read(buf) < 0) return true } catch (e: java.net.SocketTimeoutException) { } catch (e: IOException) { return true }
        }
        return false
    }

    private fun timed(block: () -> Unit): Long { val t = System.nanoTime(); block(); return (System.nanoTime() - t) / 1_000_000 }

    @Test fun slowDripRequestHeadIsCutAtTheHeadDeadline() {
        val srv = server(headMs = 600)
        val a = connect(srv.localPort); val b = connect(srv.localPort)
        // Both slots are taken by sockets that send one byte every 200 ms (below the 5 s per-read timeout).
        val dripper = Thread {
            try { repeat(30) { a.getOutputStream().write('G'.code); b.getOutputStream().write('G'.code); Thread.sleep(200) } } catch (_: Exception) { }
        }.also { it.isDaemon = true; it.start() }
        assertTrue(serverClosesWithin(a, 3_000), "slow-drip socket a must be closed by the head deadline")
        assertTrue(serverClosesWithin(b, 3_000), "slow-drip socket b must be closed by the head deadline")
        dripper.interrupt()
        Thread.sleep(100)
        // The slots are free again: a real client gets in.
        upgrade(connect(srv.localPort))
    }

    @Test fun aClosingPeerThatKeepsSendingIsCutAtTheCloseDeadline() {
        val srv = server(closeMs = 500)
        val s = connect(srv.localPort); upgrade(s)
        assertTrue(openLatch.await(5, TimeUnit.SECONDS))
        opened.get()!!.close(CloseCodes.BUSY, "busy")
        // The peer never answers the close; it trickles valid masked text frames (1 byte per 150 ms) instead.
        val frame = byteArrayOf(0x81.toByte(), 0x85.toByte(), 0, 0, 0, 0) + "hello".toByteArray()
        val dripper = Thread {
            try { val o = s.getOutputStream(); repeat(100) { o.write(frame[it % frame.size].toInt()); o.flush(); Thread.sleep(150) } } catch (_: Exception) { }
        }.also { it.isDaemon = true; it.start() }
        assertTrue(serverClosesWithin(s, 3_000), "closing socket must end at the close deadline")
        assertTrue(closed.await(3, TimeUnit.SECONDS))
        assertEquals(CloseCodes.BUSY, closes.single())
        dripper.interrupt()
    }

    @Test fun aPeerThatFloodsPingsAndNeverReadsCannotBlockSendOrClose() {
        val srv = server(closeMs = 500, writeMs = 500)
        val s = connect(srv.localPort, rcvBuf = 4096); upgrade(s)
        assertTrue(openLatch.await(5, TimeUnit.SECONDS))
        val conn = opened.get()!!
        // Flood masked 125-byte pings and never read (about 13 MB of pongs if all were answered).
        val flooder = Thread {
            try { val o = s.getOutputStream(); repeat(100_000) { maskedPing(o) }; o.flush() } catch (_: Exception) { }
        }.also { it.isDaemon = true; it.start() }
        // Meanwhile the engine side sends big messages, as fast as it likes: every call returns at once.
        val big = "x".repeat(16_000)
        val sendMs = timed { repeat(500) { conn.send(big) } }
        assertTrue(sendMs < 2_000, "send must never block on a peer that does not read ($sendMs ms)")
        val closeMs = timed { conn.close(CloseCodes.HANDSHAKE_TIMEOUT, "no hello") }
        assertTrue(closeMs < 200, "close must never block ($closeMs ms)")
        // The server cuts the peer off (queue overflow, write deadline or close deadline) and reports it.
        assertTrue(closed.await(5, TimeUnit.SECONDS), "the stuck connection must be ended")
        flooder.interrupt()
    }

    @Test fun stopClosesTheListeningSocketEvenWithAStuckPeer() {
        val srv = server(closeMs = 500, writeMs = 60_000)
        val port = srv.localPort
        val s = connect(port, rcvBuf = 4096); upgrade(s)
        assertTrue(openLatch.await(5, TimeUnit.SECONDS))
        val conn = opened.get()!!
        repeat(3) { conn.send("y".repeat(16_000)) } // fills the peer's tiny window; the writer is now stuck
        Thread.sleep(200)
        val stopMs = timed { srv.stop() }
        assertTrue(stopMs < 200, "stop must not wait on a peer ($stopMs ms)")
        try {
            Socket().use { it.connect(InetSocketAddress(InetAddress.getLoopbackAddress(), port), 1000) }
            fail("the listening socket must be closed after stop()")
        } catch (_: IOException) { }
        assertTrue(serverClosesWithin(s, 3_000), "the stuck socket is closed after the close deadline")
    }

    @Test fun engineCallsDoNotHangWhenThePeerStopsReading() {
        // The exact SEC-1 scenario: a peer that never says hello and never reads; the hello timeout fires
        // tick() -> closeWith under the engine lock; then a new TV must still be able to attach.
        val clock = FakeClock()
        val engine = PhoneEngine("0123456789abcdef0123456789abcdef", "Pixel", MemoryPairStore(), RecListener(), clock, PairGuard(clock))
        val cs = CompanionServer(InetAddress.getLoopbackAddress(), 0, engine, pingMs = 0)
        val port = cs.start()
        try {
            val s = connect(port, rcvBuf = 4096); upgrade(s)
            val o = s.getOutputStream()
            val flooder = Thread { try { repeat(100_000) { maskedPing(o) } } catch (_: Exception) { } }.also { it.isDaemon = true; it.start() }
            Thread.sleep(500)
            clock.advance(Limits.HELLO_TIMEOUT_MS + 1)
            val tickMs = timed { engine.tick() }
            assertTrue(tickMs < 200, "tick must not block on the socket ($tickMs ms)")
            assertEquals(PhoneEngine.Phase.IDLE, engine.phase)
            flooder.interrupt()
            assertTrue(serverClosesWithin(s, 5_000), "the flooding socket is closed")
            // A real TV can now attach and gets its hello answered.
            val tv = TvRef(code = "123456", clock = clock)
            val t = connect(port); upgrade(t)
            val tout = t.getOutputStream()
            val hello = tv.start().toByteArray(Charsets.UTF_8)
            val f = java.io.ByteArrayOutputStream()
            f.write(0x81); f.write(0x80 or 126); f.write(hello.size shr 8); f.write(hello.size and 0xff); f.write(byteArrayOf(0, 0, 0, 0)); f.write(hello)
            tout.write(f.toByteArray()); tout.flush()
            val inp = DataInputStream(t.getInputStream())
            t.soTimeout = 5000
            assertEquals(0x81, inp.readUnsignedByte(), "the phone answers the new TV's hello")
        } finally {
            val stopMs = timed { cs.stop() }
            assertTrue(stopMs < 500, "stop must not hang ($stopMs ms)")
        }
    }
}
