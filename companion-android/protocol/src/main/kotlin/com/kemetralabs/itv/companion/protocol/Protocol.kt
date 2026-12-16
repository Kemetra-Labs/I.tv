package com.kemetralabs.itv.companion.protocol

/** Numbers from docs/COMPANION-PROTOCOL.md. Change them only together with the document and the TV side. */
object Limits {
    const val VERSION = 1L
    const val PATH = "/itv/v1"
    const val SUBPROTOCOL = "itv.v1"
    const val DEFAULT_PORT = 8765

    /** Largest WebSocket message (after reassembly), in UTF-8 bytes, and the parser's character cap. */
    const val MAX_MESSAGE_BYTES = 16384
    const val MAX_MESSAGE_CHARS = 16384
    /** Largest "p" (payload JSON text) in UTF-16 code units. */
    const val MAX_PAYLOAD_CHARS = 15000
    const val MAX_DEPTH = 6

    const val NAME_MAX = 40
    const val ID_MAX = 200
    const val TEXT_MAX = 1024
    const val QUERY_MAX = 100
    const val TITLE_MAX = 200
    const val RESULTS_MAX = 30
    const val IMG_MAX = 300
    const val COUNTER_MAX = 1_000_000_000L

    const val CODE_DIGITS = 6
    const val CODE_VALID_MS = 120_000L
    const val PAIR_TRIES = 5
    const val PAIR_LOCK_MS = 60_000L

    const val HELLO_TIMEOUT_MS = 10_000L
    const val AUTH_TIMEOUT_MS = 10_000L
    /** From hello to the end of pairing (the user types the code on the phone). */
    const val PAIR_TOTAL_MS = 180_000L
    /** Between two pairing-round messages once the rounds have started. */
    const val PAIR_STEP_MS = 30_000L
    const val IDLE_MS = 90_000L
    const val HEARTBEAT_MS = 30_000L
    const val WS_PING_MS = 30_000L
    /** Phone WebSocket server: the whole HTTP upgrade request must arrive within this time of accept. */
    const val WS_HEAD_MS = 5_000L
    /** Once a close starts (either side, or the reader ends), the socket is closed at most this much later. */
    const val WS_CLOSE_MS = 2_000L
    /** Longest a single frame write may block (a peer that stops reading is cut off). */
    const val WS_WRITE_MS = 10_000L
    /** Phone: a code that failed is refused for this long (it may have leaked digits, see the protocol doc). */
    const val FAILED_CODE_MEMORY_MS = 600_000L
}

/** Close codes (WebSocket close frame status). 1xxx are RFC 6455; 4xxx are this protocol's. */
object CloseCodes {
    const val NORMAL = 1000
    const val GOING_AWAY = 1001
    const val PROTOCOL_ERROR = 1002
    const val UNSUPPORTED_DATA = 1003
    const val INVALID_UTF8 = 1007
    const val POLICY = 1008
    const val TOO_BIG = 1009
    const val INTERNAL = 1011

    const val BAD_MESSAGE = 4000
    const val BAD_MAC = 4001
    const val BAD_COUNTER = 4002
    const val UNKNOWN_PAIRING = 4003
    const val PAIR_FAILED = 4004
    const val PAIR_LOCKED = 4005
    const val IDLE = 4006
    const val BUSY = 4007
    const val BAD_VERSION = 4008
    const val RATE_ABUSE = 4009
    const val HANDSHAKE_TIMEOUT = 4010
    const val PAIR_EXPIRED = 4011

    /** TV side: after these codes the TV must not reconnect on its own (user action needed). */
    val NO_AUTO_RECONNECT = setOf(UNKNOWN_PAIRING, PAIR_FAILED, PAIR_LOCKED, BAD_VERSION, PAIR_EXPIRED)
}

/** "code" values of `error` (before authentication) and `res` (after). */
object ErrorCodes {
    // handshake `error`
    const val BAD_VERSION = "bad_version"
    const val BAD_MESSAGE = "bad_message"
    const val UNKNOWN_PAIRING = "unknown_pairing"
    const val PAIR_LOCKED = "pair_locked"
    const val PAIR_FAILED = "pair_failed"
    const val PAIR_EXPIRED = "pair_expired"
    const val BUSY = "busy"
    val HANDSHAKE = setOf(BAD_VERSION, BAD_MESSAGE, UNKNOWN_PAIRING, PAIR_LOCKED, PAIR_FAILED, PAIR_EXPIRED, BUSY)

    // `res` codes
    const val BAD_REQUEST = "bad_request"
    const val UNKNOWN_OP = "unknown_op"
    const val RATE_LIMITED = "rate_limited"
    const val NOT_FOUND = "not_found"
    const val KIDS_BLOCKED = "kids_blocked"
    const val PIN_REQUIRED = "pin_required"
    const val NO_FIELD = "no_field"
    const val SECRET_BLOCKED = "secret_blocked"
    const val CONFIRM_ON_TV = "confirm_on_tv"
    const val DECLINED = "declined"
    const val UNSUPPORTED = "unsupported"
    const val FAILED = "failed"
    val RESULT = setOf(BAD_REQUEST, UNKNOWN_OP, RATE_LIMITED, NOT_FOUND, KIDS_BLOCKED, PIN_REQUIRED, NO_FIELD,
        CONFIRM_ON_TV, DECLINED, BUSY, UNSUPPORTED, FAILED, SECRET_BLOCKED)
}

/** Logical remote keys a phone may send (names from js/platform.js, plus HOME). Volume is deliberately absent. */
object Keys {
    val ALLOWED: Set<String> = linkedSetOf(
        "UP", "DOWN", "LEFT", "RIGHT", "OK", "BACK", "HOME",
        "PLAY_PAUSE", "PLAY", "PAUSE", "STOP", "FF", "RW", "NEXT", "PREV",
        "CH_UP", "CH_DOWN", "INFO", "GUIDE", "RED", "GREEN", "YELLOW", "BLUE",
        "D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9"
    )
}

object Screens {
    val ALLOWED = setOf("home", "live", "guide", "movies", "series", "search", "mylist", "sports", "detail",
        "player", "settings", "profiles", "other")
}

object Fields {
    val ALLOWED = setOf("none", "text", "search", "number", "password")
}

object Kinds {
    val ALLOWED = setOf("live", "movie", "series", "episode")
}

/** Value checks shared by every schema. */
object Check {
    private val TYPE_RE = Regex("^[a-z_]{1,16}$")
    private val IMG_RE = Regex("^https://image\\.tmdb\\.org/t/p/w[0-9]{2,3}/[A-Za-z0-9_-]{1,64}\\.(jpg|png)$")
    private val CODE_RE = Regex("^[0-9]{6}$")

    fun type(t: String?): Boolean = t != null && TYPE_RE.matches(t)

    /** Rejects C0/C1 controls, line/paragraph separators, bidi embedding/override/isolate controls, lone surrogates. */
    fun cleanText(s: String): Boolean {
        var i = 0
        while (i < s.length) {
            val c = s[i]
            val code = c.code
            if (code < 0x20 || code in 0x7f..0x9f || code == 0x2028 || code == 0x2029 ||
                code in 0x202a..0x202e || code in 0x2066..0x2069 || code == 0xfeff) return false
            if (c.isHighSurrogate()) {
                if (i + 1 >= s.length || !s[i + 1].isLowSurrogate()) return false
                i += 2; continue
            }
            if (c.isLowSurrogate()) return false
            i++
        }
        return true
    }

    fun name(s: Any?): Boolean = s is String && s.isNotBlank() && s.length <= Limits.NAME_MAX && cleanText(s)

    /** Same rule as js/core/transfer.js idOk(): never a URL, no whitespace/quotes/angle brackets/backslash. */
    private val RESERVED = setOf("__proto__", "constructor", "prototype", "hasOwnProperty", "__defineGetter__",
        "__defineSetter__", "__lookupGetter__", "__lookupSetter__", "toString", "valueOf")
    private val ID_BAD = Regex("[\\s\\x00-\\x1f\\x7f\"'<>\\\\`]")

    fun id(s: Any?): Boolean = s is String && s.isNotEmpty() && s.length <= Limits.ID_MAX && s !in RESERVED &&
        !ID_BAD.containsMatchIn(s) && !s.contains("://") && cleanText(s)

    fun hex(s: Any?, chars: Int): Boolean = s is String && Crypto.isHex(s, chars)

    fun code(s: String?): Boolean = s != null && CODE_RE.matches(s)

    fun img(s: Any?): Boolean = s is String && s.length <= Limits.IMG_MAX && IMG_RE.matches(s)
}
