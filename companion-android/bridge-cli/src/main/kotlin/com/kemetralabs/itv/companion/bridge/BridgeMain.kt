package com.kemetralabs.itv.companion.bridge

import com.kemetralabs.itv.companion.protocol.Check
import com.kemetralabs.itv.companion.protocol.CompanionServer
import com.kemetralabs.itv.companion.protocol.Crypto
import com.kemetralabs.itv.companion.protocol.Json
import com.kemetralabs.itv.companion.protocol.Keys
import com.kemetralabs.itv.companion.protocol.Limits
import com.kemetralabs.itv.companion.protocol.MemoryPairStore
import com.kemetralabs.itv.companion.protocol.PairStore
import com.kemetralabs.itv.companion.protocol.PairedTv
import com.kemetralabs.itv.companion.protocol.PhoneEngine
import com.kemetralabs.itv.companion.protocol.PhoneListener
import com.kemetralabs.itv.companion.protocol.Results
import com.kemetralabs.itv.companion.protocol.TvState
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.PrintStream
import java.net.InetAddress
import java.nio.file.Files
import java.nio.file.attribute.PosixFilePermissions
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.system.exitProcess

/**
 * Scripted phone for tests (never shipped in the app). It listens like the Android app does, pairs or resumes
 * with the TV that connects, runs a script of operations and prints one JSON object per line on stdout.
 *
 * It never prints the pairing token. With --store, pairings are kept in a plain JSON file (mode 600 where the
 * file system allows it) so a later run can resume: a test tool, not a secure key store.
 */
object Usage {
    val TEXT get() = """bridge-cli: scripted Zezo T.V companion phone (test tool).

Options:
  --host ADDR        address to listen on (default 127.0.0.1)
  --port N           port (default 8765; 0 = any free port)
  --code NNNNNN      pairing code; without it the code is read from stdin (one line) when the TV asks to pair
  --script FILE      operations, one per line, UTF-8 (see below); "-" is not allowed (stdin carries the code)
  --ops "A; B; ..."  operations inline, separated by ';' (non-ASCII text needs a UTF-8 locale; prefer --script)
  --store FILE       keep pairings in FILE (JSON, contains tokens: test use only)
  --name NAME        phone name shown on the TV (default "Bridge CLI")
  --timeout SEC      give up after SEC seconds (default 120)
  --keep-open        after the script, stay connected until the TV closes or the timeout
  --help

Script lines (after the TV is authenticated):
  key K              K in: ${Keys.ALLOWED.joinToString(" ")}
  text S | text+ S   type S into the focused field (text+ also presses Enter)
  search Q           search the TV catalog
  play ID            play a title or channel by catalog id
  fav ID on|off      favorites add/remove     mylist ID on|off   My List add/remove
  get                ask for the TV state
  sleep MS           wait
  await res [CODE]   wait for the answer to the last operation; ok, or the error CODE when given
  await results      wait for search results
  await state SCREEN wait for a state message with that screen
  forget             forget this TV (drops the token) and disconnect
  close              disconnect
  # ...              comment

Output (stdout, JSON lines): listening, phase, paired, pairFailed, sent, res, state, results, closed, error, done.
Exit status: 0 when the script ran and every await passed, 1 otherwise, 2 for usage errors."""
}

/** One parsed script line. */
data class Step(val op: String, val args: List<String>)

object Script {
    /** Parses a script; throws IllegalArgumentException with the line number on any error. */
    fun parse(lines: List<String>): List<Step> {
        val out = ArrayList<Step>()
        lines.forEachIndexed { n, raw ->
            val line = raw.trim()
            if (line.isEmpty() || line.startsWith("#")) return@forEachIndexed
            val sp = line.indexOf(' ')
            val op = if (sp < 0) line else line.substring(0, sp)
            val rest = if (sp < 0) "" else line.substring(sp + 1).trim()
            fun bad(why: String): Nothing = throw IllegalArgumentException("line ${n + 1}: $why: $raw")
            val step = when (op) {
                "key" -> if (rest in Keys.ALLOWED) Step(op, listOf(rest)) else bad("unknown key")
                "text", "text+" -> Step(op, listOf(rest))
                "search" -> if (rest.isNotEmpty()) Step(op, listOf(rest)) else bad("empty query")
                "play" -> if (Check.id(rest)) Step(op, listOf(rest)) else bad("bad id")
                "fav", "mylist" -> {
                    val p = rest.split(Regex("\\s+"))
                    if (p.size == 2 && Check.id(p[0]) && (p[1] == "on" || p[1] == "off")) Step(op, p) else bad("expected ID on|off")
                }
                "get", "forget", "close" -> if (rest.isEmpty()) Step(op, emptyList()) else bad("no arguments expected")
                "sleep" -> rest.toLongOrNull()?.takeIf { it in 0..600_000 }?.let { Step(op, listOf(rest)) } ?: bad("bad milliseconds")
                "await" -> {
                    val p = rest.split(Regex("\\s+"))
                    when {
                        p[0] == "res" && p.size <= 2 -> Step(op, p)
                        p[0] == "results" && p.size == 1 -> Step(op, p)
                        p[0] == "state" && p.size == 2 -> Step(op, p)
                        else -> bad("expected: await res [CODE] | await results | await state SCREEN")
                    }
                }
                else -> bad("unknown operation")
            }
            out.add(step)
        }
        return out
    }
}

/** A pairing store kept in a JSON file. */
class FilePairStore(private val file: File) : PairStore {
    private val mem = MemoryPairStore()
    var phoneId: String? = null
        private set

    init {
        if (file.isFile) {
            val o = Json.parseObject(file.readText(), 4, 1_000_000)
            phoneId = (o["phone"] as? String)?.takeIf { Crypto.isHex(it, 32) }
            for (t in o["tvs"] as? List<*> ?: emptyList<Any?>()) {
                val m = t as? Map<*, *> ?: continue
                val id = m["tv"] as? String ?: continue
                val tok = m["token"] as? String ?: continue
                if (!Crypto.isHex(id, 32) || !Crypto.isHex(tok, 64)) continue
                mem.put(PairedTv(id, (m["name"] as? String) ?: "TV", Crypto.unhex(tok), (m["pairedAt"] as? Long) ?: 0L, (m["lastSeen"] as? Long) ?: 0L))
            }
        }
    }

    fun ensurePhoneId(): String = phoneId ?: Crypto.randomHex(16).also { phoneId = it; save() }

    override fun all(): List<PairedTv> = mem.all()
    override fun put(tv: PairedTv) { mem.put(tv); save() }
    override fun remove(tvId: String) { mem.remove(tvId); save() }

    @Synchronized private fun save() {
        val tvs = mem.all().map { linkedMapOf("tv" to it.tvId, "name" to it.name, "token" to Crypto.hex(it.token), "pairedAt" to it.pairedAt, "lastSeen" to it.lastSeen) }
        val tmp = File(file.path + ".tmp")
        tmp.writeText(Json.write(linkedMapOf("phone" to phoneId, "tvs" to tvs)))
        try { Files.setPosixFilePermissions(tmp.toPath(), PosixFilePermissions.fromString("rw-------")) } catch (_: Exception) { }
        if (!tmp.renameTo(file)) { file.delete(); tmp.renameTo(file) }
    }
}

class Options(
    val host: String = "127.0.0.1",
    val port: Int = Limits.DEFAULT_PORT,
    val code: String? = null,
    val steps: List<Step> = emptyList(),
    val store: File? = null,
    val name: String = "Bridge CLI",
    val timeoutSec: Long = 120,
    val keepOpen: Boolean = false,
) {
    companion object {
        /** Parses arguments; throws IllegalArgumentException on misuse. Returns null for --help. */
        fun parse(args: Array<String>): Options? {
            var host = "127.0.0.1"; var port = Limits.DEFAULT_PORT; var code: String? = null
            var steps: List<Step> = emptyList(); var store: File? = null; var name = "Bridge CLI"
            var timeout = 120L; var keep = false
            var i = 0
            fun value(): String { require(i + 1 < args.size) { "${args[i]} needs a value" }; i++; return args[i] }
            while (i < args.size) {
                when (args[i]) {
                    "--help", "-h" -> return null
                    "--host" -> host = value()
                    "--port" -> port = value().toIntOrNull()?.takeIf { it in 0..65535 } ?: throw IllegalArgumentException("bad --port")
                    "--code" -> code = value().also { require(Check.code(it)) { "--code must be 6 digits" } }
                    "--script" -> { val f = value(); require(f != "-") { "--script - is not supported" }; steps = Script.parse(File(f).readLines()) }
                    "--ops" -> steps = Script.parse(value().split(';'))
                    "--store" -> store = File(value())
                    "--name" -> name = value().also { require(Check.name(it)) { "bad --name" } }
                    "--timeout" -> timeout = value().toLongOrNull()?.takeIf { it in 1..3600 } ?: throw IllegalArgumentException("bad --timeout")
                    "--keep-open" -> keep = true
                    else -> throw IllegalArgumentException("unknown option ${args[i]}")
                }
                i++
            }
            return Options(host, port, code, steps, store, name, timeout, keep)
        }
    }
}

/** Runs one bridge session. [codeSource] supplies the pairing code when --code was not given. */
class Bridge(private val opt: Options, private val out: PrintStream, private val codeSource: () -> String?) {
    private val events = LinkedBlockingQueue<Map<String, Any?>>()
    @Volatile private var closed = false

    private fun emit(m: Map<String, Any?>) { synchronized(out) { out.println(Json.write(m)); out.flush() } }

    private val listener = object : PhoneListener {
        override fun onPhase(phase: PhoneEngine.Phase, tvName: String?) { ev(linkedMapOf("ev" to "phase", "phase" to phase.name, "tv" to tvName)) }
        override fun onPairFailed(reason: String) { ev(linkedMapOf("ev" to "pairFailed", "reason" to reason)) }
        override fun onPaired(tv: PairedTv) { ev(linkedMapOf("ev" to "paired", "tv" to tv.tvId, "name" to tv.name)) }
        override fun onState(state: TvState) { ev(linkedMapOf("ev" to "state", "screen" to state.screen, "field" to state.field, "playing" to state.playing, "kids" to state.kids)) }
        override fun onResults(results: Results) { ev(linkedMapOf("ev" to "results", "q" to results.query, "n" to results.items.size.toLong(),
            "items" to results.items.map { linkedMapOf("id" to it.id, "k" to it.kind, "title" to it.title) })) }
        override fun onResult(to: Long, ok: Boolean, code: String?) { ev(linkedMapOf("ev" to "res", "to" to to, "ok" to ok, "code" to code)) }
        override fun onClosed(code: Int, reason: String) { ev(linkedMapOf("ev" to "closed", "code" to code.toLong(), "reason" to reason)) }
    }

    private fun ev(m: Map<String, Any?>) { emit(m); events.add(m) }

    /** Returns the exit status. */
    fun run(): Int {
        val fileStore = opt.store?.let { FilePairStore(it) }
        val store: PairStore = fileStore ?: MemoryPairStore()
        val phoneId = fileStore?.ensurePhoneId() ?: Crypto.randomHex(16)
        val engine = PhoneEngine(phoneId, opt.name, store, listener)
        val server = CompanionServer(InetAddress.getByName(opt.host), opt.port, engine, portTries = 1)
        val port = server.start()
        emit(linkedMapOf("ev" to "listening", "host" to opt.host, "port" to port.toLong(), "path" to Limits.PATH))
        val deadline = System.currentTimeMillis() + opt.timeoutSec * 1000
        var ok = false
        try {
            ok = session(engine, deadline)
        } catch (e: Exception) {
            emit(linkedMapOf("ev" to "error", "message" to (e.message ?: e.javaClass.simpleName)))
        } finally {
            server.stop()
        }
        emit(linkedMapOf("ev" to "done", "ok" to ok))
        return if (ok) 0 else 1
    }

    private fun next(deadline: Long): Map<String, Any?>? {
        val left = deadline - System.currentTimeMillis()
        if (left <= 0) return null
        val m = events.poll(left, TimeUnit.MILLISECONDS) ?: return null
        if (m["ev"] == "closed") closed = true
        return m
    }

    private fun session(engine: PhoneEngine, deadline: Long): Boolean {
        // Wait for authentication (pairing or resume).
        while (true) {
            val m = next(deadline) ?: run { emit(linkedMapOf("ev" to "error", "message" to "timeout waiting for the TV")); return false }
            if (m["ev"] == "pairFailed") return false
            if (m["ev"] == "closed") return false
            if (m["ev"] == "phase" && m["phase"] == "WAIT_CODE") {
                val code = opt.code ?: codeSource()?.trim()
                if (code == null) { emit(linkedMapOf("ev" to "error", "message" to "no pairing code on stdin")); return false }
                val r = engine.submitCode(code)
                if (r != PhoneEngine.CodeResult.OK) { emit(linkedMapOf("ev" to "error", "message" to "code refused: $r")); return false }
            }
            if (m["ev"] == "phase" && m["phase"] == "ACTIVE") break
        }
        var lastCounter: Long? = null
        for (s in opt.steps) {
            if (closed) { emit(linkedMapOf("ev" to "error", "message" to "connection closed before: ${s.op}")); return false }
            when (s.op) {
                "sleep" -> Thread.sleep(s.args[0].toLong())
                "forget" -> { engine.connectedTvId?.let { engine.forget(it) }; return true }
                "close" -> { engine.disconnect(1000, "bridge done"); return true }
                "await" -> if (!await(s.args, lastCounter, deadline)) return false
                else -> {
                    val c = send(engine, s)
                    emit(linkedMapOf("ev" to "sent", "op" to s.op, "c" to c))
                    if (c == null) { emit(linkedMapOf("ev" to "error", "message" to "not sent (invalid or rate limited): ${s.op}")); return false }
                    lastCounter = c
                }
            }
        }
        if (opt.keepOpen) while (!closed && next(deadline) != null) { /* keep printing events */ }
        return true
    }

    private fun send(e: PhoneEngine, s: Step): Long? = when (s.op) {
        "key" -> e.key(s.args[0])
        "text" -> e.text(s.args[0], false)
        "text+" -> e.text(s.args[0], true)
        "search" -> e.search(s.args[0])
        "play" -> e.play(s.args[0])
        "fav" -> e.fav(s.args[0], s.args[1] == "on")
        "mylist" -> e.myList(s.args[0], s.args[1] == "on")
        "get" -> e.requestState()
        else -> null
    }

    private fun await(args: List<String>, last: Long?, deadline: Long): Boolean {
        while (true) {
            val m = next(deadline) ?: run { emit(linkedMapOf("ev" to "error", "message" to "timeout: await ${args.joinToString(" ")}")); return false }
            if (m["ev"] == "closed") { emit(linkedMapOf("ev" to "error", "message" to "closed during await")); return false }
            when (args[0]) {
                "res" -> if (m["ev"] == "res" && m["to"] == last) {
                    val want = args.getOrNull(1)
                    val pass = if (want == null) m["ok"] == true else m["ok"] == false && m["code"] == want
                    if (!pass) emit(linkedMapOf("ev" to "error", "message" to "unexpected answer to ${last}: ok=${m["ok"]} code=${m["code"]}"))
                    return pass
                }
                "results" -> if (m["ev"] == "results") return true
                "state" -> if (m["ev"] == "state" && m["screen"] == args[1]) return true
            }
        }
    }

}

fun main(args: Array<String>) {
    val opt = try { Options.parse(args) } catch (e: Exception) {
        System.err.println("bridge-cli: ${e.message}\n(run with --help)"); exitProcess(2)
    }
    if (opt == null) { println(Usage.TEXT); return }
    val stdin = BufferedReader(InputStreamReader(System.`in`, Charsets.UTF_8))
    // JSON lines are always UTF-8, whatever the locale (JDK 18+ would otherwise use the native encoding and
    // print Arabic titles as '?'). Command-line arguments are decoded by the JVM with the locale's charset:
    // pass non-ASCII text with --script (read as UTF-8) or run under a UTF-8 locale (LANG=C.UTF-8).
    val out = PrintStream(java.io.FileOutputStream(java.io.FileDescriptor.out), true, "UTF-8")
    exitProcess(Bridge(opt, out) { stdin.readLine() }.run())
}
