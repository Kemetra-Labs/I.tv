package com.kemetralabs.itv.companion.app

import android.content.SharedPreferences
import com.kemetralabs.itv.companion.logic.PairCodec
import com.kemetralabs.itv.companion.protocol.PairStore
import com.kemetralabs.itv.companion.protocol.PairedTv

/**
 * Paired TVs in the app's private SharedPreferences (not readable by other apps; excluded from backup and
 * device transfer by data_extraction_rules.xml). Not wrapped with the Android Keystore: see README "Limits".
 */
class PrefsPairStore(private val prefs: SharedPreferences) : PairStore {
    @Synchronized override fun all(): List<PairedTv> = PairCodec.decode(prefs.getString(KEY, null))

    @Synchronized override fun put(tv: PairedTv) {
        val list = listOf(tv) + all().filter { it.tvId != tv.tvId }
        prefs.edit().putString(KEY, PairCodec.encode(list)).apply()
    }

    @Synchronized override fun remove(tvId: String) {
        prefs.edit().putString(KEY, PairCodec.encode(all().filter { it.tvId != tvId })).apply()
    }

    private companion object { const val KEY = "paired_tvs" }
}
