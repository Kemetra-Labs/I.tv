package com.kemetralabs.itv.companion.app

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import com.kemetralabs.itv.companion.R
import com.kemetralabs.itv.companion.logic.Msg
import com.kemetralabs.itv.companion.logic.Snapshot

/**
 * Foreground service (type connectedDevice) that exists only while the user has listening on: started from
 * the Connect screen, stopped by its Stop button or the notification's Stop action. Never started at boot.
 * DEVICE VALIDATION REQUIRED (not run on a phone).
 */
class CompanionService : Service() {
    private var lastAddress: String? = null
    private val observer: (Snapshot) -> Unit = { s ->
        if (s.listening && s.address != lastAddress) {
            lastAddress = s.address
            getSystemService(NotificationManager::class.java)?.notify(NOTIFICATION_ID, notification(s.address))
        }
    }

    /**
     * Watches Wi-Fi/Ethernet networks while listening: when the phone roams, gets a new DHCP lease or loses
     * Wi-Fi, [Hub.networkChanged] rebinds to the new address (screen and notification follow) or stops the
     * service, so it never advertises an address the TV cannot reach. DEVICE VALIDATION REQUIRED.
     */
    private var netCallback: ConnectivityManager.NetworkCallback? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    private fun watchNetwork() {
        if (netCallback != null) return
        val cm = getSystemService(ConnectivityManager::class.java) ?: return
        val recheck = { hub.networkChanged { stopSelf() } }
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = recheck()
            override fun onLost(network: Network) = recheck()
            override fun onLinkPropertiesChanged(network: Network, lp: LinkProperties) = recheck()
        }
        val request = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .addTransportType(NetworkCapabilities.TRANSPORT_ETHERNET)
            .build()
        try {
            cm.registerNetworkCallback(request, cb, mainHandler)
            netCallback = cb
        } catch (e: RuntimeException) {
            // SecurityException or too many callbacks: listening still works, it just will not follow changes.
        }
    }

    private fun unwatchNetwork() {
        val cb = netCallback ?: return
        netCallback = null
        try { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(cb) } catch (_: RuntimeException) { }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        try {
            val n = notification(null)
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
            else startForeground(NOTIFICATION_ID, n)
        } catch (e: Exception) {
            // e.g. ForegroundServiceStartNotAllowedException when not started from the foreground.
            hub.session.show(Msg.FAILED)
            stopSelf()
            return START_NOT_STICKY
        }
        hub.observe(observer)
        hub.start { ok -> if (!ok) stopSelf() else watchNetwork() }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        unwatchNetwork()
        hub.unobserve(observer)
        hub.stop()
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    private fun notification(address: String?): Notification {
        val open = PendingIntent.getActivity(this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop = PendingIntent.getService(this, 1,
            Intent(this, CompanionService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val b = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_companion)
            .setContentTitle(getString(R.string.notif_title))
            .setContentText(if (address != null) getString(R.string.notif_text, address) else getString(R.string.status_waiting_tv))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setColor(getColor(R.color.brand_button))
            .setContentIntent(open)
            .addAction(Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_stop), getString(R.string.notif_stop), stop).build())
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        return b.build()
    }

    companion object {
        const val CHANNEL = "listening"
        const val ACTION_START = "com.kemetralabs.itv.companion.action.START"
        const val ACTION_STOP = "com.kemetralabs.itv.companion.action.STOP"
        private const val NOTIFICATION_ID = 1

        /** Call from a visible activity only (Android 12+ forbids starting it from the background). */
        fun start(ctx: Context) {
            ctx.startForegroundService(Intent(ctx, CompanionService::class.java).setAction(ACTION_START))
        }

        fun stop(ctx: Context) {
            ctx.stopService(Intent(ctx, CompanionService::class.java))
        }
    }
}
