package com.kemetralabs.itv.companion.app

import android.app.AlertDialog
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.BaseAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.ListView
import android.widget.TextView
import com.kemetralabs.itv.companion.R
import com.kemetralabs.itv.companion.logic.Inputs
import com.kemetralabs.itv.companion.logic.Snapshot
import com.kemetralabs.itv.companion.protocol.ResultItem

/**
 * Search screen: the TV searches its own catalog for its current profile and sends back titles and ids only.
 * Posters are not loaded (the app makes no internet requests). Tap plays on the TV; touch and hold for more.
 */
class SearchActivity : HubActivity() {
    private lateinit var status: TextView
    private lateinit var query: EditText
    private lateinit var empty: TextView
    private var items: List<ResultItem> = emptyList()
    private val adapter = ResultsAdapter()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_search)
        Ui.edgeToEdge(this, findViewById(R.id.root))
        status = findViewById(R.id.status)
        query = findViewById(R.id.query)
        empty = findViewById(R.id.empty)
        val list = findViewById<ListView>(R.id.list)
        list.adapter = adapter
        list.setOnItemClickListener { _, _, pos, _ -> items.getOrNull(pos)?.let { hub.play(it.id) } }
        list.setOnItemLongClickListener { _, _, pos, _ -> items.getOrNull(pos)?.let { actions(it) }; true }
        findViewById<Button>(R.id.go).setOnClickListener { search() }
        query.setOnEditorActionListener { _, action, _ ->
            if (action == EditorInfo.IME_ACTION_SEARCH) { search(); true } else false
        }
    }

    private fun search() {
        val q = Inputs.query(query.text.toString()) ?: return
        hub.search(q)
        getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(query.windowToken, 0)
    }

    private fun actions(item: ResultItem) {
        val labels = arrayOf(getString(R.string.action_play), getString(R.string.action_fav_add), getString(R.string.action_fav_remove),
            getString(R.string.action_list_add), getString(R.string.action_list_remove))
        AlertDialog.Builder(this)
            .setTitle(item.title)
            .setItems(labels) { _, which ->
                when (which) {
                    0 -> hub.play(item.id)
                    1 -> hub.fav(item.id, true)
                    2 -> hub.fav(item.id, false)
                    3 -> hub.myList(item.id, true)
                    4 -> hub.myList(item.id, false)
                }
            }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }

    override fun render(s: Snapshot) {
        status.text = if (s.connected) Ui.status(this, s) else getString(R.string.not_connected)
        val r = s.results
        items = r?.items ?: emptyList()
        adapter.notifyDataSetChanged()
        empty.visibility = if (r != null && r.items.isEmpty()) View.VISIBLE else View.GONE
    }

    private inner class ResultsAdapter : BaseAdapter() {
        override fun getCount(): Int = items.size
        override fun getItem(position: Int): Any = items[position]
        override fun getItemId(position: Int): Long = position.toLong()
        override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
            val v = convertView ?: layoutInflater.inflate(R.layout.item_two_line, parent, false)
            val it = items[position]
            v.findViewById<TextView>(R.id.line1).text = it.title
            val kind = getString(Ui.kindRes(it.kind))
            v.findViewById<TextView>(R.id.line2).text = if (it.year != null) "$kind · ${it.year}" else kind
            return v
        }
    }
}
