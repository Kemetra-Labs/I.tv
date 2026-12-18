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
    private var repeated = false // a hold already sent keys: the release must not add one more press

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
            v.setOnClickListener {
                if (repeated) { repeated = false; return@setOnClickListener }
                it.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
                hub.key(tag)
            }
            if (KeyRepeat.repeats(tag)) v.setOnTouchListener { view, e ->
                when (e.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        repeated = false
                        handler.removeCallbacksAndMessages(null)
                        handler.postDelayed(object : Runnable {
                            override fun run() {
                                repeated = true
                                view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                hub.key(tag)
                                handler.postDelayed(this, KeyRepeat.INTERVAL_MS)
                            }
                        }, KeyRepeat.DELAY_MS)
                    }
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> handler.removeCallbacksAndMessages(null)
                }
                false
            }
        }
        if (v is ViewGroup) for (i in 0 until v.childCount) wire(v.getChildAt(i))
    }

    override fun onStop() {
        handler.removeCallbacksAndMessages(null)
        super.onStop()
    }

    override fun render(s: Snapshot) {
        status.text = if (s.connected) Ui.status(this, s) else getString(R.string.not_connected)
    }
}
