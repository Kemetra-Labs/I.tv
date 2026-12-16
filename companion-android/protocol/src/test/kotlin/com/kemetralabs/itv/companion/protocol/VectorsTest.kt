package com.kemetralabs.itv.companion.protocol

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * Shared test vectors (docs/COMPANION-PROTOCOL-VECTORS.json). The ES5 TV side is tested against the same file.
 *
 * - [build] computes every vector from fixed inputs with this module's code.
 * - [fileMatchesThisImplementation] fails if the committed file and the code disagree.
 * - [phoneEngineProducesTheVectorTranscript] drives a real [PhoneEngine] (with the vector's "random" bytes
 *   injected) through the TV messages of the vector and checks that every phone message is byte-identical.
 *
 * Regenerate (only after a deliberate protocol change, together with the document and the TV side):
 *   gradle :protocol:test --tests '*VectorsTest*' -Pitv.writeVectors=true
 */
class VectorsTest {
    private val file = File(System.getProperty("itv.vectors") ?: "../../docs/COMPANION-PROTOCOL-VECTORS.json")

    companion object {
        const val TV_ID = "00112233445566778899aabbccddeeff"
        const val PHONE_ID = "ffeeddccbbaa99887766554433221100"
        // RFC 7748 section 6.1 private keys (Alice = TV, Bob = phone), so the public keys are checkable there.
        const val SK_T = "77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"
        const val SK_P = "5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb"
        const val N_T = "a0a1a2a3a4a5a6a7a8a9aaabacadaeaf"
        const val N_P = "b0b1b2b3b4b5b6b7b8b9babbbcbdbebf"
        const val CODE = "493027"
        const val TV_NAME = "Living room TV"
        const val PHONE_NAME = "Pixel 8"
        fun rT(i: Int) = "c$i".repeat(16)
        fun rP(i: Int) = "d$i".repeat(16)
        const val RESUME_N_T = "1111111111111111aaaaaaaaaaaaaaaa"
        const val RESUME_N_P = "2222222222222222bbbbbbbbbbbbbbbb"
        const val HMAC_TOKEN = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
        const val HMAC_SID = "0123456789abcdef0123456789abcdef"

        private fun hmacCase(dir: Dir, c: Long, t: String, payload: Map<String, Any?>): Map<String, Any?> {
            val token = Crypto.unhex(HMAC_TOKEN)
            val p = Json.write(payload)
            return linkedMapOf("token" to HMAC_TOKEN, "sid" to HMAC_SID, "dir" to dir.tag, "c" to c, "t" to t, "p" to p,
                "macInput" to Wire.macInput(HMAC_SID, dir, c, t, p), "mac" to Wire.mac(token, HMAC_SID, dir, c, t, p),
                "wire" to Wire.authenticated(token, HMAC_SID, dir, c, t, payload))
        }

        private fun msg(from: Dir, text: String) = linkedMapOf<String, Any?>("from" to from.tag, "text" to text)

        /** Every vector, computed from the fixed inputs above. */
        fun build(): Map<String, Any?> {
            val out = LinkedHashMap<String, Any?>()
            out["about"] = "Zezo T.V companion protocol v1 test vectors. See docs/COMPANION-PROTOCOL.md section 'Test vectors'. Hex is lowercase; strings are compared exactly."
            out["version"] = Limits.VERSION

            out["sha256"] = listOf(linkedMapOf("in" to "abc", "out" to Crypto.sha256Hex("abc")),
                linkedMapOf("in" to "مرحبا", "out" to Crypto.sha256Hex("مرحبا")))

            out["hmac"] = listOf(
                hmacCase(Dir.PHONE, 2, "key", linkedMapOf("k" to "OK")),
                hmacCase(Dir.PHONE, 7, "text", linkedMapOf("s" to "مرحبا \"world\" \\ 1/2", "submit" to true)),
                hmacCase(Dir.TV, 1, "auth", emptyMap()),
                hmacCase(Dir.TV, 3, "res", linkedMapOf("to" to 2L, "ok" to false, "code" to "kids_blocked")),
            )

            // Pairing with fixed inputs.
            val skT = Crypto.unhex(SK_T); val skP = Crypto.unhex(SK_P)
            val pkT = Crypto.hex(X25519.publicKey(skT)); val pkP = Crypto.hex(X25519.publicKey(skP))
            val h0 = PairMath.h0(TV_ID, PHONE_ID, pkT, pkP, N_T, N_P)
            val sid = PairMath.sid(N_T, N_P)
            val shared = X25519.shared(skT, Crypto.unhex(pkP))
            check(shared.contentEquals(X25519.shared(skP, Crypto.unhex(pkT))))
            val token = PairMath.token(shared, h0, CODE)
            val commitsT = (0 until 6).map { PairMath.commit(Dir.TV, it, CODE[it], h0, rT(it)) }
            val commitsP = (0 until 6).map { PairMath.commit(Dir.PHONE, it, CODE[it], h0, rP(it)) }
            val msgs = ArrayList<Map<String, Any?>>()
            msgs += msg(Dir.TV, Wire.handshake("hello", linkedMapOf("v" to 1L, "mode" to "pair", "tv" to TV_ID, "name" to TV_NAME, "pk" to pkT, "n" to N_T)))
            msgs += msg(Dir.PHONE, Wire.handshake("hello", linkedMapOf("v" to 1L, "mode" to "pair", "tv" to TV_ID, "phone" to PHONE_ID, "name" to PHONE_NAME, "pk" to pkP, "n" to N_P)))
            for (i in 0 until 6) {
                msgs += msg(Dir.PHONE, Wire.handshake("pc", linkedMapOf("i" to i.toLong(), "c" to commitsP[i])))
                msgs += msg(Dir.TV, Wire.handshake("pt", linkedMapOf("i" to i.toLong(), "c" to commitsT[i], "r" to rT(i))))
                msgs += msg(Dir.PHONE, Wire.handshake("pr", linkedMapOf("i" to i.toLong(), "r" to rP(i))))
            }
            msgs += msg(Dir.TV, Wire.authenticated(token, sid, Dir.TV, 1, "auth", emptyMap()))
            msgs += msg(Dir.PHONE, Wire.authenticated(token, sid, Dir.PHONE, 1, "auth", emptyMap()))
            msgs += msg(Dir.TV, Wire.authenticated(token, sid, Dir.TV, 2, "state", linkedMapOf("screen" to "home", "field" to "none", "playing" to "", "kids" to false)))
            msgs += msg(Dir.PHONE, Wire.authenticated(token, sid, Dir.PHONE, 2, "key", linkedMapOf("k" to "OK")))
            msgs += msg(Dir.TV, Wire.authenticated(token, sid, Dir.TV, 3, "res", linkedMapOf("to" to 2L, "ok" to true)))
            out["pairing"] = linkedMapOf(
                "inputs" to linkedMapOf("tvId" to TV_ID, "phoneId" to PHONE_ID, "tvName" to TV_NAME, "phoneName" to PHONE_NAME,
                    "skT" to SK_T, "skP" to SK_P, "nT" to N_T, "nP" to N_P, "code" to CODE,
                    "rT" to (0 until 6).map { rT(it) }, "rP" to (0 until 6).map { rP(it) }),
                "pkT" to pkT, "pkP" to pkP,
                "h0Input" to "itv-pair-v1|$TV_ID|$PHONE_ID|$pkT|$pkP|$N_T|$N_P",
                "h0" to h0, "sid" to sid,
                "commitInputT0" to "itv-pair-v1|commit|T|0|${CODE[0]}|$h0",
                "commitsT" to commitsT, "commitsP" to commitsP,
                "shared" to Crypto.hex(shared),
                "tokenInput" to "itv-pair-v1|token|$h0|$CODE",
                "token" to Crypto.hex(token),
                "messages" to msgs,
            )

            // Resume with the token from the pairing above and fresh nonces.
            val rsid = PairMath.sid(RESUME_N_T, RESUME_N_P)
            out["resume"] = linkedMapOf(
                "inputs" to linkedMapOf("token" to Crypto.hex(token), "nT" to RESUME_N_T, "nP" to RESUME_N_P),
                "sid" to rsid,
                "messages" to listOf(
                    msg(Dir.TV, Wire.handshake("hello", linkedMapOf("v" to 1L, "mode" to "resume", "tv" to TV_ID, "phone" to PHONE_ID, "name" to TV_NAME, "n" to RESUME_N_T))),
                    msg(Dir.PHONE, Wire.handshake("hello", linkedMapOf("v" to 1L, "mode" to "resume", "tv" to TV_ID, "phone" to PHONE_ID, "name" to PHONE_NAME, "n" to RESUME_N_P))),
                    msg(Dir.TV, Wire.authenticated(token, rsid, Dir.TV, 1, "auth", emptyMap())),
                    msg(Dir.PHONE, Wire.authenticated(token, rsid, Dir.PHONE, 1, "auth", emptyMap())),
                    // Protocol 5.2: the TV sends its state right after authentication, on resume as on pairing.
                    msg(Dir.TV, Wire.authenticated(token, rsid, Dir.TV, 2, "state", linkedMapOf("screen" to "home", "field" to "none", "playing" to "", "kids" to false))),
                    msg(Dir.PHONE, Wire.authenticated(token, rsid, Dir.PHONE, 2, "search", linkedMapOf("q" to "news"))),
                    msg(Dir.TV, Wire.authenticated(token, rsid, Dir.TV, 3, "res", linkedMapOf("to" to 2L, "ok" to true))),
                    msg(Dir.TV, Wire.authenticated(token, rsid, Dir.TV, 4, "results", linkedMapOf("q" to "news",
                        "items" to listOf(linkedMapOf("id" to "s1:live:101", "k" to "live", "title" to "News 24"),
                            linkedMapOf("id" to "s1:movie:7", "k" to "movie", "title" to "Breaking News", "y" to 2019L))))),
                ),
            )

            // Messages a receiver must refuse, with the close code (receiver = the side named in "to").
            val good = Wire.authenticated(token, rsid, Dir.PHONE, 3, "key", linkedMapOf("k" to "UP"))
            out["reject"] = listOf(
                linkedMapOf("why" to "not JSON", "text" to "hello", "close" to CloseCodes.BAD_MESSAGE.toLong()),
                linkedMapOf("why" to "unknown envelope key", "text" to "{\"t\":\"hello\",\"c\":0,\"p\":\"{}\",\"x\":1}", "close" to CloseCodes.BAD_MESSAGE.toLong()),
                linkedMapOf("why" to "duplicate key", "text" to "{\"t\":\"hello\",\"t\":\"pc\",\"c\":0,\"p\":\"{}\"}", "close" to CloseCodes.BAD_MESSAGE.toLong()),
                linkedMapOf("why" to "payload is an object, not a string", "text" to "{\"t\":\"hello\",\"c\":0,\"p\":{}}", "close" to CloseCodes.BAD_MESSAGE.toLong()),
                linkedMapOf("why" to "handshake type with a MAC", "text" to "{\"t\":\"hello\",\"c\":0,\"p\":\"{}\",\"m\":\"${"0".repeat(64)}\"}", "close" to CloseCodes.BAD_MESSAGE.toLong()),
                linkedMapOf("why" to "operation without a counter", "text" to "{\"t\":\"key\",\"c\":0,\"p\":\"{\\\"k\\\":\\\"OK\\\"}\"}", "close" to CloseCodes.BAD_MESSAGE.toLong()),
                linkedMapOf("why" to "uppercase MAC hex", "text" to good.replace(Regex("\"m\":\"([0-9a-f]+)\"")) { "\"m\":\"" + it.groupValues[1].uppercase() + "\"" }, "close" to CloseCodes.BAD_MESSAGE.toLong()),
                linkedMapOf("why" to "counter above 1e9", "text" to "{\"t\":\"key\",\"c\":1000000001,\"p\":\"{}\",\"m\":\"${"0".repeat(64)}\"}", "close" to CloseCodes.BAD_COUNTER.toLong()),
                linkedMapOf("why" to "fractional counter", "text" to "{\"t\":\"key\",\"c\":1.5,\"p\":\"{}\",\"m\":\"${"0".repeat(64)}\"}", "close" to CloseCodes.BAD_MESSAGE.toLong()),
                linkedMapOf("why" to "payload nested too deep", "text" to Json.write(linkedMapOf("t" to "hello", "c" to 0L, "p" to "{\"a\":[[[[[[1]]]]]]}")), "close" to CloseCodes.BAD_MESSAGE.toLong()),
            )
            out["badMac"] = linkedMapOf("why" to "valid envelope, last MAC digit changed; the TV (resume session above, after the phone's counter 2) must close 4001",
                "text" to good.replace(Regex("(\"m\":\"[0-9a-f]{63})([0-9a-f])\"")) { it.groupValues[1] + (if (it.groupValues[2] == "0") "1" else "0") + "\"" },
                "close" to CloseCodes.BAD_MAC.toLong())
            return out
        }

        /** Two-space indented JSON, keys in insertion order (the writer itself is compact). */
        fun pretty(v: Any?, indent: String = ""): String = when (v) {
            is Map<*, *> -> if (v.isEmpty()) "{}" else v.entries.joinToString(",\n", "{\n", "\n$indent}") { (k, x) ->
                "$indent  " + Json.write(k as String) + ": " + pretty(x, "$indent  ")
            }
            is List<*> -> if (v.isEmpty()) "[]" else if (v.all { it !is Map<*, *> && it !is List<*> }) v.joinToString(", ", "[", "]") { Json.write(it) }
                else v.joinToString(",\n", "[\n", "\n$indent]") { "$indent  " + pretty(it, "$indent  ") }
            else -> Json.write(v)
        }
    }

    @Test fun fileMatchesThisImplementation() {
        val built = build()
        if (System.getProperty("itv.writeVectors") == "true") {
            file.writeText(pretty(built) + "\n", Charsets.UTF_8)
            println("Wrote ${file.canonicalPath}")
        }
        assertTrue(file.isFile, "missing ${file.path}")
        val parsed = Json.parse(file.readText(Charsets.UTF_8), maxDepth = 8, maxChars = 1_000_000)
        assertEquals(Json.write(built), Json.write(parsed), "docs/COMPANION-PROTOCOL-VECTORS.json is out of date")
    }

    @Test fun rfc7748PublicKeys() {
        @Suppress("UNCHECKED_CAST") val p = build()["pairing"] as Map<String, Any?>
        assertEquals("8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a", p["pkT"])
        assertEquals("de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f", p["pkP"])
        assertEquals("4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742", p["shared"])
    }

    @Test fun hmacVectorsVerify() {
        @Suppress("UNCHECKED_CAST") val list = build()["hmac"] as List<Map<String, Any?>>
        for (v in list) {
            val e = Wire.decode(v["wire"] as String)
            val dir = if (v["dir"] == "P") Dir.PHONE else Dir.TV
            assertTrue(Wire.verify(Crypto.unhex(HMAC_TOKEN), HMAC_SID, dir, e))
            assertEquals(v["mac"], Crypto.hmacHex(Crypto.unhex(HMAC_TOKEN), v["macInput"] as String))
            // The other direction's tag never verifies (no reflection).
            assertTrue(!Wire.verify(Crypto.unhex(HMAC_TOKEN), HMAC_SID, if (dir == Dir.TV) Dir.PHONE else Dir.TV, e))
        }
    }

    @Test fun rejectVectors() {
        @Suppress("UNCHECKED_CAST") val list = build()["reject"] as List<Map<String, Any?>>
        for (v in list) {
            try {
                Wire.decode(v["text"] as String)
                fail("accepted: ${v["why"]}")
            } catch (e: ProtocolException) {
                assertEquals((v["close"] as Long).toInt(), e.close, v["why"] as String)
            }
        }
        @Suppress("UNCHECKED_CAST") val bad = build()["badMac"] as Map<String, Any?>
        @Suppress("UNCHECKED_CAST") val token = Crypto.unhex(((build()["pairing"] as Map<String, Any?>)["token"]) as String)
        val e = Wire.decode(bad["text"] as String)
        assertTrue(!Wire.verify(token, PairMath.sid(RESUME_N_T, RESUME_N_P), Dir.PHONE, e))
    }

    /** Replays a vector transcript through a real PhoneEngine and compares every phone message byte for byte. */
    private fun replay(messages: List<Map<String, Any?>>, random: ArrayDeque<ByteArray>, store: PairStore, code: String?,
                       afterAuth: (PhoneEngine) -> Unit = {}): Pair<PhoneEngine, RecLink> {
        val clock = FakeClock()
        val e = PhoneEngine(PHONE_ID, PHONE_NAME, store, RecListener(), clock, PairGuard(clock)) { n ->
            val b = random.removeFirst(); check(b.size == n) { "random($n) but vector has ${b.size}" }; b
        }
        val link = RecLink()
        e.attach(link)
        var codeSent = false
        var authSeen = 0
        var hooked = false
        for (m in messages) {
            val text = m["text"] as String
            if (m["from"] == "T") {
                e.onText(link, text)
                assertEquals(null, link.closedWith, "phone closed after: $text")
                if (code != null && !codeSent && e.phase == PhoneEngine.Phase.WAIT_CODE) {
                    assertEquals(PhoneEngine.CodeResult.OK, e.submitCode(code)); codeSent = true
                }
            } else {
                if (Wire.decode(text).t == "auth") authSeen++
                if (!hooked && link.sent.isEmpty() && authSeen == 1 && e.phase == PhoneEngine.Phase.ACTIVE) { hooked = true; afterAuth(e) }
                assertTrue(link.sent.isNotEmpty(), "phone did not send: $text")
                assertEquals(text, link.sent.removeAt(0))
            }
        }
        assertTrue(link.sent.isEmpty(), "unexpected extra phone messages: ${link.sent}")
        return e to link
    }

    @Test fun phoneEngineProducesTheVectorTranscript() {
        @Suppress("UNCHECKED_CAST") val p = build()["pairing"] as Map<String, Any?>
        @Suppress("UNCHECKED_CAST") val msgs = p["messages"] as List<Map<String, Any?>>
        val rnd = ArrayDeque<ByteArray>().apply {
            add(Crypto.unhex(N_P)); add(Crypto.unhex(SK_P)); for (i in 0 until 6) add(Crypto.unhex(rP(i)))
        }
        val store = MemoryPairStore()
        var keySent = false
        val (e, _) = replay(msgs, rnd, store, CODE) { eng -> eng.key("OK"); keySent = true }
        assertTrue(keySent)
        assertEquals(PhoneEngine.Phase.ACTIVE, e.phase)
        assertEquals(p["token"], Crypto.hex(assertNotNull(store.get(TV_ID)).token))

        @Suppress("UNCHECKED_CAST") val r = build()["resume"] as Map<String, Any?>
        @Suppress("UNCHECKED_CAST") val rm = r["messages"] as List<Map<String, Any?>>
        val (e2, _) = replay(rm, ArrayDeque(listOf(Crypto.unhex(RESUME_N_P))), store, null) { eng -> eng.search("news") }
        assertEquals(PhoneEngine.Phase.ACTIVE, e2.phase)
    }
}
