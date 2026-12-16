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
) {
    private var server: ServerSocket? = null
    private val open = AtomicInteger(0)
    private val running = AtomicBoolean(false)
    private val conns = java.util.concurrent.ConcurrentHashMap.newKeySet<WsConnection>()
    private var pinger: ScheduledExecutorService? = null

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
        if (pingMs > 0) {
            pinger = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "itv-ws-ping").also { it.isDaemon = true } }
                .also { it.scheduleWithFixedDelay({ conns.forEach { c -> c.ping() } }, pingMs, pingMs, TimeUnit.MILLISECONDS) }
        }
    }

    @Synchronized fun stop() {
        if (!running.getAndSet(false)) return
        try { server?.close() } catch (_: IOException) { }
        server = null
        pinger?.shutdownNow(); pinger = null
        conns.forEach { it.close(CloseCodes.GOING_AWAY, "server stopping") }
    }

    private fun acceptLoop(ss: ServerSocket) {
        while (running.get()) {
            val s = try { ss.accept() } catch (e: IOException) { break }
            if (open.incrementAndGet() > maxSockets) {
                open.decrementAndGet()
                try { s.close() } catch (_: IOException) { }
                continue
            }
            val t = Thread({
                try { serve(s) } finally { open.decrementAndGet(); try { s.close() } catch (_: IOException) { } }
            }, "itv-ws-conn")
            t.isDaemon = true
            t.start()
        }
    }

    private fun serve(s: Socket) {
        s.tcpNoDelay = true
        s.soTimeout = 5_000
        val input = BufferedInputStream(s.getInputStream())
        val out = s.getOutputStream()
        val req = try { readRequest(input) } catch (e: IOException) { return }
        val reply = Handshake.respond(req, path)
        out.write(reply.response.toByteArray(Charsets.ISO_8859_1))
        out.flush()
        if (!reply.ok) return
        s.soTimeout = idleMs.toInt()
        val conn = WsConnection(s, DataInputStream(input), out, maxMessage)
        conns.add(conn)
        try {
            handler.onOpen(conn)
            conn.readLoop(handler)
        } finally {
            conns.remove(conn)
        }
    }

    /** Reads the request head (up to 8 KiB, 64 lines). */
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
}

/** The opening handshake, kept separate so it can be unit-tested. */
object Handshake {
    const val GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

    class Reply(val ok: Boolean, val response: String, val subprotocol: String?)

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

/** One accepted WebSocket. [send] and [close] are thread-safe. Implements the protocol's [Link]. */
class WsConnection internal constructor(
    private val socket: Socket,
    private val input: DataInputStream,
    private val out: OutputStream,
    private val maxMessage: Int,
) : Link {
    private val closing = AtomicBoolean(false)
    private val closed = AtomicBoolean(false)
    private var closeCode = CloseCodes.GOING_AWAY
    private var closeReason = ""

    val remote: String get() = socket.inetAddress?.hostAddress ?: "?"

    override fun send(text: String) {
        if (closing.get()) return
        val data = text.toByteArray(Charsets.UTF_8)
        require(data.size <= maxMessage) { "message too big" }
        writeFrame(0x1, data)
    }

    fun ping() { if (!closing.get()) try { writeFrame(0x9, ByteArray(0)) } catch (_: IOException) { } }

    /** Starts the close handshake: sends a close frame; the reader ends the socket on the reply or timeout. */
    override fun close(code: Int, reason: String) {
        if (!closing.compareAndSet(false, true)) return
        closeCode = code; closeReason = reason
        val r = reason.toByteArray(Charsets.UTF_8).let { if (it.size > 123) it.copyOf(123) else it }
        val payload = ByteArray(2 + r.size)
        payload[0] = (code shr 8).toByte(); payload[1] = code.toByte()
        System.arraycopy(r, 0, payload, 2, r.size)
        try {
            writeFrameRaw(0x8, payload)
            socket.soTimeout = 2_000
        } catch (_: IOException) {
            shutdown()
        }
    }

    private fun shutdown() { try { socket.close() } catch (_: IOException) { } }

    private fun writeFrame(opcode: Int, data: ByteArray) {
        if (closing.get()) return
        writeFrameRaw(opcode, data)
    }

    private fun writeFrameRaw(opcode: Int, data: ByteArray) {
        val head = ByteArrayOutputStream(10)
        head.write(0x80 or opcode)
        when {
            data.size < 126 -> head.write(data.size)
            data.size <= 0xffff -> { head.write(126); head.write(data.size shr 8); head.write(data.size and 0xff) }
            else -> { head.write(127); for (i in 7 downTo 0) head.write(((data.size.toLong() shr (8 * i)) and 0xff).toInt()) }
        }
        synchronized(out) {
            out.write(head.toByteArray())
            out.write(data)
            out.flush()
        }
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
            shutdown()
            if (closed.compareAndSet(false, true)) handler.onClose(this, code, reason)
        }
    }

    private fun drainClose() {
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
                0x9 -> if (!closing.get()) writeFrame(0xA, data)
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
            val echo = if (data.size >= 2) data.copyOf(2) else ByteArray(0)
            try { writeFrameRaw(0x8, echo) } catch (_: IOException) { }
        }
    }

    private fun decodeUtf8(b: ByteArray): String = try {
        Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(b)).toString()
    } catch (e: CharacterCodingException) {
        throw Fail(CloseCodes.INVALID_UTF8, "invalid UTF-8")
    }
}
