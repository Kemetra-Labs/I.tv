package com.kemetralabs.itv.companion.protocol

import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** Hex, SHA-256, HMAC-SHA256 and randomness from the JDK (also present on Android API 26+). */
object Crypto {
    private val HEX = "0123456789abcdef".toCharArray()
    private val rng: SecureRandom by lazy { SecureRandom() }

    fun hex(b: ByteArray): String {
        val out = CharArray(b.size * 2)
        for (i in b.indices) {
            val v = b[i].toInt() and 0xff
            out[2 * i] = HEX[v ushr 4]
            out[2 * i + 1] = HEX[v and 15]
        }
        return String(out)
    }

    /** Lowercase hex only; anything else throws IllegalArgumentException. */
    fun unhex(s: String): ByteArray {
        require(s.length % 2 == 0) { "odd hex length" }
        val out = ByteArray(s.length / 2)
        for (i in out.indices) {
            val hi = nibble(s[2 * i]); val lo = nibble(s[2 * i + 1])
            out[i] = ((hi shl 4) or lo).toByte()
        }
        return out
    }

    private fun nibble(c: Char): Int = when (c) {
        in '0'..'9' -> c - '0'
        in 'a'..'f' -> c - 'a' + 10
        else -> throw IllegalArgumentException("not lowercase hex")
    }

    fun isHex(s: String?, chars: Int): Boolean =
        s != null && s.length == chars && s.all { it in '0'..'9' || it in 'a'..'f' }

    fun utf8(s: String): ByteArray = s.toByteArray(Charsets.UTF_8)

    fun sha256(data: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(data)

    fun sha256Hex(s: String): String = hex(sha256(utf8(s)))

    fun hmac(key: ByteArray, msg: ByteArray): ByteArray {
        // HMAC with an empty key is valid in RFC 2104 but SecretKeySpec refuses it; the protocol never uses one.
        require(key.isNotEmpty()) { "empty HMAC key" }
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(msg)
    }

    fun hmacHex(key: ByteArray, msg: String): String = hex(hmac(key, utf8(msg)))

    fun random(n: Int): ByteArray = ByteArray(n).also { rng.nextBytes(it) }

    fun randomHex(bytes: Int): String = hex(random(bytes))

    /** Uniform 6-digit code "000000".."999999" (rejection sampling, no modulo bias). */
    fun randomCode(): String {
        while (true) {
            val b = random(3)
            val v = ((b[0].toInt() and 0xff) shl 16) or ((b[1].toInt() and 0xff) shl 8) or (b[2].toInt() and 0xff)
            if (v < 16_000_000) return (v % 1_000_000).toString().padStart(6, '0')
        }
    }

    /** Constant-time comparison of two strings of equal length (MAC hex). */
    fun safeEquals(a: String, b: String): Boolean {
        if (a.length != b.length) return false
        var d = 0
        for (i in a.indices) d = d or (a[i].code xor b[i].code)
        return d == 0
    }

    fun safeEquals(a: ByteArray, b: ByteArray): Boolean = MessageDigest.isEqual(a, b)
}
