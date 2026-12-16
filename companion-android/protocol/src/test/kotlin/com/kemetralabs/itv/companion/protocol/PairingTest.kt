package com.kemetralabs.itv.companion.protocol

import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PairingTest {
    private val phoneId = "0123456789abcdef0123456789abcdef"
    private val clock = FakeClock()
    private val store = MemoryPairStore()
    private val events = RecListener()
    private val guard = PairGuard(clock)
    private fun engine() = PhoneEngine(phoneId, "Pixel", store, events, clock, guard)

    private fun pair(e: PhoneEngine, tv: TvRef, typed: String = tv.code): Pump {
        val pump = Pump(e, tv).open()
        assertEquals(PhoneEngine.Phase.WAIT_CODE, e.phase)
        assertEquals(PhoneEngine.CodeResult.OK, e.submitCode(typed))
        pump.flush()
        return pump
    }

    @Test fun pairsAndBothSidesHoldTheSameToken() {
        val e = engine()
        val tv = TvRef(code = "493027", clock = clock)
        pair(e, tv)
        assertEquals(PhoneEngine.Phase.ACTIVE, e.phase)
        assertEquals(TvRef.St.ACTIVE, tv.st)
        val saved = assertNotNull(store.get(tv.tvId))
        assertContentEquals(tv.token, saved.token)
        assertEquals(32, saved.token.size)
        assertEquals("Living room TV", saved.name)
        assertNotNull(events.paired)
        assertEquals("home", events.state?.screen)
    }

    @Test fun theCodeNeverAppearsOnTheWire() {
        val e = engine()
        val tv = TvRef(code = "493027", clock = clock)
        val pump = Pump(e, tv)
        val wire = ArrayList<String>()
        val spy = object : Link {
            override fun send(text: String) { wire.add(text); pump.link.send(text) }
            override fun close(code: Int, reason: String) = pump.link.close(code, reason)
        }
        // Same flow as pair(), recording every phone message.
        e.attach(spy)
        var queue = listOf(tv.start())
        fun run() { while (queue.isNotEmpty()) { queue.forEach { e.onText(spy, it) }; queue = pump.link.drain().flatMap { tv.onText(it) } } }
        run()
        e.submitCode("493027")
        queue = pump.link.drain().flatMap { tv.onText(it) }
        run()
        assertEquals(PhoneEngine.Phase.ACTIVE, e.phase)
        assertTrue(wire.size >= 13)
        for (m in wire) assertTrue(!m.contains("493027"), m)
        assertTrue(wire.none { it.contains(Crypto.hex(tv.token!!)) }, "token never sent")
    }

    @Test fun wrongCodeFailsOnTheFirstWrongDigitAndIsCounted() {
        val e = engine()
        val tv = TvRef(code = "111111", clock = clock)
        val pump = pair(e, tv, typed = "111211")
        assertEquals(PhoneEngine.Phase.IDLE, e.phase)
        assertEquals(CloseCodes.PAIR_FAILED, pump.link.closedWith)
        assertTrue(events.events.contains("pairFailed:pair_failed"))
        assertNull(store.get(tv.tvId))
        assertEquals(TvRef.St.FAILED, tv.st)
    }

    @Test fun phoneVerifiesTheTvBeforeRevealingItsOwnNonce() {
        // A fake TV that does not know digit 2: the phone must stop at round 2 without sending "pr" for it,
        // so the fake TV learns nothing about digit 2 (it only ever saw a hiding commitment).
        val e = engine()
        val tv = TvRef(code = "246802", clock = clock).also { it.lieAboutDigit = 2 }
        val pump = Pump(e, tv).open()
        e.submitCode("246802")
        val sentTypes = ArrayList<String>()
        var queue = pump.link.drain()
        while (queue.isNotEmpty()) {
            sentTypes.addAll(queue.map { Wire.decode(it).t + ":" + (Wire.decode(it).payload["i"] ?: "") })
            val replies = queue.flatMap { tv.onText(it) }
            replies.forEach { e.onText(pump.link, it) }
            queue = pump.link.drain()
        }
        assertEquals(CloseCodes.PAIR_FAILED, pump.link.closedWith)
        assertTrue(sentTypes.contains("pr:1"))
        assertTrue(!sentTypes.contains("pr:2"), sentTypes.toString())
        assertTrue(sentTypes.contains("error:"))
    }

    @Test fun fiveFailuresLockPairingForSixtySeconds() {
        val e = engine()
        repeat(5) { n ->
            val tv = TvRef(code = "55555$n", clock = clock)
            pair(e, tv, typed = "99999$n")
            assertEquals(PhoneEngine.Phase.IDLE, e.phase)
        }
        assertTrue(e.pairLockedForMs() in 59_000..60_000)
        // A pairing hello while locked is answered with pair_locked + retry seconds, close 4005.
        val tv = TvRef(code = "123123", clock = clock)
        val pump = Pump(e, tv).open()
        assertEquals(CloseCodes.PAIR_LOCKED, pump.link.closedWith)
        assertEquals("pair_locked", tv.failure)
        clock.advance(60_001)
        assertEquals(0L, e.pairLockedForMs())
        val tv2 = TvRef(code = "123123", clock = clock)
        pair(e, tv2)
        assertEquals(PhoneEngine.Phase.ACTIVE, e.phase)
    }

    @Test fun aFailedCodeIsSingleUseOnThePhone() {
        val e = engine()
        pair(e, TvRef(code = "700000", clock = clock), typed = "700001")
        val tv = TvRef(code = "700001", clock = clock)
        Pump(e, tv).open()
        assertEquals(PhoneEngine.CodeResult.REUSED, e.submitCode("700001"))
        assertEquals(PhoneEngine.CodeResult.BAD_FORMAT, e.submitCode("70000"))
        assertEquals(PhoneEngine.CodeResult.BAD_FORMAT, e.submitCode("7000011"))
        assertEquals(PhoneEngine.CodeResult.BAD_FORMAT, e.submitCode("７００００１"))
        clock.advance(Limits.FAILED_CODE_MEMORY_MS + 1)
        // The pairing window (180 s) has passed too: tick closes it as expired.
        e.tick()
        assertEquals(PhoneEngine.Phase.IDLE, e.phase)
    }

    @Test fun pairingExpires() {
        val e = engine()
        val tv = TvRef(code = "135790", clock = clock)
        val pump = Pump(e, tv).open()
        clock.advance(Limits.PAIR_TOTAL_MS + 1)
        e.tick()
        pump.flush()
        assertEquals(CloseCodes.PAIR_EXPIRED, pump.link.closedWith)
        assertEquals("pair_expired", tv.failure)
        assertEquals(PhoneEngine.CodeResult.NOT_WAITING, e.submitCode("135790"))
    }

    @Test fun stalledRoundExpiresAndCountsAsAFailure() {
        val e = engine()
        val tv = TvRef(code = "135790", clock = clock)
        val pump = Pump(e, tv).open()
        e.submitCode("135790")
        pump.link.drain() // the TV never answers the first commitment
        clock.advance(Limits.PAIR_STEP_MS + 1)
        e.tick()
        assertEquals(CloseCodes.PAIR_EXPIRED, pump.link.closedWith)
        // counted: four more failures lock pairing
        repeat(4) { pair(e, TvRef(code = "22222$it", clock = clock), typed = "33333$it") }
        assertTrue(e.pairLockedForMs() > 0)
    }

    @Test fun helloTimeout() {
        val e = engine()
        val link = RecLink()
        e.attach(link)
        clock.advance(Limits.HELLO_TIMEOUT_MS + 1)
        e.tick()
        assertEquals(CloseCodes.HANDSHAKE_TIMEOUT, link.closedWith)
    }

    @Test fun unsupportedVersion() {
        val e = engine()
        val link = RecLink()
        e.attach(link)
        e.onText(link, Wire.handshake("hello", linkedMapOf("v" to 2L, "mode" to "pair", "tv" to "a".repeat(32), "name" to "TV", "pk" to "b".repeat(64), "n" to "c".repeat(32))))
        assertEquals(CloseCodes.BAD_VERSION, link.closedWith)
        assertTrue(link.sent.single().contains("bad_version"))
    }

    @Test fun lowOrderTvKeyFailsPairing() {
        val e = engine()
        val tv = TvRef(code = "123456", clock = clock)
        val link = RecLink()
        e.attach(link)
        tv.start()
        tv.pkT = "00".repeat(32) // an all-zero public key gives an all-zero shared secret
        val hello = Wire.handshake("hello", linkedMapOf("v" to 1L, "mode" to "pair", "tv" to tv.tvId, "name" to tv.name, "pk" to tv.pkT, "n" to tv.nT))
        e.onText(link, hello)
        tv.onText(link.drain().single())
        e.submitCode("123456")
        var q = link.drain()
        while (q.isNotEmpty() && link.closedWith == null) { q.flatMap { tv.onText(it) }.forEach { e.onText(link, it) }; q = link.drain() }
        assertEquals(CloseCodes.PAIR_FAILED, link.closedWith)
    }

    @Test fun resumeWithStoredTokenAndRefusals() {
        val e = engine()
        val tv = TvRef(code = "246810", clock = clock)
        pair(e, tv).link.also { e.onTransportClosed(it, 1000, "bye") }
        // Resume: fresh nonces, same token.
        val again = TvRef(tvId = tv.tvId, clock = clock, resumePhoneId = phoneId, resumeToken = tv.token)
        val p2 = Pump(e, again).open()
        assertEquals(PhoneEngine.Phase.ACTIVE, e.phase)
        assertEquals(TvRef.St.ACTIVE, again.st)
        e.onTransportClosed(p2.link, 1000, "bye")
        // Wrong token (revoked on the TV and re-created, or forged): 4003.
        val forged = TvRef(tvId = tv.tvId, clock = clock, resumePhoneId = phoneId, resumeToken = Crypto.random(32))
        val p3 = Pump(e, forged).open()
        assertEquals(CloseCodes.UNKNOWN_PAIRING, p3.link.closedWith)
        // Unknown TV id.
        val stranger = TvRef(clock = clock, resumePhoneId = phoneId, resumeToken = Crypto.random(32))
        val p4 = Pump(e, stranger).open()
        assertEquals(CloseCodes.UNKNOWN_PAIRING, p4.link.closedWith)
        assertEquals("unknown_pairing", stranger.failure)
        // The phone forgets the TV: the next resume is refused.
        e.forget(tv.tvId)
        val p5 = Pump(e, TvRef(tvId = tv.tvId, clock = clock, resumePhoneId = phoneId, resumeToken = tv.token)).open()
        assertEquals(CloseCodes.UNKNOWN_PAIRING, p5.link.closedWith)
    }

    @Test fun rePairingRotatesTheToken() {
        val e = engine()
        val tv = TvRef(code = "101010", clock = clock)
        val l = pair(e, tv).link
        val first = store.get(tv.tvId)!!.token.copyOf()
        e.onTransportClosed(l, 1000, "")
        val tv2 = TvRef(tvId = tv.tvId, code = "202020", clock = clock)
        pair(e, tv2)
        assertTrue(!first.contentEquals(store.get(tv.tvId)!!.token))
        assertEquals(1, store.all().size)
    }

    @Test fun secondConnectionIsBusy() {
        val e = engine()
        Pump(e, TvRef(clock = clock)).open()
        val other = RecLink()
        assertTrue(!e.attach(other))
        assertEquals(CloseCodes.BUSY, other.closedWith)
        // Messages and closes from the refused link do not disturb the first.
        e.onTransportClosed(other, 4007, "busy")
        assertEquals(PhoneEngine.Phase.WAIT_CODE, e.phase)
    }
}

class SessionTest {
    private val phoneId = "0123456789abcdef0123456789abcdef"
    private val clock = FakeClock()
    private val events = RecListener()
    private val e = PhoneEngine(phoneId, "Pixel", MemoryPairStore(), events, clock)
    private val tv = TvRef(code = "654321", clock = clock)
    private val pump = Pump(e, tv).open().also { e.submitCode("654321"); it.flush() }

    @Test fun operationsReachTheTvAuthenticatedAndInOrder() {
        assertEquals(PhoneEngine.Phase.ACTIVE, e.phase)
        val c1 = e.key("OK"); val c2 = e.text("مرحبا", true); val c3 = e.play("src1:live:7")
        val c4 = e.fav("src1:live:7", true); val c5 = e.myList("src1:movie:1", false); val c6 = e.search("news")
        assertEquals(listOf(2L, 3L, 4L, 5L, 6L, 7L), listOf(c1, c2, c3, c4, c5, c6))
        pump.flush()
        assertEquals(listOf("auth", "key", "text", "play", "fav", "mylist", "search"), tv.received.map { it.t })
        assertEquals("مرحبا", tv.received[2].payload["s"])
        assertEquals(6, events.resultsAck.size)
        assertTrue(events.resultsAck.all { it.second })
        assertEquals("The Film", events.results?.items?.single()?.title)
        assertEquals(2001, events.results?.items?.single()?.year)
    }

    @Test fun secretTextIsNeverSent() {
        // The TV reports a password / subscription field as field "password": text is refused on the phone,
        // before it can cross the Wi-Fi in clear, while search and keys keep working.
        e.onText(pump.link, tv.auth("state",
            linkedMapOf("screen" to "settings", "field" to "password", "playing" to "", "kids" to false)))
        assertNull(e.text("hunter2", false))
        assertNull(e.op("text", mapOf("s" to "hunter2")))
        assertTrue(pump.link.sent.isEmpty())
        assertNotNull(e.search("news"))
        assertNotNull(e.key("BACK"))
        pump.flush()
        assertEquals(listOf("search", "key"), tv.received.takeLast(2).map { it.t })
        // Back on a normal field, typing works again.
        e.onText(pump.link, tv.auth("state",
            linkedMapOf("screen" to "search", "field" to "search", "playing" to "", "kids" to false)))
        assertNotNull(e.text("news", true))
        pump.flush()
        assertEquals("text", tv.received.last().t)
    }

    @Test fun invalidOperationsAreNotSent() {
        assertNull(e.key("VOLUME_UP"))
        assertNull(e.play("http://evil/stream"))
        assertNull(e.text("x".repeat(Limits.TEXT_MAX + 1), false))
        assertNull(e.op("auth", emptyMap()))
        assertNull(e.op("pin", mapOf("pin" to "0000")))
        assertTrue(pump.link.sent.isEmpty())
    }

    @Test fun phoneKeepsUnderTheTvRateLimits() {
        var sent = 0
        repeat(50) { if (e.key("DOWN") != null) sent++ }
        assertEquals(20, sent)
        clock.advance(1000)
        assertNotNull(e.key("DOWN"))
    }

    @Test fun replayFromTheTvSideIsRejected() {
        val hb = tv.auth("hb", emptyMap())
        e.onText(pump.link, hb)
        assertEquals(PhoneEngine.Phase.ACTIVE, e.phase)
        e.onText(pump.link, hb) // same counter again
        assertEquals(CloseCodes.BAD_COUNTER, pump.link.closedWith)
    }

    @Test fun skippedCounterIsRejected() {
        tv.counters.next() // the TV "loses" one
        e.onText(pump.link, tv.auth("hb", emptyMap()))
        assertEquals(CloseCodes.BAD_COUNTER, pump.link.closedWith)
    }

    @Test fun forgedMacIsRejected() {
        val good = tv.auth("state", linkedMapOf("screen" to "player", "field" to "none", "playing" to "x", "kids" to false))
        val forged = good.replace("\\\"x\\\"", "\\\"y\\\"")
        e.onText(pump.link, forged)
        assertEquals(CloseCodes.BAD_MAC, pump.link.closedWith)
    }

    @Test fun malformedTvMessagesAreDroppedThenFloodCloses() {
        e.onText(pump.link, tv.auth("state", linkedMapOf("screen" to "player", "field" to "none", "playing" to "x", "kids" to "no")))
        e.onText(pump.link, tv.auth("future_op", mapOf("x" to 1L)))
        assertEquals(PhoneEngine.Phase.ACTIVE, e.phase)
        repeat(200) { if (pump.link.closedWith == null) e.onText(pump.link, tv.auth("state", linkedMapOf("screen" to "home", "field" to "none", "playing" to "", "kids" to false))) }
        assertEquals(CloseCodes.RATE_ABUSE, pump.link.closedWith)
    }

    @Test fun heartbeatAndIdle() {
        e.onText(pump.link, tv.auth("hb", emptyMap()))
        assertEquals("hb", Wire.decode(pump.link.sent.last()).t)
        clock.advance(Limits.IDLE_MS - 1); e.tick()
        assertEquals(PhoneEngine.Phase.ACTIVE, e.phase)
        clock.advance(2); e.tick()
        assertEquals(CloseCodes.IDLE, pump.link.closedWith)
    }

    @Test fun handshakeMessagesAfterAuthCloseTheSession() {
        e.onText(pump.link, Wire.handshake("pt", linkedMapOf("i" to 0L, "c" to "a".repeat(64), "r" to "b".repeat(32))))
        assertEquals(CloseCodes.BAD_MESSAGE, pump.link.closedWith)
    }
}
