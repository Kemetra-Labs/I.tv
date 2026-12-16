package com.kemetralabs.itv.companion.protocol

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/** Callbacks from [WsServer]; each connection calls them from its own reader thread. */
interface WsHandler {
    fun onOpen(conn: WsConnection)
    fun onText(conn: WsConnection, text: String)
    fun onClose(conn: WsConnection, code: Int, reason: String)
}

/**
 * Minimal RFC 6455 WebSocket server on java.net.ServerSocket (no third-party code).
 *
 * Supported: HTTP/1.1 upgrade on one path, version 13, the optional "itv.v1" subprotocol, text messages
 * (fragmented or not), ping/pong, the close handshake. Refused: extensions (never negotiated), binary data
 * (1003), unmasked client frames, RSV bits, unknown opcodes, fragmented or oversized control frames,
 * non-minimal lengths (1002), messages over [maxMessage] bytes (1009), invalid UTF-8 (1007).
 * Server frames are never masked. At most [maxSockets] sockets are open at once; more are dropped at once.
 *
 * Deadlines (a peer on the LAN is untrusted and may never log in, send slowly or stop reading):
 * - the HTTP request head must arrive, and the 101 reply be written, within [headMs] of accept (no slow-drip);
 * - once either side starts closing, the socket is closed at most [closeMs] later, whatever the peer sends;
 * - one frame write may take at most [writeMs]; a peer that stops reading is cut off;
 * - at most [maxQueuedBytes] may wait to be written; past that the peer is cut off.
 * Callers never write to the socket: [WsConnection.send] and [WsConnection.close] only queue a frame for the
 * connection's writer thread, so they never block (the engine calls them while holding its lock).
 */
class WsServer(
    private val bind: InetAddress,
    private val port: Int,
    private val handler: WsHandler,
    private val maxMessage: Int = Limits.MAX_MESSAGE_BYTES,
    private val path: String = Limits.PATH,
    private val idleMs: Long = Limits.IDLE_MS + 15_000,
    private val pingMs: Long = Limits.WS_PING_MS,
    private val maxSockets: Int = 2,
    private val headMs: Long = Limits.WS_HEAD_MS,
    private val closeMs: Long = Limits.WS_CLOSE_MS,
    private val writeMs: Long = Limits.WS_WRITE_MS,
    private val maxQueuedBytes: Int = 4 * maxMessage + 4096,
) {
    private var server: ServerSocket? = null
    private val open = AtomicInteger(0)
    private val running = AtomicBoolean(false)
    private val conns = java.util.concurrent.ConcurrentHashMap.newKeySet<WsConnection>()
    /** Every accepted socket and the time (ms, monotonic) by which its handshake must be done (MAX_VALUE after). */
    private val sockets = java.util.concurrent.ConcurrentHashMap<Socket, Long>()
    private var timer: ScheduledExecutorService? = null

    val localPort: Int get() = server?.localPort ?: -1

    @Synchronized fun start() {
        check(!running.get()) { "already running" }
        val ss = ServerSocket()
        ss.reuseAddress = true
        ss.bind(InetSocketAddress(bind, port), 4)
        server = ss
        running.set(true)
        val t = Thread({ acceptLoop(ss) }, "itv-ws-accept")
        t.isDaemon = true
        t.start()
        val tm = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "itv-ws-timer").also { it.isDaemon = true } }
        val step = minOf(250L, maxOf(10L, minOf(headMs, closeMs, writeMs) / 4))
        tm.scheduleWithFixedDelay({ watchdog() }, step, step, TimeUnit.MILLISECONDS)
        if (pingMs > 0) tm.scheduleWithFixedDelay({ conns.forEach { c -> c.ping() } }, pingMs, pingMs, TimeUnit.MILLISECONDS)
        timer = tm
    }

    /**
     * Stops listening at once (the ServerSocket is closed before anything else), sends every connection a
     * close frame and closes all remaining sockets after [closeMs]. Never blocks on a peer.
     */
    /** Closes the listening socket only (no new connections); open connections stay until [stop]. */
    @Synchronized fun stopListening() {
        try { server?.close() } catch (_: IOException) { }
    }

    @Synchronized fun stop() {
        if (!running.getAndSet(false)) return
        try { server?.close() } catch (_: IOException) { }
        server = null
        // Sockets still in the HTTP handshake have no WebSocket to close politely.
        for ((s, deadline) in sockets) if (deadline != Long.MAX_VALUE) closeQuietly(s)
        conns.forEach { it.close(CloseCodes.GOING_AWAY, "server stopping") }
        val tm = timer ?: return
        timer = null
        try {
            tm.schedule({ sockets.keys.forEach { closeQuietly(it) }; tm.shutdownNow() }, closeMs, TimeUnit.MILLISECONDS)
        } catch (_: java.util.concurrent.RejectedExecutionException) {
            sockets.keys.forEach { closeQuietly(it) }
        }
    }

    /** Enforces the handshake, close and write deadlines (runs on the timer thread). */
    private fun watchdog() {
        val now = nowMs()
        for ((s, deadline) in sockets) if (now > deadline) closeQuietly(s)
        conns.forEach { it.enforce(now) }
    }

    private fun acceptLoop(ss: ServerSocket) {
        while (running.get()) {
            val s = try { ss.accept() } catch (e: IOException) { break }
            if (open.incrementAndGet() > maxSockets || !running.get()) {
                open.decrementAndGet()
                closeQuietly(s)
                continue
            }
            sockets[s] = nowMs() + headMs
            val t = Thread({
                try { serve(s) } catch (_: Exception) { } finally {
                    sockets.remove(s)
                    closeQuietly(s)
                    open.decrementAndGet()
                }
            }, "itv-ws-conn")
            t.isDaemon = true
            t.start()
        }
    }

    private fun serve(s: Socket) {
        s.tcpNoDelay = true
        s.soTimeout = minOf(headMs, Int.MAX_VALUE.toLong()).toInt()
        val input = BufferedInputStream(s.getInputStream())
        val out = s.getOutputStream()
        val req = try { readRequest(input) } catch (e: IOException) { return }
        val reply = Handshake.respond(req, path)
        out.write(reply.response.toByteArray(Charsets.ISO_8859_1))
        out.flush()
        if (!reply.ok || !running.get()) return
        s.soTimeout = idleMs.toInt()
        val conn = WsConnection(s, DataInputStream(input), out, maxMessage, closeMs, writeMs, maxQueuedBytes)
        sockets[s] = Long.MAX_VALUE // handshake done: the connection's own deadlines apply from here
        conns.add(conn)
        try {
            if (!running.get()) conn.close(CloseCodes.GOING_AWAY, "server stopping")
            handler.onOpen(conn)
            conn.readLoop(handler)
        } finally {
            conns.remove(conn)
            conn.awaitWriter(closeMs + 500)
        }
    }

    /** Reads the request head (up to 8 KiB, 64 lines). The [headMs] deadline is enforced by the watchdog. */
    private fun readRequest(input: InputStream): List<String> {
        val lines = ArrayList<String>()
        val line = StringBuilder()
        var total = 0
        while (true) {
            val b = input.read()
            if (b < 0) throw EOFException()
            if (++total > 8192) throw IOException("request head too large")
            if (b == '\n'.code) {
                val l = line.toString().removeSuffix("\r")
                line.setLength(0)
                if (l.isEmpty()) return lines
                lines.add(l)
                if (lines.size > 64) throw IOException("too many header lines")
            } else line.append(b.toChar())
        }
    }

    internal companion object {
        fun nowMs(): Long = System.nanoTime() / 1_000_000
        fun closeQuietly(s: Socket) { try { s.close() } catch (_: IOException) { } }
    }
}

/** The opening handshake, kept separate so it can be unit-tested. */
object Handshake {
    const val GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

    class Reply(val ok: Boolean, val response: String, val subprotocol: String?)

    // SHA-1 here is mandated by RFC 6455 section 4.2.2 for Sec-WebSocket-Accept; it is a handshake
    // checksum, not a security control. Authentication is the HMAC-SHA256 layer (COMPANION-PROTOCOL.md).
    fun accept(key: String): String =
        Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest((key + GUID).toByteArray(Charsets.ISO_8859_1)))

    private fun error(status: String, extra: String = "") =
        Reply(false, "HTTP/1.1 $status\r\nConnection: close\r\nContent-Length: 0\r\n$extra\r\n", null)

    fun respond(lines: List<String>, path: String): Reply {
        if (lines.isEmpty()) return error("400 Bad Request")
        val parts = lines[0].split(' ')
        if (parts.size != 3 || parts[0] != "GET" || !parts[2].startsWith("HTTP/1.1")) return error("400 Bad Request")
        val headers = HashMap<String, String>()
        for (l in lines.drop(1)) {
            val i = l.indexOf(':')
            if (i <= 0) return error("400 Bad Request")
            val k = l.substring(0, i).trim().lowercase()
            val v = l.substring(i + 1).trim()
            headers[k] = if (headers.containsKey(k)) headers[k] + ", " + v else v
        }
        if (parts[1].substringBefore('?') != path) return error("404 Not Found")
        if (headers["host"].isNullOrEmpty()) return error("400 Bad Request")
        if (headers["upgrade"]?.lowercase()?.split(',')?.map { it.trim() }?.contains("websocket") != true) return error("400 Bad Request")
        if (headers["connection"]?.lowercase()?.split(',')?.map { it.trim() }?.contains("upgrade") != true) return error("400 Bad Request")
        if (headers["sec-websocket-version"] != "13") return error("426 Upgrade Required", "Sec-WebSocket-Version: 13\r\n")
        val key = headers["sec-websocket-key"] ?: return error("400 Bad Request")
        val decoded = try { Base64.getDecoder().decode(key) } catch (e: IllegalArgumentException) { null }
        if (decoded == null || decoded.size != 16) return error("400 Bad Request")
        var proto: String? = null
        val offered = headers["sec-websocket-protocol"]
        if (offered != null) {
            if (offered.split(',').map { it.trim() }.contains(Limits.SUBPROTOCOL)) proto = Limits.SUBPROTOCOL
            else return error("400 Bad Request")
        }
        // Extensions (permessage-deflate etc.) are never accepted: no Sec-WebSocket-Extensions in the reply.
        val sb = StringBuilder("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n")
        sb.append("Sec-WebSocket-Accept: ").append(accept(key)).append("\r\n")
        if (proto != null) sb.append("Sec-WebSocket-Protocol: ").append(proto).append("\r\n")
        sb.append("\r\n")
        return Reply(true, sb.toString(), proto)
    }
}

/**
 * One accepted WebSocket. [send], [close] and [ping] are thread-safe and never block: they queue the frame for
 * this connection's writer thread. Implements the protocol's [Link].
 */
class WsConnection internal constructor(
    private val socket: Socket,
    private val input: DataInputStream,
    private val out: OutputStream,
    private val maxMessage: Int,
    private val closeMs: Long = Limits.WS_CLOSE_MS,
    private val writeMs: Long = Limits.WS_WRITE_MS,
    private val maxQueuedBytes: Int = 4 * maxMessage + 4096,
) : Link {
    private val closing = AtomicBoolean(false)
    private val closed = AtomicBoolean(false)
    @Volatile private var closeCode = CloseCodes.GOING_AWAY
    @Volatile private var closeReason = ""

    // Outbound queue, drained by [writer]. END makes the writer close the socket after what is queued.
    private val queue = java.util.concurrent.LinkedBlockingQueue<ByteArray>()
    private val queued = java.util.concurrent.atomic.AtomicLong(0)
    private val ended = AtomicBoolean(false)
    /** When the close handshake (or the end of the reader) started; the socket is closed [closeMs] later. */
    @Volatile private var endingAt = 0L
    /** When the write in progress started (0 when the writer is idle). */
    @Volatile private var writingSince = 0L
    private val writer = Thread({ writeLoop() }, "itv-ws-write").also { it.isDaemon = true; it.start() }

    val remote: String get() = socket.inetAddress?.hostAddress ?: "?"

    override fun send(text: String) {
        if (closing.get()) return
        val data = text.toByteArray(Charsets.UTF_8)
        require(data.size <= maxMessage) { "message too big" }
        enqueue(frame(0x1, data))
    }

    /** Keep-alive ping; skipped while earlier frames still wait to be written. */
    fun ping() { if (!closing.get() && queued.get() == 0L) enqueue(frame(0x9, ByteArray(0))) }

    /** Starts the close handshake: queues a close frame; the socket ends on the peer's reply or after [closeMs]. */
    override fun close(code: Int, reason: String) {
        if (!closing.compareAndSet(false, true)) return
        closeCode = code; closeReason = reason
        markEnding()
        val r = reason.toByteArray(Charsets.UTF_8).let { if (it.size > 123) it.copyOf(123) else it }
        val payload = ByteArray(2 + r.size)
        payload[0] = (code shr 8).toByte(); payload[1] = code.toByte()
        System.arraycopy(r, 0, payload, 2, r.size)
        enqueue(frame(0x8, payload))
    }

    /** Closes the socket now, without a close handshake (deadline missed, queue overflow, write failure). */
    internal fun abort() {
        markEnding()
        WsServer.closeQuietly(socket)
        if (ended.compareAndSet(false, true)) queue.offer(END)
    }

    /** Called by the server's watchdog: enforces the write and close deadlines. */
    internal fun enforce(now: Long) {
        val w = writingSince
        if (w != 0L && now - w > writeMs) abort()
        val e = endingAt
        if (e != 0L && now - e > closeMs) abort()
    }

    internal fun awaitWriter(ms: Long) { try { writer.join(ms) } catch (_: InterruptedException) { Thread.currentThread().interrupt() } }

    private fun markEnding() { if (endingAt == 0L) endingAt = maxOf(1L, WsServer.nowMs()) }

    /** The reader is done: write what is queued (e.g. the close echo), then close the socket. */
    private fun finish() {
        markEnding()
        if (ended.compareAndSet(false, true)) queue.offer(END)
    }

    private fun enqueue(f: ByteArray) {
        if (ended.get()) return
        if (queued.addAndGet(f.size.toLong()) > maxQueuedBytes) { abort(); return }
        queue.offer(f)
    }

    private fun writeLoop() {
        try {
            while (true) {
                val f = queue.take()
                if (f === END) break
                writingSince = maxOf(1L, WsServer.nowMs())
                out.write(f)
                out.flush()
                writingSince = 0L
                queued.addAndGet(-f.size.toLong())
            }
        } catch (_: IOException) {
        } catch (_: InterruptedException) {
        } finally {
            writingSince = 0L
            WsServer.closeQuietly(socket)
        }
    }

    private fun frame(opcode: Int, data: ByteArray): ByteArray {
        val f = ByteArrayOutputStream(data.size + 10)
        f.write(0x80 or opcode)
        when {
            data.size < 126 -> f.write(data.size)
            data.size <= 0xffff -> { f.write(126); f.write(data.size shr 8); f.write(data.size and 0xff) }
            else -> { f.write(127); for (i in 7 downTo 0) f.write(((data.size.toLong() shr (8 * i)) and 0xff).toInt()) }
        }
        f.write(data)
        return f.toByteArray()
    }

    private class Fail(val code: Int, msg: String) : Exception(msg)

    internal fun readLoop(handler: WsHandler) {
        var code = CloseCodes.GOING_AWAY
        var reason = ""
        try {
            loop(handler)
            code = closeCode; reason = closeReason
        } catch (f: Fail) {
            code = f.code; reason = f.message ?: ""
            close(f.code, reason)
            drainClose()
        } catch (e: SocketTimeoutException) {
            if (closing.get()) { code = closeCode; reason = closeReason } else { code = CloseCodes.IDLE; reason = "idle"; close(code, reason) }
        } catch (e: IOException) {
            if (closing.get()) { code = closeCode; reason = closeReason } else { code = 1006; reason = "connection lost" }
        } finally {
            finish()
            if (closed.compareAndSet(false, true)) handler.onClose(this, code, reason)
        }
    }

    private fun drainClose() {
        // Bounded by the close deadline: the watchdog closes the socket [closeMs] after the close started.
        try { socket.soTimeout = 1_000; while (true) { val h = input.read(); if (h < 0) break } } catch (_: IOException) { }
    }

    private fun loop(handler: WsHandler) {
        val message = ByteArrayOutputStream()
        var fragmented = false
        while (true) {
            val b0 = input.readUnsignedByte()
            val b1 = input.readUnsignedByte()
            val fin = b0 and 0x80 != 0
            if (b0 and 0x70 != 0) throw Fail(CloseCodes.PROTOCOL_ERROR, "RSV bits set (no extension negotiated)")
            val opcode = b0 and 0x0f
            if (b1 and 0x80 == 0) throw Fail(CloseCodes.PROTOCOL_ERROR, "unmasked client frame")
            var len = (b1 and 0x7f).toLong()
            if (len == 126L) {
                len = input.readUnsignedShort().toLong()
                if (len < 126) throw Fail(CloseCodes.PROTOCOL_ERROR, "non-minimal length")
            } else if (len == 127L) {
                len = input.readLong()
                if (len < 0) throw Fail(CloseCodes.PROTOCOL_ERROR, "bad length")
                if (len <= 0xffff) throw Fail(CloseCodes.PROTOCOL_ERROR, "non-minimal length")
            }
            val control = opcode >= 0x8
            if (control) {
                if (opcode > 0xA) throw Fail(CloseCodes.PROTOCOL_ERROR, "unknown opcode")
                if (!fin) throw Fail(CloseCodes.PROTOCOL_ERROR, "fragmented control frame")
                if (len > 125) throw Fail(CloseCodes.PROTOCOL_ERROR, "control frame too long")
            } else {
                when (opcode) {
                    0x0 -> if (!fragmented) throw Fail(CloseCodes.PROTOCOL_ERROR, "continuation without start")
                    0x1 -> if (fragmented) throw Fail(CloseCodes.PROTOCOL_ERROR, "new message inside fragmented one")
                    0x2 -> throw Fail(CloseCodes.UNSUPPORTED_DATA, "binary frames are not accepted")
                    else -> throw Fail(CloseCodes.PROTOCOL_ERROR, "unknown opcode")
                }
                if (len + message.size() > maxMessage) throw Fail(CloseCodes.TOO_BIG, "message too big")
            }
            val mask = ByteArray(4); input.readFully(mask)
            val data = ByteArray(len.toInt()); input.readFully(data)
            for (i in data.indices) data[i] = (data[i].toInt() xor mask[i and 3].toInt()).toByte()
            when (opcode) {
                0x8 -> { onCloseFrame(data); return }
                // Pong only when nothing waits to be written: a peer that floods pings and never reads gets
                // no growing backlog (RFC 6455 5.5.3 allows answering only the most recent ping).
                0x9 -> if (!closing.get() && queued.get() == 0L) enqueue(frame(0xA, data))
                0xA -> {}
                else -> {
                    message.write(data)
                    if (fin) {
                        fragmented = false
                        val text = decodeUtf8(message.toByteArray())
                        message.reset()
                        if (!closing.get()) handler.onText(this, text)
                    } else fragmented = true
                }
            }
        }
    }

    private fun onCloseFrame(data: ByteArray) {
        var code = 1005
        var reason = ""
        if (data.size == 1) throw Fail(CloseCodes.PROTOCOL_ERROR, "1-byte close payload")
        if (data.size >= 2) {
            code = ((data[0].toInt() and 0xff) shl 8) or (data[1].toInt() and 0xff)
            val valid = code in 1000..1003 || code in 1007..1011 || code in 3000..4999
            if (!valid) throw Fail(CloseCodes.PROTOCOL_ERROR, "invalid close code")
            reason = decodeUtf8(data.copyOfRange(2, data.size))
        }
        if (!closing.get()) {
            closeCode = code; closeReason = reason
            closing.set(true)
            markEnding()
            val echo = if (data.size >= 2) data.copyOf(2) else ByteArray(0)
            enqueue(frame(0x8, echo))
        }
    }

    private companion object { val END = ByteArray(0) }

    private fun decodeUtf8(b: ByteArray): String = try {
        Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(b)).toString()
    } catch (e: CharacterCodingException) {
        throw Fail(CloseCodes.INVALID_UTF8, "invalid UTF-8")
    }
}
