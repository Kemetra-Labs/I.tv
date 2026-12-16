package com.kemetralabs.itv.companion.protocol

import java.net.InetAddress
import java.net.URI
import java.net.http.HttpClient
import java.net.http.WebSocket
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CompletionStage
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * End to end over real sockets: the phone's CompanionServer on 127.0.0.1 and a TV played by [TvRef] over the
 * JDK's own WebSocket client (java.net.http), an implementation independent of ours.
 */
class LoopbackTest {
    private val phoneId = Crypto.randomHex(16)
    private val store = MemoryPairStore()
    private val events = object : PhoneListener {
        val phases = LinkedBlockingQueue<PhoneEngine.Phase>()
        val results = LinkedBlockingQueue<Results>()
        val acks = LinkedBlockingQueue<Triple<Long, Boolean, String?>>()
        override fun onPhase(phase: PhoneEngine.Phase, tvName: String?) { phases.add(phase) }
        override fun onResults(results: Results) { this.results.add(results) }
        override fun onResult(to: Long, ok: Boolean, code: String?) { acks.add(Triple(to, ok, code)) }
    }
    private val engine = PhoneEngine(phoneId, "Test phone", store, events)
    private val server = CompanionServer(InetAddress.getLoopbackAddress(), 0, engine)
    private val port = server.start()

    @AfterTest fun stop() = server.stop()

    /** A TV over java.net.http.WebSocket; every message goes through TvRef and its answers go back. */
    inner class JdkTv(val tv: TvRef) : WebSocket.Listener {
        val closed = CompletableFuture<Int>()
        val buf = StringBuilder()
        // One sender thread, so answers leave in the order the TV made them (a thread per message could reorder
        // them and the phone would rightly close on the counter).
        private val sender = java.util.concurrent.Executors.newSingleThreadExecutor { r -> Thread(r).also { it.isDaemon = true } }
        lateinit var ws: WebSocket
        fun connect(hello: Boolean = true): JdkTv {
            ws = HttpClient.newHttpClient().newWebSocketBuilder().subprotocols(Limits.SUBPROTOCOL)
                .buildAsync(URI.create("ws://127.0.0.1:$port${Limits.PATH}"), this).get(5, TimeUnit.SECONDS)
            assertEquals(Limits.SUBPROTOCOL, ws.subprotocol)
            if (hello) send(tv.start())
            return this
        }
        @Synchronized fun send(text: String) { ws.sendText(text, true).get(5, TimeUnit.SECONDS) }
        override fun onText(webSocket: WebSocket, data: CharSequence, last: Boolean): CompletionStage<*>? {
            buf.append(data)
            if (last) {
                val msg = buf.toString(); buf.setLength(0)
                val replies = tv.onText(msg)
                sender.execute { replies.forEach { try { send(it) } catch (_: Exception) { } } }
            }
            webSocket.request(1)
            return null
        }
        override fun onClose(webSocket: WebSocket, statusCode: Int, reason: String): CompletionStage<*>? {
            closed.complete(statusCode); return null
        }
    }

    private fun waitPhase(p: PhoneEngine.Phase) {
        val deadline = System.currentTimeMillis() + 5000
        while (System.currentTimeMillis() < deadline) {
            if (events.phases.poll(100, TimeUnit.MILLISECONDS) == p) return
        }
        throw AssertionError("phase $p not reached; engine is ${engine.phase}")
    }

    @Test fun pairOperateAndResumeOverRealSockets() {
        val t0 = System.nanoTime()
        val tv = JdkTv(TvRef(code = "314159")).connect()
        waitPhase(PhoneEngine.Phase.WAIT_CODE)
        assertEquals(PhoneEngine.CodeResult.OK, engine.submitCode("314159"))
        waitPhase(PhoneEngine.Phase.ACTIVE)
        println("Loopback pairing (WebSocket + X25519 + 6 rounds): %.1f ms".format((System.nanoTime() - t0) / 1e6))
        assertNotNull(store.get(tv.tv.tvId))

        assertNotNull(engine.key("OK"))
        assertNotNull(engine.search("film"))
        val r = assertNotNull(events.results.poll(5, TimeUnit.SECONDS))
        assertEquals("src1:movie:42", r.items.single().id)
        val acks = listOf(events.acks.poll(5, TimeUnit.SECONDS), events.acks.poll(5, TimeUnit.SECONDS))
        assertEquals(listOf(2L, 3L), acks.map { it!!.first })

        // A second TV while the first is connected: busy (4007).
        // The phone refuses it as soon as it opens, so no hello is sent (the JDK client would see "Output closed").
        val other = JdkTv(TvRef(code = "000000")).connect(hello = false)
        assertEquals(CloseCodes.BUSY, other.closed.get(5, TimeUnit.SECONDS))

        // The TV goes away and comes back: resume with the stored token, fresh session nonces and counters.
        tv.ws.sendClose(1000, "bye").get(5, TimeUnit.SECONDS)
        waitPhase(PhoneEngine.Phase.IDLE)
        val t1 = System.nanoTime()
        val again = JdkTv(TvRef(tvId = tv.tv.tvId, resumePhoneId = phoneId, resumeToken = tv.tv.token)).connect()
        waitPhase(PhoneEngine.Phase.ACTIVE)
        println("Loopback resume: %.1f ms".format((System.nanoTime() - t1) / 1e6))
        assertNotNull(engine.key("BACK"))
        assertEquals(2L, events.acks.poll(5, TimeUnit.SECONDS)!!.first)

        // The phone user presses Stop: the TV sees 1001 (going away).
        server.stop()
        assertEquals(CloseCodes.GOING_AWAY, again.closed.get(5, TimeUnit.SECONDS))
    }

    @Test fun wrongCodeOverRealSockets() {
        val tv = JdkTv(TvRef(code = "271828")).connect()
        waitPhase(PhoneEngine.Phase.WAIT_CODE)
        engine.submitCode("271829")
        assertEquals(CloseCodes.PAIR_FAILED, tv.closed.get(5, TimeUnit.SECONDS))
        assertEquals("pair_failed", tv.tv.failure)
    }

    @Test fun garbageIsClosedWithBadMessage() {
        val done = CountDownLatch(1)
        var code = 0
        val ws = HttpClient.newHttpClient().newWebSocketBuilder()
            .buildAsync(URI.create("ws://127.0.0.1:$port${Limits.PATH}"), object : WebSocket.Listener {
                override fun onClose(webSocket: WebSocket, statusCode: Int, reason: String): CompletionStage<*>? { code = statusCode; done.countDown(); return null }
            }).get(5, TimeUnit.SECONDS)
        ws.sendText("{\"t\":\"hello\",\"c\":0,\"p\":\"{\\\"__proto__\\\":1}\"}", true)
        assertTrue(done.await(5, TimeUnit.SECONDS))
        assertEquals(CloseCodes.BAD_MESSAGE, code)
    }
}
