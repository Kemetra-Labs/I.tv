package com.kemetralabs.itv.companion.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.view.View
import android.view.WindowInsets
import android.widget.TextView
import com.kemetralabs.itv.companion.R
import com.kemetralabs.itv.companion.logic.Msg
import com.kemetralabs.itv.companion.logic.Snapshot
import com.kemetralabs.itv.companion.protocol.PhoneEngine

/** String lookups and layout helpers shared by the screens. */
object Ui {
    fun res(m: Msg): Int = when (m) {
        Msg.BAD_REQUEST -> R.string.err_bad_request
        Msg.UNKNOWN_OP -> R.string.err_unknown_op
        Msg.RATE_LIMITED -> R.string.err_rate_limited
        Msg.NOT_FOUND -> R.string.err_not_found
        Msg.KIDS_BLOCKED -> R.string.err_kids_blocked
        Msg.PIN_REQUIRED -> R.string.err_pin_required
        Msg.NO_FIELD -> R.string.err_no_field
        Msg.SECRET_BLOCKED -> R.string.err_secret_blocked
        Msg.CONFIRM_ON_TV -> R.string.err_confirm_on_tv
        Msg.DECLINED -> R.string.err_declined
        Msg.BUSY -> R.string.err_busy
        Msg.UNSUPPORTED -> R.string.err_unsupported
        Msg.FAILED -> R.string.err_failed
        Msg.PAIR_FAILED -> R.string.err_pair_failed
        Msg.PAIR_LOCKED -> R.string.err_pair_locked
        Msg.PAIR_EXPIRED -> R.string.err_pair_expired
        Msg.UNKNOWN_PAIRING -> R.string.err_unknown_pairing
        Msg.BAD_VERSION -> R.string.err_bad_version
        Msg.DISCONNECTED -> R.string.err_disconnected
        Msg.ANOTHER_TV -> R.string.err_another_tv
        Msg.CODE_BAD_FORMAT -> R.string.code_bad_format
        Msg.CODE_REUSED -> R.string.code_reused
        Msg.CODE_LOCKED -> R.string.code_locked
        Msg.CODE_NOT_WAITING -> R.string.code_not_waiting
        Msg.DONE -> R.string.done_ok
        Msg.NOT_CONNECTED -> R.string.not_connected
        Msg.NOT_SENT -> R.string.not_sent
    }

    fun kindRes(kind: String): Int = when (kind) {
        "live" -> R.string.kind_live
        "series" -> R.string.kind_series
        "episode" -> R.string.kind_episode
        else -> R.string.kind_movie
    }

    fun fieldRes(field: String?): Int? = when (field) {
        "none" -> R.string.field_none
        "text" -> R.string.field_text
        "search" -> R.string.field_search
        "number" -> R.string.field_number
        "password" -> R.string.field_password
        else -> null
    }

    /** One status line for every screen. TV names are provider/user text: shown as plain text only. */
    fun status(ctx: Context, s: Snapshot): String {
        if (!s.listening) {
            return when {
                s.noWifi && !Net.wifiEnabled(ctx) -> ctx.getString(R.string.wifi_off)
                s.noWifi -> ctx.getString(R.string.no_wifi)
                else -> ctx.getString(R.string.status_stopped)
            }
        }
        val name = s.tvName ?: "TV"
        return when (s.phase) {
            PhoneEngine.Phase.IDLE, PhoneEngine.Phase.WAIT_HELLO -> ctx.getString(R.string.status_waiting_tv)
            PhoneEngine.Phase.WAIT_CODE -> ctx.getString(R.string.status_wait_code, name)
            PhoneEngine.Phase.PAIRING -> ctx.getString(R.string.status_pairing)
            PhoneEngine.Phase.WAIT_AUTH -> ctx.getString(R.string.status_wait_auth)
            PhoneEngine.Phase.ACTIVE -> {
                val line = ctx.getString(R.string.status_connected, name)
                if (s.tv?.kids == true) line + "\n" + ctx.getString(R.string.status_kids) else line
            }
        }
    }

    /**
     * The status line of a screen that needs a connected TV. When there is none, the line says so and a tap on
     * it goes back to the Connect screen (no hunting for the way back).
     */
    fun connectStatus(a: Activity, view: TextView, s: Snapshot) {
        if (s.connected) {
            view.text = status(a, s)
            view.setOnClickListener(null)
            view.isClickable = false
        } else {
            view.text = a.getString(R.string.not_connected_tap)
            view.setOnClickListener {
                a.startActivity(Intent(a, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
            }
        }
    }

    /**
     * Draws the activity edge to edge on every Android version (Android 15+ enforces it for apps targeting
     * API 35+) and pads [root] by the system bars, display cutout and keyboard.
     */
    fun edgeToEdge(a: Activity, root: View) {
        if (Build.VERSION.SDK_INT >= 30) {
            a.window.setDecorFitsSystemWindows(false)
        } else {
            @Suppress("DEPRECATION")
            a.window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        }
        val l = root.paddingLeft; val t = root.paddingTop; val r = root.paddingRight; val b = root.paddingBottom
        root.setOnApplyWindowInsetsListener { v, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                v.setPadding(l + i.left, t + i.top, r + i.right, b + i.bottom)
            } else {
                @Suppress("DEPRECATION")
                v.setPadding(l + insets.systemWindowInsetLeft, t + insets.systemWindowInsetTop,
                    r + insets.systemWindowInsetRight, b + insets.systemWindowInsetBottom)
            }
            insets
        }
        root.requestApplyInsets()
    }
}
