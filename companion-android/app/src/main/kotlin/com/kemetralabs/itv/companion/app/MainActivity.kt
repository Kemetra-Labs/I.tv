package com.kemetralabs.itv.companion.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import com.kemetralabs.itv.companion.R
import com.kemetralabs.itv.companion.logic.Snapshot
import com.kemetralabs.itv.companion.protocol.PhoneEngine

/** Connect screen: start/stop listening, the address to type on the TV, the pairing code. */
class MainActivity : HubActivity() {
    private lateinit var status: TextView
    private lateinit var addressBox: View
    private lateinit var address: TextView
    private lateinit var startStop: Button
    private lateinit var codeBox: View
    private lateinit var code: EditText
    private lateinit var pair: Button
    private lateinit var notifNote: TextView
    private var askedNotifications = false
    private var lastPhase = PhoneEngine.Phase.IDLE

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        Ui.edgeToEdge(this, findViewById(R.id.root))
        status = findViewById(R.id.status)
        addressBox = findViewById(R.id.addressBox)
        address = findViewById(R.id.address)
        startStop = findViewById(R.id.startStop)
        codeBox = findViewById(R.id.codeBox)
        code = findViewById(R.id.code)
        pair = findViewById(R.id.pair)
        notifNote = findViewById(R.id.notifNote)

        startStop.setOnClickListener {
            if (hub.snapshot.listening) CompanionService.stop(this)
            else { askNotifications(); CompanionService.start(this) }
        }
        pair.setOnClickListener { hub.submitCode(code.text.toString()) }
        code.setOnEditorActionListener { _, action, _ ->
            if (action == EditorInfo.IME_ACTION_DONE) { hub.submitCode(code.text.toString()); true } else false
        }
        findViewById<Button>(R.id.openRemote).setOnClickListener { startActivity(Intent(this, RemoteActivity::class.java)) }
        findViewById<Button>(R.id.openKeyboard).setOnClickListener { startActivity(Intent(this, KeyboardActivity::class.java)) }
        findViewById<Button>(R.id.openSearch).setOnClickListener { startActivity(Intent(this, SearchActivity::class.java)) }
        findViewById<Button>(R.id.openPaired).setOnClickListener { startActivity(Intent(this, PairedActivity::class.java)) }
    }

    override fun onResume() {
        super.onResume()
        val denied = Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        notifNote.visibility = if (denied && askedNotifications) View.VISIBLE else View.GONE
    }

    private fun askNotifications() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            askedNotifications = true
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFICATIONS)
        }
    }

    override fun render(s: Snapshot) {
        status.text = Ui.status(this, s)
        addressBox.visibility = if (s.listening && s.address != null) View.VISIBLE else View.GONE
        address.text = s.address ?: ""
        startStop.setText(if (s.listening) R.string.stop_listening else R.string.start_listening)
        val pairing = s.phase == PhoneEngine.Phase.WAIT_CODE || s.phase == PhoneEngine.Phase.PAIRING
        codeBox.visibility = if (pairing) View.VISIBLE else View.GONE
        pair.isEnabled = s.phase == PhoneEngine.Phase.WAIT_CODE
        // A new pairing request starts with an empty field; a finished one does not keep the code on screen.
        if (s.phase != lastPhase && (s.phase == PhoneEngine.Phase.ACTIVE || s.phase == PhoneEngine.Phase.IDLE ||
                (s.phase == PhoneEngine.Phase.WAIT_CODE && lastPhase != PhoneEngine.Phase.PAIRING))) code.text.clear()
        if (s.phase == PhoneEngine.Phase.WAIT_CODE && lastPhase != PhoneEngine.Phase.WAIT_CODE) code.requestFocus()
        lastPhase = s.phase
    }

    private companion object { const val REQ_NOTIFICATIONS = 1 }
}
