package com.kemetralabs.itv.companion.protocol

/** The transport under one connection (the WebSocket server implements it). */
interface Link {
    fun send(text: String)
    fun close(code: Int, reason: String)
}

/** What the TV last said about itself (all display-only, validated, never a URL or secret). */
data class TvState(val screen: String, val field: String, val playing: String, val kids: Boolean)

data class ResultItem(val id: String, val kind: String, val title: String, val year: Int?)

data class Results(val query: String, val items: List<ResultItem>)

/** Engine events for the UI. Called on the engine's thread with its lock held: post to the UI thread. */
interface PhoneListener {
    fun onPhase(phase: PhoneEngine.Phase, tvName: String?) {}
    fun onPairFailed(reason: String) {}
    fun onPaired(tv: PairedTv) {}
    fun onState(state: TvState) {}
    fun onResults(results: Results) {}
    fun onResult(to: Long, ok: Boolean, code: String?) {}
    fun onClosed(code: Int, reason: String) {}
}

/**
 * Phone side of the protocol for one TV connection at a time. Transport-agnostic and synchronous: feed it
 * [attach], [onText], [onTransportClosed] (with the same [Link]) and [tick]; call the operation methods from a background thread
 * (they write to the socket).
 */
class PhoneEngine(
    private val phoneId: String,
    private val phoneName: String,
    private val store: PairStore,
    private val listener: PhoneListener,
    private val clock: Clock = SystemClock,
    private val guard: PairGuard = PairGuard(clock),
    /** Randomness (nonces, the ephemeral X25519 secret, commitment keys). Injected only by the vector tests. */
    private val random: (Int) -> ByteArray = Crypto::random,
) {
    enum class Phase { IDLE, WAIT_HELLO, WAIT_CODE, PAIRING, WAIT_AUTH, ACTIVE }

    init {
        require(Crypto.isHex(phoneId, 32)) { "phone id must be 32 hex" }
        require(Check.name(phoneName)) { "bad phone name" }
    }

    var phase = Phase.IDLE
        private set
    private var link: Link? = null
    private var startedAt = 0L
    private var lastStepAt = 0L
    private var lastRx = 0L

    // handshake
    private var tvId = ""
    private var tvName = ""
    private var nT = ""
    private var nP = ""
    private var sid = ""
    private var pairing = false

    // pairing
    private var sk: ByteArray? = null
    private var pkT = ""
    private var pkP = ""
    private var h0 = ""
    private var code = ""
    private var round = 0
    private val rP = arrayOfNulls<String>(Limits.CODE_DIGITS)

    // session
    /** The field kind the TV last reported; "password" means secret, and secret text is never sent. */
    private var tvField = "none"
    private var token: ByteArray? = null
    private var counters = Counters()
    private var inbound = RateLimiter.phoneInbound(clock)
    private var outbound = RateLimiter.tvInbound(clock)

    val connectedTvName: String? @Synchronized get() = if (phase == Phase.ACTIVE) tvName else null
    val connectedTvId: String? @Synchronized get() = if (phase == Phase.ACTIVE) tvId else null
    /** The TV's name while it waits for the code (shown so the user can check it is their TV). */
    val pairingTvName: String? @Synchronized get() = if (phase == Phase.WAIT_CODE || phase == Phase.PAIRING) tvName else null
    @Synchronized fun pairLockedForMs(): Long = guard.lockedForMs()

    /** A new TV connection. Refused (close 4007) while another one is open. */
    @Synchronized fun attach(l: Link): Boolean {
        if (link != null) { l.close(CloseCodes.BUSY, "busy"); return false }
        reset()
        link = l
        phase = Phase.WAIT_HELLO
        startedAt = clock.now(); lastRx = startedAt
        listener.onPhase(phase, null)
        return true
    }

    @Synchronized fun onTransportClosed(from: Link, code: Int, reason: String) {
        if (link == null || from !== link) return
        if (phase == Phase.PAIRING || phase == Phase.WAIT_AUTH && pairing) guard.fail(this.code.ifEmpty { null })
        link = null
        reset()
        listener.onClosed(code, reason)
        listener.onPhase(Phase.IDLE, null)
    }

    /** Ends the current connection (user pressed Stop, or the app is closing). */
    @Synchronized fun disconnect(code: Int = CloseCodes.GOING_AWAY, reason: String = "stopped") { closeWith(code, reason) }

    private fun reset() {
        phase = Phase.IDLE
        tvId = ""; tvName = ""; nT = ""; nP = ""; sid = ""; pairing = false
        sk?.fill(0); sk = null
        pkT = ""; pkP = ""; h0 = ""; code = ""; round = 0; tvField = "none"
        rP.fill(null)
        token = null
        counters = Counters()
        inbound = RateLimiter.phoneInbound(clock)
        outbound = RateLimiter.tvInbound(clock)
    }

    private fun closeWith(code: Int, reason: String) {
        val l = link ?: return
        if (phase == Phase.PAIRING || phase == Phase.WAIT_AUTH && pairing) guard.fail(this.code.ifEmpty { null })
        link = null
        reset()
        try { l.close(code, reason) } catch (_: Exception) { }
        listener.onClosed(code, reason)
        listener.onPhase(Phase.IDLE, null)
    }

    private fun fail(e: ProtocolException) {
        if (pairing && (phase == Phase.PAIRING || phase == Phase.WAIT_AUTH) && e.close != CloseCodes.PAIR_FAILED) {
            listener.onPairFailed(e.message ?: "pairing failed")
        }
        closeWith(e.close, e.message ?: "")
    }

    private fun handshakeError(code: String, close: Int, extra: Map<String, Any?> = emptyMap()) {
        try { link?.send(Wire.handshake("error", linkedMapOf<String, Any?>("code" to code) + extra)) } catch (_: Exception) { }
        closeWith(close, code)
    }

    /** Timeouts; call about once a second. */
    @Synchronized fun tick() {
        if (link == null) return
        val now = clock.now()
        when (phase) {
            Phase.WAIT_HELLO -> if (now - startedAt > Limits.HELLO_TIMEOUT_MS) closeWith(CloseCodes.HANDSHAKE_TIMEOUT, "no hello")
            Phase.WAIT_CODE, Phase.PAIRING -> when {
                now - startedAt > Limits.PAIR_TOTAL_MS -> { listener.onPairFailed(ErrorCodes.PAIR_EXPIRED); handshakeError(ErrorCodes.PAIR_EXPIRED, CloseCodes.PAIR_EXPIRED) }
                phase == Phase.PAIRING && now - lastStepAt > Limits.PAIR_STEP_MS -> { listener.onPairFailed(ErrorCodes.PAIR_EXPIRED); handshakeError(ErrorCodes.PAIR_EXPIRED, CloseCodes.PAIR_EXPIRED) }
            }
            Phase.WAIT_AUTH -> if (now - lastStepAt > Limits.AUTH_TIMEOUT_MS) {
                if (pairing) listener.onPairFailed(ErrorCodes.PAIR_EXPIRED)
                closeWith(CloseCodes.HANDSHAKE_TIMEOUT, "no auth")
            }
            Phase.ACTIVE -> if (now - lastRx > Limits.IDLE_MS) closeWith(CloseCodes.IDLE, "idle")
            Phase.IDLE -> {}
        }
    }

    @Synchronized fun onText(from: Link, text: String) {
        if (link == null || from !== link) return
        lastRx = clock.now()
        try {
            val e = Wire.decode(text)
            if (e.c == 0L) onHandshake(e) else onAuthenticated(e)
        } catch (e: ProtocolException) {
            fail(e)
        } catch (e: Exception) {
            // A Link that failed to send (it must not, but a transport may throw): end this connection only.
            closeWith(CloseCodes.INTERNAL, "send failed")
        }
    }

    private fun onHandshake(e: Envelope) {
        Schema.handshake(Dir.TV, e.t, e.payload)?.let { throw ProtocolException(CloseCodes.BAD_MESSAGE, "${e.t}: $it") }
        when (e.t) {
            "hello" -> onHello(e.payload)
            "pt" -> onProof(e.payload)
            "error" -> {
                val c = e.payload["code"] as String
                if (pairing && phase != Phase.ACTIVE) listener.onPairFailed(c)
                closeWith(when (c) {
                    ErrorCodes.PAIR_FAILED -> CloseCodes.PAIR_FAILED
                    ErrorCodes.PAIR_LOCKED -> CloseCodes.PAIR_LOCKED
                    ErrorCodes.PAIR_EXPIRED -> CloseCodes.PAIR_EXPIRED
                    ErrorCodes.UNKNOWN_PAIRING -> CloseCodes.UNKNOWN_PAIRING
                    ErrorCodes.BAD_VERSION -> CloseCodes.BAD_VERSION
                    ErrorCodes.BUSY -> CloseCodes.BUSY
                    else -> CloseCodes.BAD_MESSAGE
                }, "tv: $c")
            }
            else -> throw ProtocolException(CloseCodes.BAD_MESSAGE, "unexpected ${e.t}")
        }
    }

    private fun onHello(p: Map<String, Any?>) {
        if (phase != Phase.WAIT_HELLO) throw ProtocolException(CloseCodes.BAD_MESSAGE, "unexpected hello")
        if (p["v"] != Limits.VERSION) { handshakeError(ErrorCodes.BAD_VERSION, CloseCodes.BAD_VERSION, mapOf("max" to Limits.VERSION)); return }
        tvId = p["tv"] as String
        tvName = p["name"] as String
        nT = p["n"] as String
        nP = Crypto.hex(random(16))
        if (nT == nP) throw ProtocolException(CloseCodes.BAD_MESSAGE, "nonce reuse")
        sid = PairMath.sid(nT, nP)
        if (p["mode"] == "pair") {
            if (p.containsKey("phone")) throw ProtocolException(CloseCodes.BAD_MESSAGE, "phone id in TV pair hello")
            val locked = guard.lockedForMs()
            if (locked > 0) { handshakeError(ErrorCodes.PAIR_LOCKED, CloseCodes.PAIR_LOCKED, mapOf("retry" to (locked + 999) / 1000)); return }
            pairing = true
            pkT = p["pk"] as String
            val secret = random(32)
            sk = secret
            pkP = Crypto.hex(X25519.publicKey(secret))
            h0 = PairMath.h0(tvId, phoneId, pkT, pkP, nT, nP)
            link?.send(Wire.handshake("hello", linkedMapOf("v" to Limits.VERSION, "mode" to "pair", "tv" to tvId,
                "phone" to phoneId, "name" to phoneName, "pk" to pkP, "n" to nP)))
            phase = Phase.WAIT_CODE
            startedAt = clock.now()
            listener.onPhase(phase, tvName)
        } else {
            val known = store.get(tvId)
            if (known == null || p["phone"] != phoneId) { handshakeError(ErrorCodes.UNKNOWN_PAIRING, CloseCodes.UNKNOWN_PAIRING); return }
            token = known.token.copyOf()
            link?.send(Wire.handshake("hello", linkedMapOf("v" to Limits.VERSION, "mode" to "resume", "tv" to tvId,
                "phone" to phoneId, "name" to phoneName, "n" to nP)))
            phase = Phase.WAIT_AUTH
            lastStepAt = clock.now()
            listener.onPhase(phase, tvName)
        }
    }

    enum class CodeResult { OK, BAD_FORMAT, REUSED, LOCKED, NOT_WAITING }

    /** The user typed the 6-digit code shown on the TV. */
    @Synchronized fun submitCode(input: String): CodeResult {
        val c = input.trim()
        if (!Check.code(c)) return CodeResult.BAD_FORMAT
        if (phase != Phase.WAIT_CODE || link == null) return CodeResult.NOT_WAITING
        if (guard.lockedForMs() > 0) return CodeResult.LOCKED
        if (guard.codeRefused(c)) return CodeResult.REUSED
        code = c
        round = 0
        phase = Phase.PAIRING
        lastStepAt = clock.now()
        listener.onPhase(phase, tvName)
        try {
            sendCommit(0)
        } catch (e: Exception) {
            // The transport failed under us (peer gone): the attempt ends like a dropped connection.
            closeWith(CloseCodes.INTERNAL, "send failed")
            return CodeResult.NOT_WAITING
        }
        return CodeResult.OK
    }

    private fun sendCommit(i: Int) {
        val r = Crypto.hex(random(16))
        rP[i] = r
        link?.send(Wire.handshake("pc", linkedMapOf("i" to i.toLong(), "c" to PairMath.commit(Dir.PHONE, i, code[i], h0, r))))
    }

    private fun onProof(p: Map<String, Any?>) {
        if (phase != Phase.PAIRING) throw ProtocolException(CloseCodes.BAD_MESSAGE, "unexpected pt")
        val i = (p["i"] as Long).toInt()
        if (i != round) throw ProtocolException(CloseCodes.BAD_MESSAGE, "pt out of order")
        val expect = PairMath.commit(Dir.TV, i, code[i], h0, p["r"] as String)
        if (!Crypto.safeEquals(expect, p["c"] as String)) {
            listener.onPairFailed(ErrorCodes.PAIR_FAILED)
            handshakeError(ErrorCodes.PAIR_FAILED, CloseCodes.PAIR_FAILED)
            return
        }
        lastStepAt = clock.now()
        link?.send(Wire.handshake("pr", linkedMapOf("i" to i.toLong(), "r" to rP[i])))
        if (i + 1 < Limits.CODE_DIGITS) {
            round = i + 1
            sendCommit(round)
        } else {
            val ss = try { X25519.shared(sk!!, Crypto.unhex(pkT)) } catch (e: IllegalArgumentException) {
                listener.onPairFailed(ErrorCodes.PAIR_FAILED)
                handshakeError(ErrorCodes.PAIR_FAILED, CloseCodes.PAIR_FAILED); return
            }
            token = PairMath.token(ss, h0, code)
            ss.fill(0)
            sk?.fill(0); sk = null
            phase = Phase.WAIT_AUTH
        }
    }

    private fun onAuthenticated(e: Envelope) {
        val tok = token ?: throw ProtocolException(CloseCodes.BAD_MESSAGE, "not authenticated")
        if (phase != Phase.WAIT_AUTH && phase != Phase.ACTIVE) throw ProtocolException(CloseCodes.BAD_MESSAGE, "unexpected ${e.t}")
        if (!Wire.verify(tok, sid, Dir.TV, e)) {
            if (pairing && phase == Phase.WAIT_AUTH) {
                listener.onPairFailed(ErrorCodes.PAIR_FAILED)
                handshakeError(ErrorCodes.PAIR_FAILED, CloseCodes.PAIR_FAILED); return
            }
            if (phase == Phase.WAIT_AUTH) { listener.onPairFailed(ErrorCodes.UNKNOWN_PAIRING); throw ProtocolException(CloseCodes.UNKNOWN_PAIRING, "bad auth") }
            throw ProtocolException(CloseCodes.BAD_MAC, "bad MAC")
        }
        counters.accept(e.c)
        if (phase == Phase.WAIT_AUTH) {
            if (e.t != "auth" || Schema.op(Dir.TV, "auth", e.payload) != null) throw ProtocolException(CloseCodes.BAD_MESSAGE, "expected auth")
            sendAuth("auth", emptyMap())
            val now = clock.now()
            val prev = store.get(tvId)
            val saved = PairedTv(tvId, tvName, tok.copyOf(), if (pairing || prev == null) now else prev.pairedAt, now)
            store.put(saved)
            if (pairing) { guard.success(); listener.onPaired(saved) }
            pairing = false
            code = ""
            phase = Phase.ACTIVE
            listener.onPhase(phase, tvName)
            return
        }
        if (e.t == "auth") throw ProtocolException(CloseCodes.BAD_MESSAGE, "second auth")
        if (!inbound.take(e.t)) {
            if (inbound.abusive) throw ProtocolException(CloseCodes.RATE_ABUSE, "rate")
            return
        }
        val bad = Schema.op(Dir.TV, e.t, e.payload)
        if (bad != null) return // unknown or malformed TV messages are dropped (forward compatible)
        val p = e.payload
        when (e.t) {
            "hb" -> sendAuth("hb", emptyMap())
            "state" -> {
                tvField = p["field"] as String
                listener.onState(TvState(p["screen"] as String, tvField, p["playing"] as String, p["kids"] as Boolean))
            }
            "results" -> listener.onResults(Results(p["q"] as String, (p["items"] as List<*>).map {
                val m = it as Map<*, *>
                ResultItem(m["id"] as String, m["k"] as String, m["title"] as String, (m["y"] as Long?)?.toInt())
            }))
            "res" -> listener.onResult(p["to"] as Long, p["ok"] as Boolean, p["code"] as String?)
        }
    }

    private fun sendAuth(t: String, payload: Map<String, Any?>): Long {
        val c = counters.next()
        link?.send(Wire.authenticated(token!!, sid, Dir.PHONE, c, t, payload))
        return c
    }

    /** Sends one operation; returns its counter (the `to` of the TV's `res`), or null if not sent. */
    @Synchronized fun op(t: String, payload: Map<String, Any?>): Long? {
        if (phase != Phase.ACTIVE || link == null) return null
        // The link is signed, not encrypted: secret text (a password or subscription field on the TV, which
        // the TV reports as field "password") is refused here, before it can cross the Wi-Fi in clear. The TV
        // refuses it again defensively (res secret_blocked) in case this state is stale.
        if (t == "text" && tvField == "password") return null
        if (t == "auth" || Schema.op(Dir.PHONE, t, payload) != null) return null
        if (!outbound.take(t)) return null
        return try { sendAuth(t, payload) } catch (e: ProtocolException) { fail(e); null } catch (e: Exception) {
            // Never let a transport failure escape to the caller's thread (on Android an uncaught exception on
            // a background executor kills the app). The connection is ended; the reader reports it too.
            closeWith(CloseCodes.INTERNAL, "send failed")
            null
        }
    }

    fun key(k: String) = op("key", mapOf("k" to k))
    fun text(s: String, submit: Boolean) = op("text", linkedMapOf("s" to s, "submit" to submit))
    fun search(q: String) = op("search", mapOf("q" to q.trim()))
    fun play(id: String) = op("play", mapOf("id" to id))
    fun fav(id: String, on: Boolean) = op("fav", linkedMapOf("id" to id, "on" to on))
    fun myList(id: String, on: Boolean) = op("mylist", linkedMapOf("id" to id, "on" to on))
    fun requestState() = op("get", emptyMap())

    /** Phone forgets a TV: drops the token; an open session with that TV is closed (4003). */
    @Synchronized fun forget(id: String) {
        store.remove(id)
        if (link != null && tvId == id) closeWith(CloseCodes.UNKNOWN_PAIRING, "forgotten")
    }
}
