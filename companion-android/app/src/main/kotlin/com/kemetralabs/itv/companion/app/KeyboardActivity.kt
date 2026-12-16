package com.kemetralabs.itv.companion.app

import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import com.kemetralabs.itv.companion.R
import com.kemetralabs.itv.companion.logic.Inputs
import com.kemetralabs.itv.companion.logic.Snapshot
import com.kemetralabs.itv.companion.protocol.Limits

/** Keyboard screen: sends text into the field focused on the TV (replacing its text). */
class KeyboardActivity : HubActivity() {
    private lateinit var status: TextView
    private lateinit var field: TextView
    private lateinit var text: EditText
    private lateinit var count: TextView
    private lateinit var sendBtn: Button
    private lateinit var sendEnterBtn: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_keyboard)
        Ui.edgeToEdge(this, findViewById(R.id.root))
        status = findViewById(R.id.status)
        field = findViewById(R.id.field)
        text = findViewById(R.id.text)
        count = findViewById(R.id.count)
        text.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, n: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, n: Int) {}
            override fun afterTextChanged(s: Editable?) { updateCount() }
        })
        text.setOnEditorActionListener { _, action, _ ->
            if (action == EditorInfo.IME_ACTION_SEND) { send(true); true } else false
        }
        sendBtn = findViewById(R.id.send)
        sendEnterBtn = findViewById(R.id.sendEnter)
        sendBtn.setOnClickListener { send(false) }
        sendEnterBtn.setOnClickListener { send(true) }
        updateCount()
    }

    private fun updateCount() {
        count.text = getString(R.string.text_count, text.length(), Limits.TEXT_MAX)
    }

    private fun send(submit: Boolean) {
        val t = Inputs.cleanText(text.text.toString())
        if (!Inputs.textFits(t)) return
        hub.text(t, submit)
    }

    override fun render(s: Snapshot) {
        status.text = if (s.connected) Ui.status(this, s) else getString(R.string.not_connected)
        val res = if (s.connected) Ui.fieldRes(s.tv?.field) else null
        field.visibility = if (res != null) View.VISIBLE else View.GONE
        if (res != null) field.setText(res)
        // A secret field on the TV (password / subscription details) takes no phone text at all.
        val secret = s.connected && s.tv?.field == "password"
        sendBtn.isEnabled = !secret
        sendEnterBtn.isEnabled = !secret
    }
}
