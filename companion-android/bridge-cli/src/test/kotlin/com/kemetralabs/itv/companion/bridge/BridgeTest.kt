package com.kemetralabs.itv.companion.bridge

import com.kemetralabs.itv.companion.protocol.Json
import com.kemetralabs.itv.companion.protocol.Limits
import com.kemetralabs.itv.companion.protocol.TvRef
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.PrintStream
import java.net.URI
import java.net.http.HttpClient
import java.net.http.WebSocket
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CompletionStage
import java.util.concurrent.TimeUnit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ScriptTest {
    @Test fun parsesEveryOperation() {
        val s = Script.parse(listOf("# c", "", "key OK", "text hello world", "text+ x", "search news 24", "play s1:live:7",
            "fav s1:live:7 on", "mylist s1:movie:1 off", "get", "sleep 10", "await res", "await res kids_blocked",
            "await results", "await state search", "close"))
        assertEquals(listOf("key", "text", "text+", "search", "play", "fav", "mylist", "get", "sleep", "await", "await", "await", "await", "close"), s.map { it.op })
        assertEquals(listOf("hello world"), s[1].args)
    }

    @Test fun refusesBadLines() {
        for (bad in listOf("key VOLUME_UP", "play http://x/y.ts", "fav id maybe", "search", "sleep -1", "await nothing", "launch rockets", "get now")) {
            assertFailsWith<IllegalArgumentException>(bad) { Script.parse(listOf(bad)) }
        }
    }

    @Test fun options() {
        assertNull(Options.parse(arrayOf("--help")))
        val o = Options.parse(arrayOf("--port", "0", "--code", "123456", "--ops", "key OK; await res", "--keep-open"))!!
        assertEquals(0, o.port); assertEquals("123456", o.code); assertEquals(2, o.steps.size); assertTrue(o.keepOpen)
        assertFailsWith<IllegalArgumentException> { Options.parse(arrayOf("--code", "12345")) }
        assertFailsWith<IllegalArgumentException> { Options.parse(arrayOf("--bogus")) }
        assertFailsWith<IllegalArgumentException> { Options.parse(arrayOf("--script", "-")) }
    }
}

/** The bridge against the reference TV over the JDK WebSocket client. */
class BridgeTest {
    private class Captured {
        val bytes = ByteArrayOutputStream()
        val out = PrintStream(bytes, true, "UTF-8")
        fun lines(): List<Map<String, Any?>> = synchronized(out) { bytes.toString("UTF-8") }.lines().filter { it.isNotBlank() }.map { Json.parseObject(it) }
        fun waitFor(pred: (Map<String, Any?>) -> Boolean): Map<String, Any?> {
            val end = System.currentTimeMillis() + 10_000
            while (System.currentTimeMillis() < end) { lines().firstOrNull(pred)?.let { return it }; Thread.sleep(20) }
            throw AssertionError("not seen; output:\n" + bytes.toString("UTF-8"))
        }
    }

    private class Tv(val ref: TvRef, port: Int) : WebSocket.Listener {
        val closed = CompletableFuture<Int>()
        private val buf = StringBuilder()
        // One sender thread keeps the TV's answers in order (see LoopbackTest).
        private val sender = java.util.concurrent.Executors.newSingleThreadExecutor { r -> Thread(r).also { it.isDaemon = true } }
        val ws: WebSocket = HttpClient.newHttpClient().newWebSocketBuilder()
            .buildAsync(URI.create("ws://127.0.0.1:$port${Limits.PATH}"), this).get(5, TimeUnit.SECONDS)
        init { send(ref.start()) }
        @Synchronized fun send(t: String) { ws.sendText(t, true).get(5, TimeUnit.SECONDS) }
        override fun onText(webSocket: WebSocket, data: CharSequence, last: Boolean): CompletionStage<*>? {
            buf.append(data)
            if (last) { val m = buf.toString(); buf.setLength(0); val r = ref.onText(m); sender.execute { r.forEach { try { send(it) } catch (_: Exception) { } } } }
            webSocket.request(1); return null
        }
        override fun onClose(webSocket: WebSocket, statusCode: Int, reason: String): CompletionStage<*>? { closed.complete(statusCode); return null }
    }

    private fun start(opt: Options, code: String?): Triple<Captured, Thread, IntArray> {
        val cap = Captured(); val status = IntArray(1) { -1 }
        val t = Thread { status[0] = Bridge(opt, cap.out) { code }.run() }.also { it.start() }
        return Triple(cap, t, status)
    }

    @Test fun pairsWithCodeFromStdinRunsTheScriptThenResumes() {
        val store = File.createTempFile("bridge", ".json").also { it.delete(); it.deleteOnExit() }
        val ops = Script.parse(listOf("key OK", "await res", "search film", "await results", "play src1:movie:42", "await res", "close"))
        val (cap, t, status) = start(Options(port = 0, steps = ops, store = store, timeoutSec = 20), "246810")
        val port = (cap.waitFor { it["ev"] == "listening" }["port"] as Long).toInt()
        val ref = TvRef(code = "246810")
        val tv = Tv(ref, port)
        t.join(15_000)
        assertEquals(0, status[0], cap.bytes.toString("UTF-8"))
        assertEquals(1000, tv.closed.get(5, TimeUnit.SECONDS))
        val out = cap.lines()
        assertTrue(out.any { it["ev"] == "paired" })
        assertEquals("src1:movie:42", ((out.first { it["ev"] == "results" }["items"] as List<*>)[0] as Map<*, *>)["id"])
        assertEquals(listOf("auth", "key", "search", "play"), ref.received.map { it.t })
        // The token never appears in the output.
        val tokenHex = ref.token!!.joinToString("") { "%02x".format(it) }
        assertTrue(!cap.bytes.toString("UTF-8").contains(tokenHex))
        assertTrue(store.readText().contains(tokenHex), "the --store file holds the token for resume")

        // Second run: resume with the stored pairing (no code needed).
        val (cap2, t2, status2) = start(Options(port = 0, steps = Script.parse(listOf("get", "await state home", "close")), store = store, timeoutSec = 20), null)
        val port2 = (cap2.waitFor { it["ev"] == "listening" }["port"] as Long).toInt()
        val stored = Json.parseObject(store.readText())
        val ref2 = TvRef(tvId = ref.tvId, resumePhoneId = stored["phone"] as String, resumeToken = ref.token)
        Tv(ref2, port2)
        t2.join(15_000)
        assertEquals(0, status2[0], cap2.bytes.toString("UTF-8"))
        assertTrue(cap2.lines().none { it["ev"] == "paired" })
    }

    @Test fun wrongCodeExitsWithFailure() {
        val (cap, t, status) = start(Options(port = 0, code = "111111", steps = emptyList(), timeoutSec = 20), null)
        val port = (cap.waitFor { it["ev"] == "listening" }["port"] as Long).toInt()
        val tv = Tv(TvRef(code = "222222"), port)
        t.join(15_000)
        assertEquals(1, status[0])
        assertEquals(4004, tv.closed.get(5, TimeUnit.SECONDS))
        assertTrue(cap.lines().any { it["ev"] == "pairFailed" })
    }

    @Test fun awaitedErrorCodeIsChecked() {
        val (cap, t, status) = start(Options(port = 0, code = "333333", steps = Script.parse(listOf("text x", "await res no_field")), timeoutSec = 20), null)
        val port = (cap.waitFor { it["ev"] == "listening" }["port"] as Long).toInt()
        Tv(TvRef(code = "333333"), port) // TvRef answers ok:true, so expecting no_field fails
        t.join(15_000)
        assertEquals(1, status[0])
        assertTrue(cap.lines().any { it["ev"] == "error" && (it["message"] as String).startsWith("unexpected answer") })
    }
}
