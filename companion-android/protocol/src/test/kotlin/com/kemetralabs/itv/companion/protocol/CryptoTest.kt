package com.kemetralabs.itv.companion.protocol

import java.math.BigInteger
import java.security.KeyFactory
import java.security.spec.NamedParameterSpec
import java.security.spec.XECPrivateKeySpec
import java.security.spec.XECPublicKeySpec
import javax.crypto.KeyAgreement
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class CryptoTest {
    @Test fun hmacRfc4231Case2() {
        // RFC 4231 test case 2: key "Jefe", data "what do ya want for nothing?"
        assertEquals("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
            Crypto.hmacHex("Jefe".toByteArray(), "what do ya want for nothing?"))
    }

    @Test fun sha256Abc() {
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", Crypto.sha256Hex("abc"))
    }

    @Test fun hexRoundTripAndStrictness() {
        val b = ByteArray(256) { it.toByte() }
        assertContentEquals(b, Crypto.unhex(Crypto.hex(b)))
        assertFailsWith<IllegalArgumentException> { Crypto.unhex("ABCD") }
        assertFailsWith<IllegalArgumentException> { Crypto.unhex("abc") }
        assertFailsWith<IllegalArgumentException> { Crypto.unhex("zz") }
        assertTrue(Crypto.isHex("00ff", 4)); assertFalse(Crypto.isHex("00FF", 4)); assertFalse(Crypto.isHex("00f", 4))
    }

    @Test fun codesAreSixDigitsAndSpread() {
        val seen = HashSet<Char>()
        repeat(2000) {
            val c = Crypto.randomCode()
            assertTrue(Check.code(c), c)
            seen.add(c[0])
        }
        assertEquals(10, seen.size)
    }

    @Test fun safeEquals() {
        assertTrue(Crypto.safeEquals("abc", "abc")); assertFalse(Crypto.safeEquals("abc", "abd")); assertFalse(Crypto.safeEquals("ab", "abc"))
    }
}

class X25519Test {
    private fun h(s: String) = Crypto.unhex(s)

    @Test fun rfc7748ScalarMultVectors() {
        assertEquals("c3da55379de9c6908e94ea4df28d084f32eccf03491c71f754b4075577a28552", Crypto.hex(X25519.scalarMult(
            h("a546e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449ac4"),
            h("e6db6867583030db3594c1a424b15f7c726624ec26b3353b10a903a6d0ab1c4c"))))
        // Cross-checked with Node 22 crypto.diffieHellman (OpenSSL).
        assertEquals("95cbde9476e8907d7aade45cb4b873f88b595a68799fa152e6f8f7647aac7957", Crypto.hex(X25519.scalarMult(
            h("4b66e9d4d1b4673c5ad22691957d6af5c11b6421e0ea01d42ca4169e7918ba0d"),
            h("e5210f12786811d3f4b7959d0538ae2c31dbe7106fc03c3efc4cd549c715a493"))))
    }

    @Test fun rfc7748DiffieHellman() {
        val a = h("77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a")
        val b = h("5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb")
        assertEquals("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a", Crypto.hex(X25519.publicKey(a)))
        assertEquals("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f", Crypto.hex(X25519.publicKey(b)))
        val k = "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"
        assertEquals(k, Crypto.hex(X25519.shared(a, X25519.publicKey(b))))
        assertEquals(k, Crypto.hex(X25519.shared(b, X25519.publicKey(a))))
    }

    @Test fun rfc7748IteratedThousand() {
        var k = h("0900000000000000000000000000000000000000000000000000000000000000")
        var u = k.copyOf()
        repeat(1000) { val r = X25519.scalarMult(k, u); u = k; k = r }
        assertEquals("684cf59ba83309552800ef566f2f4d3c1c3887c49360e3875f2eb94d99532c51", Crypto.hex(k))
    }

    /** Cross-check against the JDK's own X25519 (Java 11+; not available on Android < 13, hence our port). */
    @Test fun matchesJdkXdh() {
        val kf = KeyFactory.getInstance("XDH")
        repeat(40) {
            val a = X25519.newSecret(); val b = X25519.newSecret()
            val pubB = X25519.publicKey(b)
            val ka = KeyAgreement.getInstance("XDH")
            ka.init(kf.generatePrivate(XECPrivateKeySpec(NamedParameterSpec.X25519, a)))
            // JDK wants u as a little-endian BigInteger with the top bit masked.
            val le = pubB.reversedArray(); le[0] = (le[0].toInt() and 0x7f).toByte()
            ka.doPhase(kf.generatePublic(XECPublicKeySpec(NamedParameterSpec.X25519, BigInteger(1, le))), true)
            assertEquals(Crypto.hex(ka.generateSecret()), Crypto.hex(X25519.shared(a, pubB)))
        }
    }

    @Test fun lowOrderPointRejected() {
        assertFailsWith<IllegalArgumentException> { X25519.shared(X25519.newSecret(), ByteArray(32)) }
        val one = ByteArray(32).also { it[0] = 1 }
        assertFailsWith<IllegalArgumentException> { X25519.shared(X25519.newSecret(), one) }
    }

    @Test fun speed() {
        val t0 = System.nanoTime()
        repeat(50) { X25519.publicKey(X25519.newSecret()) }
        val ms = (System.nanoTime() - t0) / 1e6 / 50
        println("X25519 scalar multiplication: %.2f ms each (JVM, this machine)".format(ms))
        assertTrue(ms < 200)
    }
}
