package com.kemetralabs.itv.companion.protocol

import java.net.SocketException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/**
 * Review finding A1: a transport that fails under the engine (peer reset, broken pipe) must never make an
 * engine call throw. On Android the operations run on a background executor, where an escaping exception
 * kills the app.
 */
class TransportFailureTest {
    private val phoneId = "0123456789abcdef0123456789abcdef"
    private val clock = FakeClock()
    private val store = MemoryPairStore()
    private val events = RecListener()
    private fun engine() = PhoneEngine(phoneId, "Pixel", store, events, clock, PairGuard(clock))

    private fun paired(): Pair<PhoneEngine, Pump> {
        val e = engine()
        val tv = TvRef(code = "493027", clock = clock)
        val pump = Pump(e, tv).open()
        assertEquals(PhoneEngine.CodeResult.OK, e.submitCode("493027"))
        pump.flush()
        assertEquals(PhoneEngine.Phase.ACTIVE, e.phase)
        return e to pump
    }

    @Test fun anOperationOnABrokenSocketReturnsNullAndEndsTheSession() {
        val (e, pump) = paired()
        pump.link.failSends = SocketException("Broken pipe")
        assertNull(e.key("UP"))
        assertEquals(PhoneEngine.Phase.IDLE, e.phase)
        assertEquals(CloseCodes.INTERNAL, pump.link.closedWith)
        assertNull(e.search("x")) // nothing left to send on
    }

    @Test fun anOversizedSendIsCaughtToo() {
        val (e, pump) = paired()
        pump.link.failSends = IllegalArgumentException("message too big")
        assertNull(e.text("hello", false))
        assertEquals(PhoneEngine.Phase.IDLE, e.phase)
    }

    @Test fun submittingTheCodeOnABrokenSocketDoesNotThrow() {
        val e = engine()
        val pump = Pump(e, TvRef(code = "493027", clock = clock)).open()
        assertEquals(PhoneEngine.Phase.WAIT_CODE, e.phase)
        pump.link.failSends = SocketException("Connection reset")
        assertEquals(PhoneEngine.CodeResult.NOT_WAITING, e.submitCode("493027"))
        assertEquals(PhoneEngine.Phase.IDLE, e.phase)
        assertEquals(CloseCodes.INTERNAL, pump.link.closedWith)
    }

    @Test fun answeringTheTvOnABrokenSocketDoesNotThrow() {
        val (e, pump) = paired()
        pump.link.failSends = SocketException("Broken pipe")
        e.onText(pump.link, pump.tv.auth("hb", emptyMap())) // the phone answers hb with hb
        assertEquals(PhoneEngine.Phase.IDLE, e.phase)
        assertEquals(CloseCodes.INTERNAL, pump.link.closedWith)
    }

    @Test fun aHandshakeErrorOnABrokenSocketStillCloses() {
        val e = engine()
        val pump = Pump(e, TvRef(code = "493027", clock = clock)).open()
        pump.link.failSends = SocketException("reset")
        clock.advance(Limits.PAIR_TOTAL_MS + 1)
        e.tick() // sends error pair_expired (fails) and must still close
        assertEquals(PhoneEngine.Phase.IDLE, e.phase)
        assertEquals(CloseCodes.PAIR_EXPIRED, pump.link.closedWith)
    }
}
