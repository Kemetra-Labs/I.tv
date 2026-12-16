package com.kemetralabs.itv.companion.protocol

/** Milliseconds clock, injectable for tests. */
fun interface Clock { fun now(): Long }

object SystemClock : Clock { override fun now(): Long = System.currentTimeMillis() }

/** Token bucket: [burst] tokens, refilled at [perSecond] tokens per second. Not thread-safe (callers lock). */
class TokenBucket(private val burst: Double, private val perSecond: Double, private val clock: Clock) {
    private var tokens = burst
    private var at = clock.now()

    fun take(): Boolean {
        val now = clock.now()
        if (now > at) {
            tokens = minOf(burst, tokens + (now - at) * perSecond / 1000.0)
            at = now
        }
        if (tokens >= 1.0) { tokens -= 1.0; return true }
        return false
    }
}

/**
 * Per-class limits from docs/COMPANION-PROTOCOL.md "Rate limits". [take] returns false when the message must
 * be dropped; [abusive] turns true when more than [abuseDrops] messages were dropped within [abuseWindowMs].
 */
class RateLimiter(private val classes: Map<String, Pair<Double, Double>>, private val classOf: (String) -> String?,
                  private val clock: Clock, private val abuseDrops: Int = 50, private val abuseWindowMs: Long = 10_000) {
    private val buckets = HashMap<String, TokenBucket>()
    private val drops = ArrayDeque<Long>()

    fun take(type: String): Boolean {
        val cls = classOf(type) ?: return true
        val (burst, rate) = classes[cls] ?: return true
        val ok = buckets.getOrPut(cls) { TokenBucket(burst, rate, clock) }.take()
        if (!ok) {
            val now = clock.now()
            drops.addLast(now)
            while (drops.isNotEmpty() && now - drops.first() > abuseWindowMs) drops.removeFirst()
        }
        return ok
    }

    val abusive: Boolean get() = drops.size > abuseDrops

    companion object {
        /** What the TV enforces on phone operations (the phone keeps under the same numbers). */
        fun tvInbound(clock: Clock) = RateLimiter(
            mapOf("key" to (20.0 to 10.0), "text" to (3.0 to 1.0), "act" to (5.0 to 1.0), "misc" to (5.0 to 1.0)),
            { t -> when (t) { "key" -> "key"; "text", "search" -> "text"; "play", "fav", "mylist" -> "act"; "get", "hb" -> "misc"; else -> "misc" } },
            clock, abuseDrops = 50)

        /** What the phone enforces on TV messages. */
        fun phoneInbound(clock: Clock) = RateLimiter(
            mapOf("state" to (10.0 to 4.0), "results" to (3.0 to 1.0), "res" to (40.0 to 20.0), "misc" to (5.0 to 1.0)),
            { t -> when (t) { "state" -> "state"; "results" -> "results"; "res" -> "res"; else -> "misc" } },
            clock, abuseDrops = 100)
    }
}
