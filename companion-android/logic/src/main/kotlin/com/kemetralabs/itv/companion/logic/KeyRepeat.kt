package com.kemetralabs.itv.companion.logic

/**
 * Hold-to-repeat for the remote screen. Only keys where holding means "keep going" repeat; OK, Back, Home, the
 * colour keys, digits and play/stop never do (a held OK must not press twice). The repeat rate stays under the
 * TV's key bucket (burst 20, 10 per second, docs/COMPANION-PROTOCOL.md section 7) so a long hold is never
 * dropped as flooding.
 */
object KeyRepeat {
    const val DELAY_MS = 400L
    const val INTERVAL_MS = 150L // about 6.7 keys per second
    private val keys = setOf("UP", "DOWN", "LEFT", "RIGHT", "CH_UP", "CH_DOWN", "FF", "RW")

    fun repeats(key: String): Boolean = key in keys
}
