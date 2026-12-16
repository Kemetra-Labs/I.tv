package com.kemetralabs.itv.companion.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import com.kemetralabs.itv.companion.logic.LanAddress
import java.net.Inet4Address

/** The phone's LAN address: an IPv4 address of a Wi-Fi (or Ethernet) network, never cellular or VPN. */
object Net {
    fun lanAddress(ctx: Context): String? {
        val cm = ctx.getSystemService(ConnectivityManager::class.java) ?: return null
        val out = ArrayList<LanAddress.Candidate>()
        @Suppress("DEPRECATION") val networks = cm.allNetworks
        for (n in networks) {
            val caps = cm.getNetworkCapabilities(n) ?: continue
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue
            val wifi = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
            val ethernet = caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
            if (!wifi && !ethernet) continue
            val lp = cm.getLinkProperties(n) ?: continue
            for (la in lp.linkAddresses) {
                val a = la.address
                if (a is Inet4Address) a.hostAddress?.let { out.add(LanAddress.Candidate(it, wifi)) }
            }
        }
        return LanAddress.pick(out)
    }

    fun wifiEnabled(ctx: Context): Boolean =
        ctx.applicationContext.getSystemService(WifiManager::class.java)?.isWifiEnabled ?: true
}
