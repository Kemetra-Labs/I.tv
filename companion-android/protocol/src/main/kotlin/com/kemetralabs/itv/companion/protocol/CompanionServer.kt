package com.kemetralabs.itv.companion.protocol

import java.net.BindException
import java.net.InetAddress
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * The phone's listening endpoint: [WsServer] bound to one address (the Wi-Fi IPv4 address in the app,
 * 127.0.0.1 in tests and the bridge) feeding one [PhoneEngine], plus a 1-second timer for timeouts.
 * Tries [port] and up to [portTries]-1 following ports when the first is taken.
 */
class CompanionServer(
    private val bind: InetAddress,
    private val port: Int,
    val engine: PhoneEngine,
    private val portTries: Int = 10,
    private val pingMs: Long = Limits.WS_PING_MS,
) {
    private var ws: WsServer? = null
    private var timer: ScheduledExecutorService? = null

    val boundPort: Int get() = ws?.localPort ?: -1
    val address: String get() = bind.hostAddress

    private val handler = object : WsHandler {
        override fun onOpen(conn: WsConnection) { engine.attach(conn) }
        override fun onText(conn: WsConnection, text: String) { engine.onText(conn, text) }
        override fun onClose(conn: WsConnection, code: Int, reason: String) { engine.onTransportClosed(conn, code, reason) }
    }

    @Synchronized fun start(): Int {
        check(ws == null) { "already started" }
        var last: Exception? = null
        for (i in 0 until maxOf(1, portTries)) {
            val p = if (port == 0) 0 else port + i
            val s = WsServer(bind, p, handler, pingMs = pingMs)
            try {
                s.start()
                ws = s
                break
            } catch (e: BindException) {
                last = e
                if (port == 0) break
            }
        }
        val s = ws ?: throw last ?: IllegalStateException("could not bind")
        timer = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "itv-engine-tick").also { it.isDaemon = true } }
            .also { it.scheduleWithFixedDelay({ try { engine.tick() } catch (_: Exception) { } }, 1, 1, TimeUnit.SECONDS) }
        return s.localPort
    }

    /**
     * Stops listening. The listening socket is closed first and directly (never behind the engine's lock), so
     * Stop always takes effect. Then the engine ends its connection (after any message it is handling, so a
     * close it already decided, e.g. 4004, is the one the TV gets), then every socket is closed. Nothing here
     * waits on a peer: [WsConnection] only queues frames, so the engine's lock is never held across socket I/O.
     */
    @Synchronized fun stop() {
        val s = ws
        s?.stopListening()
        timer?.shutdownNow(); timer = null
        engine.disconnect(CloseCodes.GOING_AWAY, "stopped")
        s?.stop(); ws = null
    }
}
