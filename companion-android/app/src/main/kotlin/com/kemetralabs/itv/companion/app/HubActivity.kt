package com.kemetralabs.itv.companion.app

import android.app.Activity
import android.widget.Toast
import com.kemetralabs.itv.companion.logic.Snapshot

/** Base screen: observes the [Hub] while visible and shows its messages as toasts. */
abstract class HubActivity : Activity() {
    protected val hub: Hub get() = applicationContext.hub

    private val observer: (Snapshot) -> Unit = { s ->
        render(s)
        hub.takeMessage(s)?.let { Toast.makeText(this, Ui.res(it), Toast.LENGTH_SHORT).show() }
    }

    override fun onStart() {
        super.onStart()
        hub.observe(observer)
    }

    override fun onStop() {
        hub.unobserve(observer)
        super.onStop()
    }

    protected abstract fun render(s: Snapshot)
}
