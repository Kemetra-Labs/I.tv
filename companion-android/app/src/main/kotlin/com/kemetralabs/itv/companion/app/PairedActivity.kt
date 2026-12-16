package com.kemetralabs.itv.companion.app

import android.app.AlertDialog
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.ListView
import android.widget.TextView
import com.kemetralabs.itv.companion.R
import com.kemetralabs.itv.companion.logic.Snapshot
import com.kemetralabs.itv.companion.protocol.PairedTv
import java.text.DateFormat
import java.util.Date

/** Paired TVs: tap one to forget it (the phone drops the token; the TV keeps its own list, revoked there). */
class PairedActivity : HubActivity() {
    private var tvs: List<PairedTv> = emptyList()
    private var connectedId: String? = null
    private lateinit var empty: TextView
    private val adapter = PairedAdapter()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_paired)
        Ui.edgeToEdge(this, findViewById(R.id.root))
        empty = findViewById(R.id.empty)
        val list = findViewById<ListView>(R.id.list)
        list.adapter = adapter
        list.setOnItemClickListener { _, _, pos, _ -> tvs.getOrNull(pos)?.let { confirmForget(it) } }
    }

    private fun reload() = hub.loadPaired { list, connected ->
        tvs = list
        connectedId = connected
        adapter.notifyDataSetChanged()
        empty.visibility = if (list.isEmpty()) View.VISIBLE else View.GONE
    }

    private fun confirmForget(tv: PairedTv) {
        AlertDialog.Builder(this)
            .setMessage(getString(R.string.forget_confirm, tv.name))
            .setPositiveButton(R.string.forget) { _, _ -> hub.forget(tv.tvId) { reload() } }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }

    override fun render(s: Snapshot) { reload() }

    private inner class PairedAdapter : BaseAdapter() {
        override fun getCount(): Int = tvs.size
        override fun getItem(position: Int): Any = tvs[position]
        override fun getItemId(position: Int): Long = position.toLong()
        override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
            val v = convertView ?: layoutInflater.inflate(R.layout.item_two_line, parent, false)
            val tv = tvs[position]
            v.findViewById<TextView>(R.id.line1).text = tv.name
            v.findViewById<TextView>(R.id.line2).text = if (tv.tvId == connectedId) getString(R.string.paired_connected)
                else getString(R.string.paired_since, DateFormat.getDateInstance(DateFormat.MEDIUM).format(Date(tv.pairedAt)))
            return v
        }
    }
}
