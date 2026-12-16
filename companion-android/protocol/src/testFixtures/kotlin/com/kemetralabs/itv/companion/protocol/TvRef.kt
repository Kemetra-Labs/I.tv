package com.kemetralabs.itv.companion.protocol

/**
 * Reference TV peer used only by the tests: the TV half of docs/COMPANION-PROTOCOL.md written as plainly as
 * possible, so the phone engine is tested against an independent implementation of the other side (the ES5
 * TV code in js/ is part 2 and is tested against the same vectors).
 *
 * Transport-agnostic: [start] returns the hello to send, [onText] returns what to send back.
 */
class TvRef(
    val tvId: String = Crypto.randomHex(16),
    val name: String = "Living room TV",
    var code: String = "123456",
    val clock: Clock = SystemClock,
    var resumePhoneId: String? = null,
    var resumeToken: ByteArray? = null,
) {
    enum class St { NEW, HELLO_SENT, PAIRING, WAIT_AUTH, ACTIVE, FAILED }

    var st = St.NEW
    var sk: ByteArray = X25519.newSecret()
    var nT = Crypto.randomHex(16)
    var pkT = ""
    var nP = ""
    var phoneId = ""
    var phoneName = ""
    var h0 = ""
    var sid = ""
    var token: ByteArray? = null
    var failure: String? = null
    var round = 0
    private val cp = arrayOfNulls<String>(6)
    val rT = Array(6) { Crypto.randomHex(16) }
    val counters = Counters()
    val received = ArrayList<Envelope>()
    /** Test hooks. */
    var lieAboutDigit: Int = -1
    var searchItems: List<Map<String, Any?>> = listOf(mapOf("id" to "src1:movie:42", "k" to "movie", "title" to "The Film", "y" to 2001L))

    fun start(): String {
        val resume = resumePhoneId != null && resumeToken != null
        st = St.HELLO_SENT
        return if (resume) {
            Wire.handshake("hello", linkedMapOf("v" to 1L, "mode" to "resume", "tv" to tvId, "phone" to resumePhoneId, "name" to name, "n" to nT))
        } else {
            pkT = Crypto.hex(X25519.publicKey(sk))
            Wire.handshake("hello", linkedMapOf("v" to 1L, "mode" to "pair", "tv" to tvId, "name" to name, "pk" to pkT, "n" to nT))
        }
    }

    private fun failWith(code: String): List<String> {
        st = St.FAILED; failure = code
        return listOf(Wire.handshake("error", mapOf("code" to code)))
    }

    fun auth(t: String, payload: Map<String, Any?>): String = Wire.authenticated(token!!, sid, Dir.TV, counters.next(), t, payload)

    fun onText(text: String): List<String> {
        val e = Wire.decode(text)
        if (e.c == 0L) {
            Schema.handshake(Dir.PHONE, e.t, e.payload)?.let { return failWith(ErrorCodes.BAD_MESSAGE) }
            val p = e.payload
            when (e.t) {
                "hello" -> {
                    phoneId = p["phone"] as String; phoneName = p["name"] as String; nP = p["n"] as String
                    sid = PairMath.sid(nT, nP)
                    if (p["mode"] == "pair") {
                        h0 = PairMath.h0(tvId, phoneId, pkT, p["pk"] as String, nT, nP)
                        token = null
                        pkPhone = p["pk"] as String
                        st = St.PAIRING
                        return emptyList()
                    }
                    token = resumeToken
                    st = St.WAIT_AUTH
                    return listOf(auth("auth", emptyMap()))
                }
                "pc" -> {
                    val i = (p["i"] as Long).toInt()
                    if (st != St.PAIRING || i != round) return failWith(ErrorCodes.BAD_MESSAGE)
                    cp[i] = p["c"] as String
                    val d = if (i == lieAboutDigit) ('0' + (code[i] - '0' + 1) % 10) else code[i]
                    return listOf(Wire.handshake("pt", linkedMapOf("i" to i.toLong(), "c" to PairMath.commit(Dir.TV, i, d, h0, rT[i]), "r" to rT[i])))
                }
                "pr" -> {
                    val i = (p["i"] as Long).toInt()
                    if (st != St.PAIRING || i != round || cp[i] == null) return failWith(ErrorCodes.BAD_MESSAGE)
                    if (PairMath.commit(Dir.PHONE, i, code[i], h0, p["r"] as String) != cp[i]) return failWith(ErrorCodes.PAIR_FAILED)
                    round++
                    if (round < 6) return emptyList()
                    token = PairMath.token(X25519.shared(sk, Crypto.unhex(pkPhone)), h0, code)
                    st = St.WAIT_AUTH
                    return listOf(auth("auth", emptyMap()))
                }
                "error" -> { st = St.FAILED; failure = p["code"] as String; return emptyList() }
            }
            return failWith(ErrorCodes.BAD_MESSAGE)
        }
        val tok = token ?: return failWith(ErrorCodes.BAD_MESSAGE)
        if (!Wire.verify(tok, sid, Dir.PHONE, e)) { st = St.FAILED; failure = "bad_mac"; return emptyList() }
        counters.accept(e.c)
        received.add(e)
        if (st == St.WAIT_AUTH) {
            if (e.t != "auth") { st = St.FAILED; return emptyList() }
            st = St.ACTIVE
            return listOf(auth("state", linkedMapOf("screen" to "home", "field" to "none", "playing" to "", "kids" to false)))
        }
        Schema.op(Dir.PHONE, e.t, e.payload)?.let { err ->
            return listOf(auth("res", linkedMapOf("to" to e.c, "ok" to false, "code" to if (err == ErrorCodes.UNKNOWN_OP) err else ErrorCodes.BAD_REQUEST)))
        }
        return when (e.t) {
            // The phone's hb only ever answers the TV's; answering it again would ping-pong forever.
            "hb" -> emptyList()
            "get" -> listOf(auth("state", linkedMapOf("screen" to "home", "field" to "none", "playing" to "", "kids" to false)))
            "search" -> listOf(auth("res", linkedMapOf("to" to e.c, "ok" to true)),
                auth("results", linkedMapOf("q" to e.payload["q"], "items" to searchItems)))
            else -> listOf(auth("res", linkedMapOf("to" to e.c, "ok" to true)))
        }
    }

    private var pkPhone = ""
}

/** A [Link] that records what the engine sends and how it closed. */
class RecLink : Link {
    val sent = ArrayList<String>()
    var closedWith: Int? = null
    var reason: String? = null
    /** When set, [send] throws it (a socket that failed under the engine: broken pipe, reset). */
    var failSends: Exception? = null
    override fun send(text: String) { failSends?.let { throw it }; sent.add(text) }
    override fun close(code: Int, reason: String) { if (closedWith == null) { closedWith = code; this.reason = reason } }
    fun drain(): List<String> { val l = ArrayList(sent); sent.clear(); return l }
}

class FakeClock(var t: Long = 1_700_000_000_000L) : Clock {
    override fun now(): Long = t
    fun advance(ms: Long) { t += ms }
}

/** Records engine events. */
class RecListener : PhoneListener {
    val events = ArrayList<String>()
    var paired: PairedTv? = null
    var state: TvState? = null
    var results: Results? = null
    val resultsAck = ArrayList<Triple<Long, Boolean, String?>>()
    override fun onPhase(phase: PhoneEngine.Phase, tvName: String?) { events.add("phase:$phase") }
    override fun onPairFailed(reason: String) { events.add("pairFailed:$reason") }
    override fun onPaired(tv: PairedTv) { paired = tv; events.add("paired") }
    override fun onState(state: TvState) { this.state = state; events.add("state") }
    override fun onResults(results: Results) { this.results = results; events.add("results") }
    override fun onResult(to: Long, ok: Boolean, code: String?) { resultsAck.add(Triple(to, ok, code)) }
    override fun onClosed(code: Int, reason: String) { events.add("closed:$code") }
}

/** Runs phone engine <-> TvRef in memory until neither side has anything to send. */
class Pump(val engine: PhoneEngine, val tv: TvRef, val link: RecLink = RecLink()) {
    fun open(): Pump {
        engine.attach(link)
        toPhone(listOf(tv.start()))
        return this
    }

    fun toPhone(msgs: List<String>) {
        var queue = msgs
        while (queue.isNotEmpty()) {
            for (m in queue) engine.onText(link, m)
            val out = link.drain()
            queue = out.flatMap { tv.onText(it) }
        }
    }

    /** Delivers what the phone sent (e.g. after an op) to the TV and the answers back. */
    fun flush() { toPhone(link.drain().flatMap { tv.onText(it) }) }
}
