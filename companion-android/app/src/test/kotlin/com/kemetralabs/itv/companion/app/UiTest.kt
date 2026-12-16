package com.kemetralabs.itv.companion.app

import com.kemetralabs.itv.companion.logic.Msg
import com.kemetralabs.itv.companion.protocol.Kinds
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Local JVM test (no device): every message and kind maps to a string resource. Runs in CI with the SDK. */
class UiTest {
    @Test fun everyMessageHasItsOwnString() {
        val ids = Msg.entries.map { Ui.res(it) }
        assertTrue(ids.all { it != 0 })
        assertEquals(ids.size, ids.toSet().size)
    }

    @Test fun kindsAndFields() {
        assertTrue(Kinds.ALLOWED.all { Ui.kindRes(it) != 0 })
        for (f in listOf("none", "text", "search", "number", "password")) assertTrue(Ui.fieldRes(f) != null, f)
        assertEquals(null, Ui.fieldRes("bogus"))
    }
}
