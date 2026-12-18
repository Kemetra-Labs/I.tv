package com.kemetralabs.itv.companion.app

import android.annotation.SuppressLint
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.WindowManager
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import com.kemetralabs.itv.companion.R
import com.kemetralabs.itv.companion.logic.KeyRepeat
import com.kemetralabs.itv.companion.logic.Snapshot
import com.kemetralabs.itv.companion.protocol.Keys

/** Remote screen: each tagged button sends its logical key (the tags are checked by a :logic test). */
class RemoteActivity : HubActivity() {
    private lateinit var status: TextView
    private val handler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_remote)
        Ui.edgeToEdge(this, findViewById(R.id.root))
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) // a remote that sleeps mid-use is useless
        status = findViewById(R.id.status)
        wire(findViewById(R.id.keys))
    }

    @SuppressLint("ClickableViewAccessibility") // the touch listener only observes (returns false); clicks still fire
    private fun wire(v: View) {
        val tag = v.tag
        if (v is Button && tag is String && tag in Keys.ALLOWED) {
            val hold = if (KeyRepeat.repeats(tag)) Hold(v, tag) else null
            v.setOnClickListener {
                if (hold?.fired == true) return@setOnClickListener // the hold already sent keys: the release adds none
                it.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
                hub.key(tag)
            }
            if (hold != null) v.setOnTouchListener(hold)
        }
        if (v is ViewGroup) for (i in 0 until v.childCount) wire(v.getChildAt(i))
    }

    /** Hold-to-repeat state of one button (per button, so two fingers on two buttons never disturb each other). */
    private inner class Hold(private val view: View, private val key: String) : View.OnTouchListener {
        var fired = false
        private val tick = object : Runnable {
            override fun run() {
                if (!hub.snapshot.connected) { handler.removeCallbacks(this); return }
                fired = true
                view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                hub.key(key)
                handler.postDelayed(this, KeyRepeat.INTERVAL_MS)
            }
        }

        fun cancel() { handler.removeCallbacks(tick); fired = false }

        override fun onTouch(v: View, e: MotionEvent): Boolean {
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { cancel(); handler.postDelayed(tick, KeyRepeat.DELAY_MS) }
                // Finger slid off the button: no click will follow, so stop and forget.
                MotionEvent.ACTION_MOVE -> if (e.x < 0 || e.y < 0 || e.x > v.width || e.y > v.height) cancel()
                MotionEvent.ACTION_CANCEL -> cancel()
                // The click for this release is dispatched right after this listener returns; reset after it.
                MotionEvent.ACTION_UP -> { handler.removeCallbacks(tick); v.post { fired = false } }
            }
            return false
        }
    }

    override fun onStop() {
        handler.removeCallbacksAndMessages(null)
        super.onStop()
    }

    override fun render(s: Snapshot) {
        status.text = if (s.connected) Ui.status(this, s) else getString(R.string.not_connected)
    }
}
