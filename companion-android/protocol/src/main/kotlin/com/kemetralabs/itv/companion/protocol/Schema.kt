package com.kemetralabs.itv.companion.protocol

/**
 * Payload schemas for every message type. Each check is exact: required keys present with the right type,
 * optional keys typed, and no other keys. Returns null when valid, otherwise a short reason.
 * Both sides apply the same rules (see docs/COMPANION-PROTOCOL.md "Operations").
 */
object Schema {
    /** Phone to TV, authenticated. */
    val PHONE_OPS = setOf("auth", "key", "text", "search", "play", "fav", "mylist", "get", "hb")
    /** TV to phone, authenticated. */
    val TV_OPS = setOf("auth", "state", "results", "res", "hb")

    private fun keys(p: Map<String, Any?>, required: Set<String>, optional: Set<String> = emptySet()): String? {
        for (k in required) if (!p.containsKey(k)) return "missing $k"
        for (k in p.keys) if (k !in required && k !in optional) return "unexpected key"
        return null
    }

    private fun bool(v: Any?) = v is Boolean
    private fun int(v: Any?, min: Long, max: Long) = v is Long && v in min..max
    private fun str(v: Any?, min: Int, max: Int) = v is String && v.length in min..max && Check.cleanText(v)

    /** Handshake payloads (c = 0) sent by [from]. */
    fun handshake(from: Dir, t: String, p: Map<String, Any?>): String? = when (t) {
        "hello" -> hello(from, p)
        "pc" -> keys(p, setOf("i", "c")) ?: if (from == Dir.PHONE && round(p["i"]) && Check.hex(p["c"], 64)) null else "bad pc"
        "pt" -> keys(p, setOf("i", "c", "r")) ?: if (from == Dir.TV && round(p["i"]) && Check.hex(p["c"], 64) && Check.hex(p["r"], 32)) null else "bad pt"
        "pr" -> keys(p, setOf("i", "r")) ?: if (from == Dir.PHONE && round(p["i"]) && Check.hex(p["r"], 32)) null else "bad pr"
        "error" -> keys(p, setOf("code"), setOf("retry", "max")) ?: when {
            p["code"] !in ErrorCodes.HANDSHAKE -> "bad error code"
            p.containsKey("retry") && !int(p["retry"], 0, 3600) -> "bad retry"
            p.containsKey("max") && !int(p["max"], 1, 1000) -> "bad max"
            else -> null
        }
        else -> "unknown handshake type"
    }

    private fun round(v: Any?) = int(v, 0, (Limits.CODE_DIGITS - 1).toLong())

    private fun hello(from: Dir, p: Map<String, Any?>): String? {
        // The version is checked first and on its own so that a newer peer gets a clean bad_version answer.
        if (p["v"] !is Long) return "bad v"
        val mode = p["mode"]
        val err = when (mode) {
            "pair" -> keys(p, setOf("v", "mode", "tv", "name", "pk", "n") + if (from == Dir.PHONE) setOf("phone") else emptySet())
            "resume" -> keys(p, setOf("v", "mode", "tv", "phone", "name", "n"))
            else -> "bad mode"
        }
        if (err != null) return err
        if (!Check.hex(p["tv"], 32)) return "bad tv id"
        if (p.containsKey("phone") && !Check.hex(p["phone"], 32)) return "bad phone id"
        if (!Check.name(p["name"])) return "bad name"
        if (!Check.hex(p["n"], 32)) return "bad nonce"
        if (mode == "pair" && !Check.hex(p["pk"], 64)) return "bad public key"
        return null
    }

    /** Authenticated payload sent by [from]. "unknown_op" for a type this version does not define. */
    fun op(from: Dir, t: String, p: Map<String, Any?>): String? = if (from == Dir.PHONE) phoneOp(t, p) else tvOp(t, p)

    private fun phoneOp(t: String, p: Map<String, Any?>): String? = when (t) {
        "auth", "get", "hb" -> keys(p, emptySet())
        "key" -> keys(p, setOf("k")) ?: if (p["k"] in Keys.ALLOWED) null else "key not allowed"
        "text" -> keys(p, setOf("s"), setOf("submit")) ?: when {
            !str(p["s"], 0, Limits.TEXT_MAX) -> "bad text"
            p.containsKey("submit") && !bool(p["submit"]) -> "bad submit"
            else -> null
        }
        "search" -> keys(p, setOf("q")) ?: if (str(p["q"], 1, Limits.QUERY_MAX) && (p["q"] as String).isNotBlank()) null else "bad query"
        "play" -> keys(p, setOf("id")) ?: if (Check.id(p["id"])) null else "bad id"
        "fav", "mylist" -> keys(p, setOf("id", "on")) ?: if (Check.id(p["id"]) && bool(p["on"])) null else "bad id/on"
        else -> ErrorCodes.UNKNOWN_OP
    }

    private fun tvOp(t: String, p: Map<String, Any?>): String? = when (t) {
        "auth", "hb" -> keys(p, emptySet())
        "state" -> keys(p, setOf("screen", "field", "playing", "kids")) ?: when {
            p["screen"] !in Screens.ALLOWED -> "bad screen"
            p["field"] !in Fields.ALLOWED -> "bad field"
            !str(p["playing"], 0, Limits.TITLE_MAX) -> "bad playing"
            !bool(p["kids"]) -> "bad kids"
            else -> null
        }
        "results" -> keys(p, setOf("q", "items")) ?: results(p)
        "res" -> keys(p, setOf("to", "ok"), setOf("code")) ?: when {
            !int(p["to"], 1, Limits.COUNTER_MAX) -> "bad to"
            !bool(p["ok"]) -> "bad ok"
            p["ok"] == true && p.containsKey("code") -> "code on success"
            p["ok"] == false && p["code"] !in ErrorCodes.RESULT -> "bad code"
            else -> null
        }
        else -> ErrorCodes.UNKNOWN_OP
    }

    private fun results(p: Map<String, Any?>): String? {
        if (!str(p["q"], 0, Limits.QUERY_MAX)) return "bad q"
        val items = p["items"] as? List<*> ?: return "bad items"
        if (items.size > Limits.RESULTS_MAX) return "too many items"
        val seen = HashSet<String>()
        for (it in items) {
            @Suppress("UNCHECKED_CAST")
            val m = it as? Map<String, Any?> ?: return "bad item"
            keys(m, setOf("id", "k", "title"), setOf("y", "img"))?.let { e -> return e }
            if (!Check.id(m["id"])) return "bad item id"
            if (!seen.add(m["id"] as String)) return "duplicate item id"
            if (m["k"] !in Kinds.ALLOWED) return "bad item kind"
            if (!str(m["title"], 1, Limits.TITLE_MAX)) return "bad item title"
            if (m.containsKey("y") && !int(m["y"], 1900, 2100)) return "bad item year"
            if (m.containsKey("img") && !Check.img(m["img"])) return "bad item img"
        }
        return null
    }
}
