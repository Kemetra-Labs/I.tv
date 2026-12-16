package com.kemetralabs.itv.companion.protocol

/** A protocol violation that ends the connection with [close] (see [CloseCodes]). */
class ProtocolException(val close: Int, message: String) : Exception(message)

/** Which side sent a message: "T" (TV to phone) or "P" (phone to TV). Part of every MAC. */
enum class Dir(val tag: String) { TV("T"), PHONE("P") }

/**
 * One wire message: {"t": type, "c": counter, "p": payload JSON text, "m": MAC hex}.
 * Handshake messages have c = 0 and no "m"; authenticated messages have c >= 1 and "m".
 */
class Envelope(val t: String, val c: Long, val p: String, val m: String?, val payload: Map<String, Any?>)

object Wire {
    private val ENVELOPE_KEYS = setOf("t", "c", "p", "m")
    val HANDSHAKE_TYPES = setOf("hello", "pc", "pt", "pr", "error")

    /** Strict decode of one text message. Throws [ProtocolException] with the close code to use. */
    fun decode(text: String): Envelope {
        if (text.length > Limits.MAX_MESSAGE_CHARS) throw ProtocolException(CloseCodes.TOO_BIG, "message too big")
        val o = try { Json.parseObject(text, 2) } catch (e: JsonException) {
            throw ProtocolException(CloseCodes.BAD_MESSAGE, "envelope: ${e.message}")
        }
        for (k in o.keys) if (k !in ENVELOPE_KEYS) throw ProtocolException(CloseCodes.BAD_MESSAGE, "envelope: unknown key")
        val t = o["t"] as? String
        if (!Check.type(t)) throw ProtocolException(CloseCodes.BAD_MESSAGE, "envelope: bad type")
        val c = o["c"] as? Long ?: throw ProtocolException(CloseCodes.BAD_MESSAGE, "envelope: bad counter")
        if (c < 0 || c > Limits.COUNTER_MAX) throw ProtocolException(CloseCodes.BAD_COUNTER, "envelope: counter out of range")
        val p = o["p"] as? String ?: throw ProtocolException(CloseCodes.BAD_MESSAGE, "envelope: payload must be a string")
        if (p.length > Limits.MAX_PAYLOAD_CHARS) throw ProtocolException(CloseCodes.TOO_BIG, "payload too big")
        val m = o["m"]
        if (c == 0L) {
            if (m != null || o.containsKey("m")) throw ProtocolException(CloseCodes.BAD_MESSAGE, "handshake message with MAC")
            if (t!! !in HANDSHAKE_TYPES) throw ProtocolException(CloseCodes.BAD_MESSAGE, "unauthenticated $t")
        } else {
            if (!Check.hex(m, 64)) throw ProtocolException(CloseCodes.BAD_MESSAGE, "envelope: bad MAC field")
            if (t!! in HANDSHAKE_TYPES) throw ProtocolException(CloseCodes.BAD_MESSAGE, "handshake type with counter")
        }
        val payload = try { Json.parseObject(p, Limits.MAX_DEPTH, Limits.MAX_PAYLOAD_CHARS) } catch (e: JsonException) {
            throw ProtocolException(CloseCodes.BAD_MESSAGE, "payload: ${e.message}")
        }
        return Envelope(t, c, p, m as String?, payload)
    }

    fun handshake(t: String, payload: Map<String, Any?>): String {
        require(t in HANDSHAKE_TYPES)
        return Json.write(linkedMapOf("t" to t, "c" to 0L, "p" to Json.write(payload)))
    }

    /** MAC input: "itv1|" + sid + "|" + dir + "|" + counter + "|" + type + "|" + payload text. */
    fun macInput(sid: String, dir: Dir, c: Long, t: String, p: String): String = "itv1|$sid|${dir.tag}|$c|$t|$p"

    fun mac(token: ByteArray, sid: String, dir: Dir, c: Long, t: String, p: String): String =
        Crypto.hmacHex(token, macInput(sid, dir, c, t, p))

    fun authenticated(token: ByteArray, sid: String, dir: Dir, c: Long, t: String, payload: Map<String, Any?>): String {
        require(c in 1..Limits.COUNTER_MAX)
        val p = Json.write(payload)
        require(p.length <= Limits.MAX_PAYLOAD_CHARS) { "payload too big" }
        return Json.write(linkedMapOf("t" to t, "c" to c, "p" to p, "m" to mac(token, sid, dir, c, t, p)))
    }

    fun verify(token: ByteArray, sid: String, dir: Dir, e: Envelope): Boolean =
        e.m != null && Crypto.safeEquals(mac(token, sid, dir, e.c, e.t, e.p), e.m)
}

/** Strict per-direction counters: the first authenticated message is 1, then exactly +1 each time. */
class Counters {
    private var sent = 0L
    private var received = 0L

    fun next(): Long {
        if (sent >= Limits.COUNTER_MAX) throw ProtocolException(CloseCodes.BAD_COUNTER, "counter exhausted")
        return ++sent
    }

    /** Throws when [c] is a replay, out of order or skips ahead. */
    fun accept(c: Long) {
        if (c != received + 1) throw ProtocolException(CloseCodes.BAD_COUNTER, "counter $c, expected ${received + 1}")
        received = c
    }

    val lastReceived: Long get() = received
}
