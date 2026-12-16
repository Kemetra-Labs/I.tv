package com.kemetralabs.itv.companion.logic

import com.kemetralabs.itv.companion.protocol.Check
import com.kemetralabs.itv.companion.protocol.Limits

/** Input rules for the phone UI (pure functions, unit-tested). */
object Inputs {
    /**
     * The pairing code as typed: ASCII, Arabic-Indic (U+0660..0669) or Extended Arabic-Indic (U+06F0..06F9)
     * digits, with optional spaces or dashes between them. Returns 6 ASCII digits, or null.
     */
    fun pairingCode(input: String): String? {
        val sb = StringBuilder()
        for (ch in input) {
            when (ch) {
                in '0'..'9' -> sb.append(ch)
                in '٠'..'٩' -> sb.append('0' + (ch - '٠'))
                in '۰'..'۹' -> sb.append('0' + (ch - '۰'))
                ' ', '-', ' ', ' ', ' ' -> {}
                else -> return null
            }
            if (sb.length > Limits.CODE_DIGITS) return null
        }
        val s = sb.toString()
        return if (Check.code(s)) s else null
    }

    /** Text the keyboard screen may send: drops characters the protocol refuses (controls, bidi overrides). */
    fun cleanText(s: String): String {
        val sb = StringBuilder(s.length)
        var i = 0
        while (i < s.length) {
            val c = s[i]
            if (c.isHighSurrogate() && i + 1 < s.length && s[i + 1].isLowSurrogate()) { sb.append(c).append(s[i + 1]); i += 2; continue }
            if (c == '\n' || c == '\t') sb.append(' ')
            else if (Check.cleanText(c.toString())) sb.append(c)
            i++
        }
        return sb.toString()
    }

    fun textFits(s: String): Boolean = s.length <= Limits.TEXT_MAX

    /** Search query: trimmed, cleaned, 1..100 characters, or null. */
    fun query(s: String): String? {
        val q = cleanText(s).trim()
        return if (q.isNotEmpty() && q.length <= Limits.QUERY_MAX) q else null
    }

    /** The phone name sent in hello: the device model, cleaned and cut to 40 characters, or [fallback]. */
    fun phoneName(model: String?, fallback: String = "Android phone"): String {
        val n = cleanText(model ?: "").trim().take(Limits.NAME_MAX).trim()
        return if (Check.name(n)) n else fallback
    }
}

/** Picks the address the phone listens on: an IPv4 address of the Wi-Fi (or Ethernet) network. */
object LanAddress {
    class Candidate(val address: String, val wifi: Boolean, val up: Boolean = true)

    private fun octets(a: String): IntArray? {
        val p = a.split('.')
        if (p.size != 4) return null
        val o = IntArray(4)
        for (i in 0 until 4) {
            if (p[i].isEmpty() || p[i].length > 3 || !p[i].all { it in '0'..'9' }) return null
            o[i] = p[i].toInt(); if (o[i] > 255) return null
        }
        return o
    }

    /** RFC 1918 private ranges (what a home LAN uses). Loopback, link-local and public addresses are refused. */
    fun isPrivateIpv4(a: String): Boolean {
        val o = octets(a) ?: return false
        return o[0] == 10 || (o[0] == 172 && o[1] in 16..31) || (o[0] == 192 && o[1] == 168)
    }

    fun pick(candidates: List<Candidate>): String? =
        candidates.filter { it.up && isPrivateIpv4(it.address) }.sortedByDescending { it.wifi }.firstOrNull()?.address

    /** What the user types on the TV. */
    fun display(address: String, port: Int): String = "$address:$port"

    /** What to do with a listening server bound to [bound] when the network changes and the LAN address is now [now]. */
    enum class Change { KEEP, REBIND, LOST }

    fun change(bound: String, now: String?): Change = when (now) {
        null -> Change.LOST
        bound -> Change.KEEP
        else -> Change.REBIND
    }
}
