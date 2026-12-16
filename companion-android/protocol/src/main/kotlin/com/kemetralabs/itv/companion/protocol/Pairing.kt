package com.kemetralabs.itv.companion.protocol

/**
 * Pairing and session derivations (docs/COMPANION-PROTOCOL.md "Pairing"). Every input is a lowercase hex
 * string or ASCII text, joined with "|" and hashed as UTF-8, so the ES5 TV side can reproduce it exactly.
 */
object PairMath {
    /** Transcript hash of the pairing hellos (64 hex). */
    fun h0(tvId: String, phoneId: String, pkT: String, pkP: String, nT: String, nP: String): String =
        Crypto.sha256Hex("itv-pair-v1|$tvId|$phoneId|$pkT|$pkP|$nT|$nP")

    /** Session id from both hello nonces (32 hex). */
    fun sid(nT: String, nP: String): String = Crypto.sha256Hex("itv-sid-v1|$nT|$nP").substring(0, 32)

    /** Commitment to digit [digit] of the code in round [i], keyed by the 16-byte random [rHex]. */
    fun commit(side: Dir, i: Int, digit: Char, h0: String, rHex: String): String =
        Crypto.hmacHex(Crypto.unhex(rHex), "itv-pair-v1|commit|${side.tag}|$i|$digit|$h0")

    /** The per-phone 256-bit token both sides store after pairing. */
    fun token(sharedSecret: ByteArray, h0: String, code: String): ByteArray =
        Crypto.hmac(sharedSecret, Crypto.utf8("itv-pair-v1|token|$h0|$code"))
}

/** A TV this phone is paired with. The token never leaves the phone except as HMACs. */
class PairedTv(val tvId: String, val name: String, val token: ByteArray, val pairedAt: Long, val lastSeen: Long) {
    override fun toString(): String = "PairedTv(tvId=$tvId, name=$name, token=<redacted>)"
}

/** Persistence for the phone's pairings (SharedPreferences in the app, a file in the bridge, memory in tests). */
interface PairStore {
    fun all(): List<PairedTv>
    fun get(tvId: String): PairedTv? = all().firstOrNull { it.tvId == tvId }
    fun put(tv: PairedTv)
    fun remove(tvId: String)
}

class MemoryPairStore : PairStore {
    private val map = LinkedHashMap<String, PairedTv>()
    @Synchronized override fun all(): List<PairedTv> = map.values.toList()
    @Synchronized override fun put(tv: PairedTv) { map[tv.tvId] = tv }
    @Synchronized override fun remove(tvId: String) { map.remove(tvId) }
}

/**
 * Pairing attempts on one side: 5 failures lock pairing for 60 s; a code that failed is refused again for
 * 10 minutes (on the phone, where the user types it). The TV keeps the same counters persisted (the ES5 side).
 */
class PairGuard(private val clock: Clock, private val tries: Int = Limits.PAIR_TRIES, private val lockMs: Long = Limits.PAIR_LOCK_MS) {
    private var fails = 0
    private var lockedUntil = 0L
    private val failedCodes = HashMap<String, Long>()

    fun lockedForMs(): Long = maxOf(0L, lockedUntil - clock.now())

    fun fail(code: String?) {
        val now = clock.now()
        if (code != null) failedCodes[Crypto.sha256Hex("code|$code")] = now
        fails++
        if (fails >= tries) { fails = 0; lockedUntil = now + lockMs }
    }

    fun success() { fails = 0 }

    fun codeRefused(code: String): Boolean {
        val now = clock.now()
        failedCodes.entries.removeAll { now - it.value > Limits.FAILED_CODE_MEMORY_MS }
        return failedCodes.containsKey(Crypto.sha256Hex("code|$code"))
    }
}
