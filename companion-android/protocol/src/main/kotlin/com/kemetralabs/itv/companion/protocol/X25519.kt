package com.kemetralabs.itv.companion.protocol

/**
 * X25519 (RFC 7748) in plain Kotlin: a port of TweetNaCl's crypto_scalarmult (public domain), the same
 * algorithm the ES5 TV side uses, so both sides compute identical results.
 *
 * Why not the JDK/Android provider: javax.crypto "XDH"/"X25519" is only available on Android 13 (API 33)+,
 * and the app supports API 26+. Field elements are 16 limbs of 16 bits held in Longs; no secret-dependent
 * branches or table lookups (the JVM gives no hard constant-time guarantee; for a short-lived ephemeral
 * key on a LAN pairing this is acceptable, see docs/COMPANION-PROTOCOL.md "Security notes").
 * Verified against the RFC 7748 vectors and against the JDK's XDH in the unit tests.
 */
object X25519 {
    private val A121665 = longArrayOf(0xdb41, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)
    private val BASE = ByteArray(32).also { it[0] = 9 }

    fun publicKey(secret: ByteArray): ByteArray = scalarMult(secret, BASE)

    /** Shared secret; throws if it is all zeros (peer sent a low-order point). */
    fun shared(secret: ByteArray, peerPublic: ByteArray): ByteArray {
        val s = scalarMult(secret, peerPublic)
        var acc = 0
        for (b in s) acc = acc or b.toInt()
        require(acc != 0) { "low-order public key" }
        return s
    }

    fun newSecret(): ByteArray = Crypto.random(32)

    fun scalarMult(n: ByteArray, p: ByteArray): ByteArray {
        require(n.size == 32 && p.size == 32) { "X25519 needs 32-byte inputs" }
        val z = ByteArray(32)
        for (i in 0 until 31) z[i] = n[i]
        z[31] = ((n[31].toInt() and 127) or 64).toByte()
        z[0] = (z[0].toInt() and 248).toByte()
        val x = LongArray(16); unpack(x, p)
        val a = LongArray(16); val b = x.copyOf(); val c = LongArray(16); val d = LongArray(16)
        val e = LongArray(16); val f = LongArray(16)
        a[0] = 1; d[0] = 1
        for (i in 254 downTo 0) {
            val r = ((z[i ushr 3].toInt() and 0xff) ushr (i and 7)) and 1
            sel(a, b, r); sel(c, d, r)
            add(e, a, c); sub(a, a, c); add(c, b, d); sub(b, b, d)
            mul(d, e, e); mul(f, a, a)
            mul(a, c, a); mul(c, b, e)
            add(e, a, c); sub(a, a, c)
            mul(b, a, a); sub(c, d, f)
            mul(a, c, A121665)
            add(a, a, d); mul(c, c, a)
            mul(a, d, f); mul(d, b, x)
            mul(b, e, e)
            sel(a, b, r); sel(c, d, r)
        }
        inv(c, c)
        mul(a, a, c)
        val out = ByteArray(32)
        pack(out, a)
        return out
    }

    private fun car(o: LongArray) {
        var c = 1L
        for (i in 0 until 16) {
            val v = o[i] + c + 65535
            c = Math.floorDiv(v, 65536L)
            o[i] = v - c * 65536
        }
        o[0] += c - 1 + 37 * (c - 1)
    }

    private fun sel(p: LongArray, q: LongArray, b: Int) {
        val c = (b - 1).toLong().inv()
        for (i in 0 until 16) {
            val t = c and (p[i] xor q[i])
            p[i] = p[i] xor t
            q[i] = q[i] xor t
        }
    }

    private fun pack(o: ByteArray, n: LongArray) {
        val m = LongArray(16); val t = n.copyOf()
        car(t); car(t); car(t)
        for (j in 0 until 2) {
            m[0] = t[0] - 0xffed
            for (i in 1 until 15) {
                m[i] = t[i] - 0xffff - ((m[i - 1] shr 16) and 1)
                m[i - 1] = m[i - 1] and 0xffff
            }
            m[15] = t[15] - 0x7fff - ((m[14] shr 16) and 1)
            val bit = ((m[15] shr 16) and 1).toInt()
            m[14] = m[14] and 0xffff
            sel(t, m, 1 - bit)
        }
        for (i in 0 until 16) {
            o[2 * i] = (t[i] and 0xff).toByte()
            o[2 * i + 1] = ((t[i] shr 8) and 0xff).toByte()
        }
    }

    private fun unpack(o: LongArray, n: ByteArray) {
        for (i in 0 until 16) o[i] = (n[2 * i].toLong() and 0xff) + ((n[2 * i + 1].toLong() and 0xff) shl 8)
        o[15] = o[15] and 0x7fff
    }

    private fun add(o: LongArray, a: LongArray, b: LongArray) { for (i in 0 until 16) o[i] = a[i] + b[i] }
    private fun sub(o: LongArray, a: LongArray, b: LongArray) { for (i in 0 until 16) o[i] = a[i] - b[i] }

    private fun mul(o: LongArray, a: LongArray, b: LongArray) {
        val t = LongArray(31)
        for (i in 0 until 16) for (j in 0 until 16) t[i + j] += a[i] * b[j]
        for (i in 0 until 15) t[i] += 38 * t[i + 16]
        for (i in 0 until 16) o[i] = t[i]
        car(o); car(o)
    }

    private fun inv(o: LongArray, i: LongArray) {
        val c = i.copyOf()
        for (a in 253 downTo 0) {
            mul(c, c, c)
            if (a != 2 && a != 4) mul(c, c, i)
        }
        for (k in 0 until 16) o[k] = c[k]
    }
}
