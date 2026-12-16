package com.kemetralabs.itv.companion.app

import android.os.Bundle
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import com.kemetralabs.itv.companion.R
import com.kemetralabs.itv.companion.logic.Snapshot
import com.kemetralabs.itv.companion.protocol.Keys

/** Remote screen: each tagged button sends its logical key (the tags are checked by a :logic test). */
class RemoteActivity : HubActivity() {
    private lateinit var status: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_remote)
        Ui.edgeToEdge(this, findViewById(R.id.root))
        status = findViewById(R.id.status)
        wire(findViewById(R.id.keys))
    }

    private fun wire(v: View) {
        val tag = v.tag
        if (v is Button && tag is String && tag in Keys.ALLOWED) {
            v.setOnClickListener {
                it.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
                hub.key(tag)
            }
        }
        if (v is ViewGroup) for (i in 0 until v.childCount) wire(v.getChildAt(i))
    }

    override fun render(s: Snapshot) {
        status.text = if (s.connected) Ui.status(this, s) else getString(R.string.not_connected)
    }
}
