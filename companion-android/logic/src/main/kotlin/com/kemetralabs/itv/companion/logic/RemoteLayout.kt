package com.kemetralabs.itv.companion.logic

import com.kemetralabs.itv.companion.protocol.Keys

/**
 * The remote screen's buttons: protocol key name and string resource of its accessible label. Volume and
 * power are deliberately absent (the TV app cannot control them; the TV's own remote does).
 */
object RemoteLayout {
    class Button(val key: String, val labelRes: String)

    val DPAD = listOf(Button("UP", "key_up"), Button("LEFT", "key_left"), Button("OK", "key_ok"),
        Button("RIGHT", "key_right"), Button("DOWN", "key_down"))
    val NAV = listOf(Button("BACK", "key_back"), Button("HOME", "key_home"), Button("INFO", "key_info"), Button("GUIDE", "key_guide"))
    val MEDIA = listOf(Button("RW", "key_rw"), Button("PLAY_PAUSE", "key_play_pause"), Button("FF", "key_ff"),
        Button("PREV", "key_prev"), Button("STOP", "key_stop"), Button("NEXT", "key_next"))
    val CHANNEL = listOf(Button("CH_DOWN", "key_ch_down"), Button("CH_UP", "key_ch_up"))
    val COLORS = listOf(Button("RED", "key_red"), Button("GREEN", "key_green"), Button("YELLOW", "key_yellow"), Button("BLUE", "key_blue"))
    val DIGITS = (1..9).map { Button("D$it", "") } + Button("D0", "")

    val ALL: List<Button> get() = DPAD + NAV + MEDIA + CHANNEL + COLORS + DIGITS

    fun allAllowed(): Boolean = ALL.all { it.key in Keys.ALLOWED }
}
