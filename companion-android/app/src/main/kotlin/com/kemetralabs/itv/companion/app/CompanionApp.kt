package com.kemetralabs.itv.companion.app

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import com.kemetralabs.itv.companion.R

/** Holds the one [Hub] of the process and creates the notification channel. No analytics, no crash reporting. */
class CompanionApp : Application() {
    lateinit var hub: Hub
        private set

    override fun onCreate() {
        super.onCreate()
        hub = Hub(this)
        val channel = NotificationChannel(CompanionService.CHANNEL, getString(R.string.notif_channel), NotificationManager.IMPORTANCE_LOW)
        channel.description = getString(R.string.notif_channel_desc)
        channel.setShowBadge(false)
        getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
    }
}

val Context.hub: Hub get() = (applicationContext as CompanionApp).hub
