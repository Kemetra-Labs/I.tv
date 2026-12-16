package com.kemetralabs.itv.companion.logic

import com.kemetralabs.itv.companion.protocol.CloseCodes
import com.kemetralabs.itv.companion.protocol.ErrorCodes
import com.kemetralabs.itv.companion.protocol.PairedTv
import com.kemetralabs.itv.companion.protocol.PhoneEngine
import com.kemetralabs.itv.companion.protocol.PhoneListener
import com.kemetralabs.itv.companion.protocol.Results
import com.kemetralabs.itv.companion.protocol.TvState

/** Messages the UI shows; each is a string resource (resName) in values/ and values-ar/ (checked by a test). */
enum class Msg(val resName: String) {
    BAD_REQUEST("err_bad_request"), UNKNOWN_OP("err_unknown_op"), RATE_LIMITED("err_rate_limited"),
    NOT_FOUND("err_not_found"), KIDS_BLOCKED("err_kids_blocked"), PIN_REQUIRED("err_pin_required"),
    NO_FIELD("err_no_field"), SECRET_BLOCKED("err_secret_blocked"), CONFIRM_ON_TV("err_confirm_on_tv"),
    DECLINED("err_declined"), BUSY("err_busy"),
    UNSUPPORTED("err_unsupported"), FAILED("err_failed"),
    PAIR_FAILED("err_pair_failed"), PAIR_LOCKED("err_pair_locked"), PAIR_EXPIRED("err_pair_expired"),
    UNKNOWN_PAIRING("err_unknown_pairing"), BAD_VERSION("err_bad_version"), DISCONNECTED("err_disconnected"),
    ANOTHER_TV("err_another_tv"),
    CODE_BAD_FORMAT("code_bad_format"), CODE_REUSED("code_reused"), CODE_LOCKED("code_locked"),
    CODE_NOT_WAITING("code_not_waiting"), DONE("done_ok"), NOT_CONNECTED("not_connected"), NOT_SENT("not_sent");

    companion object {
        /** A `res` or handshake `error` code from the TV. Unknown codes (a newer TV) map to FAILED. */
        fun ofCode(code: String?): Msg = when (code) {
            ErrorCodes.BAD_REQUEST -> BAD_REQUEST
            ErrorCodes.UNKNOWN_OP -> UNKNOWN_OP
            ErrorCodes.RATE_LIMITED -> RATE_LIMITED
            ErrorCodes.NOT_FOUND -> NOT_FOUND
            ErrorCodes.KIDS_BLOCKED -> KIDS_BLOCKED
            ErrorCodes.PIN_REQUIRED -> PIN_REQUIRED
            ErrorCodes.NO_FIELD -> NO_FIELD
            ErrorCodes.SECRET_BLOCKED -> SECRET_BLOCKED
            ErrorCodes.CONFIRM_ON_TV -> CONFIRM_ON_TV
            ErrorCodes.DECLINED -> DECLINED
            ErrorCodes.BUSY -> BUSY
            ErrorCodes.UNSUPPORTED -> UNSUPPORTED
            ErrorCodes.PAIR_FAILED -> PAIR_FAILED
            ErrorCodes.PAIR_LOCKED -> PAIR_LOCKED
            ErrorCodes.PAIR_EXPIRED -> PAIR_EXPIRED
            ErrorCodes.UNKNOWN_PAIRING -> UNKNOWN_PAIRING
            ErrorCodes.BAD_VERSION -> BAD_VERSION
            else -> FAILED
        }

        /** A WebSocket close code, when the session ended without a more specific message. */
        fun ofClose(code: Int): Msg? = when (code) {
            CloseCodes.NORMAL, CloseCodes.GOING_AWAY -> null
            CloseCodes.PAIR_FAILED -> PAIR_FAILED
            CloseCodes.PAIR_LOCKED -> PAIR_LOCKED
            CloseCodes.PAIR_EXPIRED -> PAIR_EXPIRED
            CloseCodes.UNKNOWN_PAIRING -> UNKNOWN_PAIRING
            CloseCodes.BAD_VERSION -> BAD_VERSION
            CloseCodes.BUSY -> ANOTHER_TV
            else -> DISCONNECTED
        }

        fun ofCodeResult(r: PhoneEngine.CodeResult): Msg? = when (r) {
            PhoneEngine.CodeResult.OK -> null
            PhoneEngine.CodeResult.BAD_FORMAT -> CODE_BAD_FORMAT
            PhoneEngine.CodeResult.REUSED -> CODE_REUSED
            PhoneEngine.CodeResult.LOCKED -> CODE_LOCKED
            PhoneEngine.CodeResult.NOT_WAITING -> CODE_NOT_WAITING
        }
    }
}

/** Everything the screens show, as one immutable value. */
data class Snapshot(
    val listening: Boolean = false,
    /** "192.168.1.20:8765" while listening. */
    val address: String? = null,
    val noWifi: Boolean = false,
    val phase: PhoneEngine.Phase = PhoneEngine.Phase.IDLE,
    val tvName: String? = null,
    val tv: TvState? = null,
    val results: Results? = null,
    /** Last message for the user (shown once, then [Session.consumeMessage]). */
    val message: Msg? = null,
    /** Bumped on every message so the same message twice still shows. */
    val messageSeq: Int = 0,
) {
    val connected: Boolean get() = phase == PhoneEngine.Phase.ACTIVE
    val waitingForCode: Boolean get() = phase == PhoneEngine.Phase.WAIT_CODE
}

/**
 * The phone's session state, fed by the protocol engine (as its [PhoneListener]) and by the service.
 * [onChange] receives every new [Snapshot]; on Android it is posted to the main thread.
 * Results the TV sends for an older query than the last one typed are ignored.
 */
class Session(private val onChange: (Snapshot) -> Unit) : PhoneListener {
    @Volatile var snapshot = Snapshot()
        private set
    private var lastQuery: String? = null

    @Synchronized private fun update(f: (Snapshot) -> Snapshot) {
        snapshot = f(snapshot)
        onChange(snapshot)
    }

    private fun say(m: Msg?) { if (m != null) update { it.copy(message = m, messageSeq = it.messageSeq + 1) } }

    fun listening(address: String?) = update { Snapshot(listening = address != null, address = address, messageSeq = it.messageSeq) }
    fun noWifi() = update { Snapshot(noWifi = true, messageSeq = it.messageSeq) }
    fun stopped() = update { Snapshot(messageSeq = it.messageSeq) }
    fun show(m: Msg?) = say(m)
    @Synchronized fun consumeMessage() { snapshot = snapshot.copy(message = null) }

    /** The user searched; results for other queries are dropped. */
    @Synchronized fun searching(q: String) { lastQuery = q }

    override fun onPhase(phase: PhoneEngine.Phase, tvName: String?) = update {
        if (phase == PhoneEngine.Phase.IDLE) it.copy(phase = phase, tvName = null, tv = null, results = null)
        else it.copy(phase = phase, tvName = tvName ?: it.tvName)
    }

    override fun onPairFailed(reason: String) = say(Msg.ofCode(reason))
    override fun onPaired(tv: PairedTv) = say(Msg.DONE)
    override fun onState(state: TvState) = update { it.copy(tv = state) }

    override fun onResults(results: Results) {
        val want = synchronized(this) { lastQuery }
        if (want != null && results.query != want) return
        update { it.copy(results = results) }
    }

    override fun onResult(to: Long, ok: Boolean, code: String?) { if (!ok) say(Msg.ofCode(code)) }

    override fun onClosed(code: Int, reason: String) {
        // A pairing failure was already reported by onPairFailed; do not replace it with a generic message.
        val pairing = code == CloseCodes.PAIR_FAILED || code == CloseCodes.PAIR_LOCKED || code == CloseCodes.PAIR_EXPIRED
        if (!pairing) say(Msg.ofClose(code))
    }
}
