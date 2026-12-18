package com.kemetralabs.itv.companion.logic

import com.kemetralabs.itv.companion.protocol.Keys
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class KeyRepeatTest {
    @Test fun navigationAndSeekKeysRepeat() {
        for (k in listOf("UP", "DOWN", "LEFT", "RIGHT", "CH_UP", "CH_DOWN", "FF", "RW")) assertTrue(KeyRepeat.repeats(k), k)
    }

    @Test fun actionKeysNeverRepeat() {
        for (k in listOf("OK", "BACK", "HOME", "PLAY_PAUSE", "STOP", "INFO", "GUIDE", "RED", "D0", "D5", "NEXT", "PREV"))
            assertFalse(KeyRepeat.repeats(k), k)
    }

    @Test fun repeatingKeysAreAllowedProtocolKeys() {
        val repeating = listOf("UP", "DOWN", "LEFT", "RIGHT", "CH_UP", "CH_DOWN", "FF", "RW")
        for (k in repeating) assertTrue(k in Keys.ALLOWED, k)
    }

    @Test fun rateStaysUnderTheTvBucket() {
        assertTrue(1000.0 / KeyRepeat.INTERVAL_MS < 10.0)
        assertTrue(KeyRepeat.DELAY_MS > KeyRepeat.INTERVAL_MS)
    }
}
