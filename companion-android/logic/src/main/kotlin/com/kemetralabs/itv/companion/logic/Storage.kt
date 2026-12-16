package com.kemetralabs.itv.companion.logic

import com.kemetralabs.itv.companion.protocol.Check
import com.kemetralabs.itv.companion.protocol.Crypto
import com.kemetralabs.itv.companion.protocol.Json
import com.kemetralabs.itv.companion.protocol.JsonException
import com.kemetralabs.itv.companion.protocol.PairedTv

/**
 * Text form of the phone's paired TVs, stored in the app's private SharedPreferences (excluded from backup).
 * Version 1: {"v":1,"tvs":[{"tv":hex32,"name":..,"token":hex64,"at":ms,"seen":ms}]}. Bad entries are dropped;
 * unreadable text gives an empty list (the user pairs again), never a crash.
 */
object PairCodec {
    const val MAX_TVS = 20

    fun encode(tvs: List<PairedTv>): String = Json.write(linkedMapOf("v" to 1L, "tvs" to tvs.take(MAX_TVS).map {
        linkedMapOf("tv" to it.tvId, "name" to it.name, "token" to Crypto.hex(it.token), "at" to it.pairedAt, "seen" to it.lastSeen)
    }))

    fun decode(text: String?): List<PairedTv> {
        if (text.isNullOrEmpty()) return emptyList()
        val o = try { Json.parseObject(text, 4, 200_000) } catch (e: JsonException) { return emptyList() }
        if (o["v"] != 1L) return emptyList()
        val out = ArrayList<PairedTv>()
        for (x in o["tvs"] as? List<*> ?: return emptyList()) {
            val m = x as? Map<*, *> ?: continue
            val id = m["tv"] as? String; val tok = m["token"] as? String; val name = m["name"] as? String
            if (!Crypto.isHex(id, 32) || !Crypto.isHex(tok, 64) || !Check.name(name)) continue
            if (out.any { it.tvId == id }) continue
            out.add(PairedTv(id!!, name!!, Crypto.unhex(tok!!), (m["at"] as? Long) ?: 0L, (m["seen"] as? Long) ?: 0L))
            if (out.size >= MAX_TVS) break
        }
        return out
    }

    /** A stored phone id if valid, otherwise a new random one (the caller saves it). */
    fun phoneId(stored: String?): String = if (Crypto.isHex(stored, 32)) stored!! else Crypto.randomHex(16)
}
