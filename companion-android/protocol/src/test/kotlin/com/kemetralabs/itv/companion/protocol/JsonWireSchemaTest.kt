package com.kemetralabs.itv.companion.protocol

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class JsonTest {
    @Test fun parsesValues() {
        val o = Json.parseObject("""{"a":1,"b":-2.5,"c":"xé😀\n","d":[true,false,null],"e":{}}""")
        assertEquals(1L, o["a"]); assertEquals(-2.5, o["b"]); assertEquals("xé😀\n", o["c"])
        assertEquals(listOf(true, false, null), o["d"]); assertEquals(emptyMap<String, Any?>(), o["e"])
    }

    @Test fun rejectsMalformedAndHostile() {
        val bad = listOf(
            """{"a":1,"a":2}""",          // duplicate key
            """{"a":1}x""",               // trailing data
            """{"a":"\u0001"}""".replace("\\u0001", "\u0001"), // raw control character
            """{"a":"\ud800"}""",         // lone high surrogate
            """{"a":"\udc00"}""",         // lone low surrogate
            """{"a":01}""", """{"a":1.}""", """{"a":-}""", """{"a":.5}""", """{"a":1e}""",
            """{"a":NaN}""", """{"a":Infinity}""", """{a:1}""", """{'a':1}""", """{"a":1,}""", """[1,]""",
            """{"a":tru}""", """{"a":"\x"}""", """{"a":"unterminated}""", "", "   ",
            """{"a":1e999}""",
        )
        for (b in bad) assertFailsWith<JsonException>(b) { Json.parse(b) }
        assertFailsWith<JsonException> { Json.parse("[[[[[[[[[1]]]]]]]]]", maxDepth = 8) }
        assertFailsWith<JsonException> { Json.parse("\"" + "a".repeat(100) + "\"", maxChars = 50) }
        assertFailsWith<JsonException> { Json.parseObject("[1]") }
    }

    @Test fun writerMatchesJsonStringify() {
        // JSON.stringify({s:'a"b\\c\n\u0001مرحبا', n:5, b:true, z:null, l:[1]})
        assertEquals("""{"s":"a\"b\\c\n\u0001مرحبا","n":5,"b":true,"z":null,"l":[1]}""",
            Json.write(linkedMapOf("s" to "a\"b\\c\n\u0001مرحبا", "n" to 5L, "b" to true, "z" to null, "l" to listOf(1L))))
        val round = Json.parseObject(Json.write(mapOf("x" to "😀 \t  ")))
        assertEquals("😀 \t  ", round["x"])
    }
}

class WireTest {
    private val token = ByteArray(32) { it.toByte() }
    private val sid = "0123456789abcdef0123456789abcdef"

    @Test fun roundTripAndMac() {
        val text = Wire.authenticated(token, sid, Dir.PHONE, 1, "key", mapOf("k" to "OK"))
        val e = Wire.decode(text)
        assertEquals("key", e.t); assertEquals(1L, e.c); assertEquals("""{"k":"OK"}""", e.p)
        assertTrue(Wire.verify(token, sid, Dir.PHONE, e))
        assertTrue(!Wire.verify(token, sid, Dir.TV, e), "direction is bound")
        assertTrue(!Wire.verify(token, "f" + sid.drop(1), Dir.PHONE, e), "session is bound")
        assertTrue(!Wire.verify(ByteArray(32), sid, Dir.PHONE, e), "token is bound")
    }

    @Test fun tamperingIsDetected() {
        val text = Wire.authenticated(token, sid, Dir.PHONE, 3, "play", mapOf("id" to "a:movie:1"))
        val tampered = listOf(
            text.replace("a:movie:1", "a:movie:2"),
            text.replace("\"c\":3", "\"c\":4"),
            text.replace("\"t\":\"play\"", "\"t\":\"fav\""),
        )
        for (t in tampered) assertTrue(!Wire.verify(token, sid, Dir.PHONE, Wire.decode(t)), t)
    }

    @Test fun strictEnvelope() {
        val m = "0".repeat(64)
        val bad = mapOf(
            """{"t":"key","c":1,"p":"{}","m":"$m","x":1}""" to CloseCodes.BAD_MESSAGE,       // unknown key
            """{"t":"key","c":1,"p":"{}"}""" to CloseCodes.BAD_MESSAGE,                      // no MAC
            """{"t":"hello","c":0,"p":"{}","m":"$m"}""" to CloseCodes.BAD_MESSAGE,          // MAC on handshake
            """{"t":"hello","c":0,"p":"{}","m":null}""" to CloseCodes.BAD_MESSAGE,
            """{"t":"key","c":0,"p":"{}"}""" to CloseCodes.BAD_MESSAGE,                      // op before auth
            """{"t":"hello","c":5,"p":"{}","m":"$m"}""" to CloseCodes.BAD_MESSAGE,          // handshake with counter
            """{"t":"key","c":1,"p":{},"m":"$m"}""" to CloseCodes.BAD_MESSAGE,              // payload not a string
            """{"t":"key","c":1,"p":"[]","m":"$m"}""" to CloseCodes.BAD_MESSAGE,            // payload not an object
            """{"t":"key","c":1,"p":"{","m":"$m"}""" to CloseCodes.BAD_MESSAGE,
            """{"t":"KEY","c":1,"p":"{}","m":"$m"}""" to CloseCodes.BAD_MESSAGE,            // type charset
            """{"t":"key","c":1.0,"p":"{}","m":"$m"}""" to CloseCodes.BAD_MESSAGE,          // float counter
            """{"t":"key","c":"1","p":"{}","m":"$m"}""" to CloseCodes.BAD_MESSAGE,
            """{"t":"key","c":-1,"p":"{}","m":"$m"}""" to CloseCodes.BAD_COUNTER,
            """{"t":"key","c":1000000001,"p":"{}","m":"$m"}""" to CloseCodes.BAD_COUNTER,
            """{"t":"key","c":1,"p":"{}","m":"${m.uppercase()}A"}""" to CloseCodes.BAD_MESSAGE,
            """{"t":"key","c":1,"p":"{}","m":"${"A".repeat(64)}"}""" to CloseCodes.BAD_MESSAGE,
            """[1]""" to CloseCodes.BAD_MESSAGE,
            """not json""" to CloseCodes.BAD_MESSAGE,
            """{"t":"key","c":1,"p":"{\"a\":{\"b\":{\"c\":{\"d\":{\"e\":{\"f\":{\"g\":1}}}}}}}","m":"$m"}""" to CloseCodes.BAD_MESSAGE, // too deep
        )
        for ((text, code) in bad) {
            val e = assertFailsWith<ProtocolException>(text) { Wire.decode(text) }
            assertEquals(code, e.close, text)
        }
        val big = """{"t":"key","c":1,"p":"{\"k\":\"${"A".repeat(15000)}\"}","m":"$m"}"""
        assertEquals(CloseCodes.TOO_BIG, assertFailsWith<ProtocolException> { Wire.decode(big) }.close)
    }

    @Test fun countersRejectReplayGapsAndReorder() {
        val c = Counters()
        c.accept(1); c.accept(2)
        assertEquals(CloseCodes.BAD_COUNTER, assertFailsWith<ProtocolException> { c.accept(2) }.close) // replay
        assertEquals(CloseCodes.BAD_COUNTER, assertFailsWith<ProtocolException> { c.accept(1) }.close) // older
        assertEquals(CloseCodes.BAD_COUNTER, assertFailsWith<ProtocolException> { c.accept(5) }.close) // gap
        c.accept(3)
        assertEquals(1L, c.next()); assertEquals(2L, c.next())
    }
}

class SchemaTest {
    private fun phone(t: String, p: Map<String, Any?>) = Schema.op(Dir.PHONE, t, p)
    private fun tv(t: String, p: Map<String, Any?>) = Schema.op(Dir.TV, t, p)

    @Test fun keysAllowlist() {
        for (k in Keys.ALLOWED) assertNull(phone("key", mapOf("k" to k)), k)
        for (k in listOf("VOLUME_UP", "VOL_UP", "MUTE", "EXIT", "POWER", "ok", "", "D10", "LEFT ", 37L, null))
            assertNotNull(phone("key", mapOf("k" to k)), "$k")
        assertNotNull(phone("key", mapOf("k" to "OK", "repeat" to 3L)))
        assertNotNull(phone("key", emptyMap()))
    }

    @Test fun textAndSearch() {
        assertNull(phone("text", mapOf("s" to "http://example.test/list.m3u")))
        assertNull(phone("text", mapOf("s" to "مرحبا بالعالم", "submit" to true)))
        assertNull(phone("text", mapOf("s" to "")))
        assertNotNull(phone("text", mapOf("s" to "a".repeat(Limits.TEXT_MAX + 1))))
        assertNotNull(phone("text", mapOf("s" to "line\nbreak")))
        assertNotNull(phone("text", mapOf("s" to "nul\u0000")))
        assertNotNull(phone("text", mapOf("s" to "rtl\u202Eoverride")))
        assertNotNull(phone("text", mapOf("s" to "lone\uD800")))
        assertNotNull(phone("text", mapOf("s" to "x", "submit" to "yes")))
        assertNotNull(phone("text", mapOf("s" to 5L)))
        assertNull(phone("search", mapOf("q" to "news")))
        assertNotNull(phone("search", mapOf("q" to "")))
        assertNotNull(phone("search", mapOf("q" to "   ")))
        assertNotNull(phone("search", mapOf("q" to "x".repeat(101))))
    }

    @Test fun idsNeverUrlsOrOddStrings() {
        assertNull(phone("play", mapOf("id" to "src1:live:abc123")))
        assertNull(phone("fav", mapOf("id" to "src1:movie:9", "on" to true)))
        assertNull(phone("mylist", mapOf("id" to "src1:series:9", "on" to false)))
        val bad = listOf("http://host/stream.ts", "a b", "a\"b", "a'b", "<script>", "a\\b", "`x`", "__proto__",
            "constructor", "", "x".repeat(201), "tab\tid", "a\u202Eb")
        for (id in bad) assertNotNull(phone("play", mapOf("id" to id)), id)
        assertNotNull(phone("play", mapOf("id" to "a:b", "url" to "http://x")), "no extra keys (never a URL)")
        assertNotNull(phone("fav", mapOf("id" to "a:b")))
        assertNotNull(phone("fav", mapOf("id" to "a:b", "on" to 1L)))
    }

    @Test fun unknownOpsAndNoSecrets() {
        assertEquals(ErrorCodes.UNKNOWN_OP, phone("set_source", mapOf("url" to "x")))
        assertEquals(ErrorCodes.UNKNOWN_OP, phone("profile", mapOf("id" to "kids")))
        assertEquals(ErrorCodes.UNKNOWN_OP, phone("pin", mapOf("pin" to "1234")))
        assertNull(phone("get", emptyMap())); assertNotNull(phone("get", mapOf("x" to 1L)))
    }

    @Test fun tvMessages() {
        assertNull(tv("state", mapOf("screen" to "player", "field" to "none", "playing" to "News 24", "kids" to false)))
        assertNotNull(tv("state", mapOf("screen" to "player", "field" to "none", "playing" to "x", "kids" to false, "url" to "http://x")))
        assertNotNull(tv("state", mapOf("screen" to "admin", "field" to "none", "playing" to "", "kids" to false)))
        assertNotNull(tv("state", mapOf("screen" to "home", "field" to "pin", "playing" to "", "kids" to false)))
        assertNull(tv("res", mapOf("to" to 4L, "ok" to true)))
        assertNull(tv("res", mapOf("to" to 4L, "ok" to false, "code" to "kids_blocked")))
        assertNotNull(tv("res", mapOf("to" to 4L, "ok" to false, "code" to "whatever")))
        assertNotNull(tv("res", mapOf("to" to 0L, "ok" to true)))
        assertNotNull(tv("res", mapOf("to" to 4L, "ok" to true, "code" to "failed")))
        val item = mapOf("id" to "s:movie:1", "k" to "movie", "title" to "A", "y" to 1999L,
            "img" to "https://image.tmdb.org/t/p/w185/abc_DEF-1.jpg")
        assertNull(tv("results", mapOf("q" to "a", "items" to listOf(item))))
        assertNotNull(tv("results", mapOf("q" to "a", "items" to listOf(item + ("img" to "http://provider.example/u/p/1.jpg")))))
        assertNotNull(tv("results", mapOf("q" to "a", "items" to listOf(item + ("img" to "https://image.tmdb.org/t/p/w185/../x.jpg")))))
        assertNotNull(tv("results", mapOf("q" to "a", "items" to listOf(item + ("url" to "x")))))
        assertNotNull(tv("results", mapOf("q" to "a", "items" to listOf(item, item))), "duplicate ids")
        assertNotNull(tv("results", mapOf("q" to "a", "items" to List(31) { item + ("id" to "s:movie:$it") })))
        assertNotNull(tv("results", mapOf("q" to "a", "items" to listOf(item + ("y" to 3000L)))))
        assertNotNull(tv("results", mapOf("q" to "a", "items" to listOf(item + ("k" to "source")))))
    }

    @Test fun handshakeSchemas() {
        val tvHello = linkedMapOf<String, Any?>("v" to 1L, "mode" to "pair", "tv" to "a".repeat(32), "name" to "TV", "pk" to "b".repeat(64), "n" to "c".repeat(32))
        assertNull(Schema.handshake(Dir.TV, "hello", tvHello))
        assertNotNull(Schema.handshake(Dir.TV, "hello", tvHello + ("phone" to "d".repeat(32))))
        assertNotNull(Schema.handshake(Dir.TV, "hello", tvHello + ("pk" to "B".repeat(64))))
        assertNotNull(Schema.handshake(Dir.TV, "hello", tvHello + ("name" to "x".repeat(41))))
        assertNotNull(Schema.handshake(Dir.TV, "hello", tvHello + ("name" to "  ")))
        assertNotNull(Schema.handshake(Dir.TV, "hello", tvHello + ("mode" to "admin")))
        assertNotNull(Schema.handshake(Dir.TV, "hello", tvHello + ("v" to "1")))
        assertNull(Schema.handshake(Dir.PHONE, "pc", mapOf("i" to 5L, "c" to "e".repeat(64))))
        assertNotNull(Schema.handshake(Dir.PHONE, "pc", mapOf("i" to 6L, "c" to "e".repeat(64))))
        assertNotNull(Schema.handshake(Dir.TV, "pc", mapOf("i" to 0L, "c" to "e".repeat(64))), "only the phone commits with pc")
        assertNotNull(Schema.handshake(Dir.PHONE, "pt", mapOf("i" to 0L, "c" to "e".repeat(64), "r" to "f".repeat(32))))
        assertNotNull(Schema.handshake(Dir.PHONE, "pc", mapOf("i" to 0L, "c" to "e".repeat(64), "code" to "123456")), "the code is never sent")
        assertNull(Schema.handshake(Dir.TV, "error", mapOf("code" to "pair_locked", "retry" to 60L)))
        assertNotNull(Schema.handshake(Dir.TV, "error", mapOf("code" to "nope")))
    }
}

class RateLimitTest {
    @Test fun bucketBurstAndRefill() {
        val clock = FakeClock()
        val b = TokenBucket(3.0, 1.0, clock)
        repeat(3) { assertTrue(b.take()) }
        assertTrue(!b.take())
        clock.advance(999); assertTrue(!b.take())
        clock.advance(1); assertTrue(b.take())
        clock.advance(60_000); repeat(3) { assertTrue(b.take()) }; assertTrue(!b.take())
    }

    @Test fun tvLimitsAndAbuse() {
        val clock = FakeClock()
        val r = RateLimiter.tvInbound(clock)
        var ok = 0
        repeat(100) { if (r.take("key")) ok++ }
        assertEquals(20, ok)
        assertTrue(r.abusive, "80 drops within 10 s")
        val r2 = RateLimiter.tvInbound(clock)
        assertTrue(r2.take("play")); repeat(4) { r2.take("fav") }
        assertTrue(!r2.take("mylist"), "play/fav/mylist share one bucket")
        assertTrue(r2.take("key"), "keys are separate")
    }
}
