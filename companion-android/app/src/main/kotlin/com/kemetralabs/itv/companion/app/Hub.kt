package com.kemetralabs.itv.companion.app

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.kemetralabs.itv.companion.logic.Inputs
import com.kemetralabs.itv.companion.logic.LanAddress
import com.kemetralabs.itv.companion.logic.Msg
import com.kemetralabs.itv.companion.logic.PairCodec
import com.kemetralabs.itv.companion.logic.Session
import com.kemetralabs.itv.companion.logic.Snapshot
import com.kemetralabs.itv.companion.protocol.CompanionServer
import com.kemetralabs.itv.companion.protocol.Limits
import com.kemetralabs.itv.companion.protocol.PairedTv
import com.kemetralabs.itv.companion.protocol.PhoneEngine
import java.net.InetAddress
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * The phone side of one TV connection for the whole process: the protocol engine, the WebSocket server (only
 * while [CompanionService] runs) and the [Session] the screens observe.
 *
 * Threads: socket writes and server start/stop run on one background thread ([io]); observers are called on
 * the main thread. Nothing here blocks the main thread on the network.
 */
class Hub(private val ctx: Context) {
    private val main = Handler(Looper.getMainLooper())
    private val io: ExecutorService = Executors.newSingleThreadExecutor { r -> Thread(r, "itv-io").also { it.isDaemon = true } }
    private val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private val store = PrefsPairStore(prefs)
    private val observers = LinkedHashSet<(Snapshot) -> Unit>() // main thread only
    private var lastShownSeq = 0
    private var server: CompanionServer? = null // io thread only

    val session = Session { s -> main.post { for (o in observers.toList()) o(s) } }
    private val engine: PhoneEngine

    init {
        val id = PairCodec.phoneId(prefs.getString(KEY_PHONE_ID, null))
        prefs.edit().putString(KEY_PHONE_ID, id).apply()
        engine = PhoneEngine(id, Inputs.phoneName(Build.MODEL), store, session)
    }

    val snapshot: Snapshot get() = session.snapshot

    fun observe(o: (Snapshot) -> Unit) { observers.add(o); o(session.snapshot) }
    fun unobserve(o: (Snapshot) -> Unit) { observers.remove(o) }

    /** The pending message, once (so only the screen in front shows it). Main thread. */
    fun takeMessage(s: Snapshot): Msg? {
        val m = s.message ?: return null
        if (s.messageSeq == lastShownSeq) return null
        lastShownSeq = s.messageSeq
        session.consumeMessage()
        return m
    }

    /**
     * Runs [body] on [io]. Nothing may escape: on Android an exception that leaves an executor's Runnable reaches
     * the default uncaught-exception handler, which kills the app (and the foreground service with it).
     */
    private fun bg(onError: () -> Unit = { session.show(Msg.NOT_SENT) }, body: () -> Unit) = io.execute {
        try { body() } catch (e: Exception) { try { onError() } catch (_: Exception) { } }
    }

    /** Starts listening on the Wi-Fi address; [done] (main thread) gets false when there is no LAN address. */
    fun start(done: (Boolean) -> Unit) = bg({ session.show(Msg.FAILED); main.post { done(false) } }) {
        val ok = startNow()
        main.post { done(ok) }
    }

    private fun startNow(): Boolean {
        if (server != null) return true
        val address = Net.lanAddress(ctx)
        if (address == null) { session.noWifi(); return false }
        return try {
            val s = CompanionServer(InetAddress.getByName(address), Limits.DEFAULT_PORT, engine)
            val port = s.start()
            server = s
            session.listening(LanAddress.display(address, port))
            true
        } catch (e: Exception) {
            session.stopped()
            session.show(Msg.FAILED)
            false
        }
    }

    fun stop() = bg({ server = null; session.stopped() }) {
        val s = server ?: return@bg // keeps a "no Wi-Fi" state visible after a failed start
        server = null
        s.stop()
        session.stopped()
    }

    /**
     * The network changed (called by [CompanionService]'s network callback). While listening, checks that the
     * bound address is still this phone's LAN address: if it changed, listens again on the new one (the screen
     * and the notification show the new address); if there is none, stops and calls [lost] on the main thread.
     */
    fun networkChanged(lost: () -> Unit) = bg({}) {
        val s = server ?: return@bg
        val now = Net.lanAddress(ctx)
        when (LanAddress.change(s.address, now)) {
            LanAddress.Change.KEEP -> {}
            LanAddress.Change.REBIND -> {
                server = null
                s.stop()
                if (!startNow()) main.post(lost)
            }
            LanAddress.Change.LOST -> {
                server = null
                s.stop()
                session.noWifi()
                main.post(lost)
            }
        }
    }

    private fun send(op: (PhoneEngine) -> Long?) {
        if (!session.snapshot.connected) { session.show(Msg.NOT_CONNECTED); return }
        bg { if (op(engine) == null) session.show(Msg.NOT_SENT) }
    }

    fun key(k: String) = send { it.key(k) }
    fun text(s: String, submit: Boolean) {
        // Secret fields (password / subscription details) are never typed from the phone: the link is not
        // encrypted. The engine refuses too; this check is what gives the user the clear message.
        if (session.snapshot.tv?.field == "password") { session.show(Msg.SECRET_BLOCKED); return }
        send { it.text(s, submit) }
    }
    fun play(id: String) = send { it.play(id) }
    fun fav(id: String, on: Boolean) = send { it.fav(id, on) }
    fun myList(id: String, on: Boolean) = send { it.myList(id, on) }
    fun search(q: String) { session.searching(q); send { it.search(q) } }

    fun submitCode(raw: String) {
        val code = Inputs.pairingCode(raw)
        if (code == null) { session.show(Msg.CODE_BAD_FORMAT); return }
        bg { session.show(Msg.ofCodeResult(engine.submitCode(code))) }
    }

    /** Paired TVs and the id of the connected one (if any), delivered on the main thread. */
    fun loadPaired(done: (List<PairedTv>, String?) -> Unit) = bg({ main.post { done(emptyList(), null) } }) {
        val list = store.all()
        val connected = engine.connectedTvId
        main.post { done(list, connected) }
    }

    /** Forgets a TV (drops its token; closes the session if it is the connected one). */
    fun forget(tvId: String, done: () -> Unit) = bg({ session.show(Msg.FAILED); main.post(done) }) {
        engine.forget(tvId)
        main.post(done)
    }

    companion object {
        private const val PREFS = "companion"
        private const val KEY_PHONE_ID = "phone_id"
    }
}
