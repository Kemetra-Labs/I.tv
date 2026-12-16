package com.kemetralabs.itv.companion.protocol

/**
 * A small strict JSON reader/writer (RFC 8259) so the protocol needs no third-party library.
 *
 * Reader: objects become LinkedHashMap<String, Any?>, arrays List<Any?>, integers Long (when they fit and
 * have no fraction/exponent), other numbers Double, plus String, Boolean and null. It rejects duplicate
 * keys, nesting deeper than [maxDepth], input longer than [maxChars], lone surrogates in \u escapes,
 * raw control characters in strings, and any trailing text.
 */
class JsonException(message: String) : Exception(message)

object Json {
    fun parse(text: String, maxDepth: Int = 8, maxChars: Int = Limits.MAX_MESSAGE_CHARS): Any? {
        if (text.length > maxChars) throw JsonException("too long")
        val r = Reader(text, maxDepth)
        r.ws()
        val v = r.value(0)
        r.ws()
        if (r.pos != text.length) throw JsonException("trailing data")
        return v
    }

    /** Parses and requires a JSON object. */
    @Suppress("UNCHECKED_CAST")
    fun parseObject(text: String, maxDepth: Int = 8, maxChars: Int = Limits.MAX_MESSAGE_CHARS): Map<String, Any?> =
        parse(text, maxDepth, maxChars) as? Map<String, Any?> ?: throw JsonException("not an object")

    fun write(v: Any?): String = StringBuilder().also { w(it, v) }.toString()

    private fun w(sb: StringBuilder, v: Any?) {
        when (v) {
            null -> sb.append("null")
            is String -> str(sb, v)
            is Boolean -> sb.append(if (v) "true" else "false")
            is Int, is Long, is Short, is Byte -> sb.append(v.toString())
            is Double -> { require(v.isFinite()) { "non-finite number" }; sb.append(v.toString()) }
            is Map<*, *> -> {
                sb.append('{')
                var first = true
                for ((k, value) in v) {
                    if (!first) sb.append(',')
                    first = false
                    str(sb, k as String); sb.append(':'); w(sb, value)
                }
                sb.append('}')
            }
            is List<*> -> {
                sb.append('[')
                for (i in v.indices) { if (i > 0) sb.append(','); w(sb, v[i]) }
                sb.append(']')
            }
            else -> throw IllegalArgumentException("unsupported JSON value: ${v::class.java.simpleName}")
        }
    }

    /** Escapes like JavaScript's JSON.stringify: ", \, control characters; other characters raw (UTF-8). */
    private fun str(sb: StringBuilder, s: String) {
        sb.append('"')
        for (c in s) {
            when (c) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                '\b' -> sb.append("\\b")
                '\u000c' -> sb.append("\\f")
                else -> if (c < ' ') {
                    sb.append("\\u").append(String.format("%04x", c.code))
                } else sb.append(c)
            }
        }
        sb.append('"')
    }

    private class Reader(val s: String, val maxDepth: Int) {
        var pos = 0

        fun ws() { while (pos < s.length && (s[pos] == ' ' || s[pos] == '\t' || s[pos] == '\n' || s[pos] == '\r')) pos++ }

        fun value(depth: Int): Any? {
            if (pos >= s.length) throw JsonException("unexpected end")
            return when (val c = s[pos]) {
                '{' -> obj(depth + 1)
                '[' -> arr(depth + 1)
                '"' -> string()
                't' -> lit("true", true)
                'f' -> lit("false", false)
                'n' -> lit("null", null)
                else -> if (c == '-' || c in '0'..'9') number() else throw JsonException("unexpected '$c'")
            }
        }

        fun lit(word: String, v: Any?): Any? {
            if (!s.startsWith(word, pos)) throw JsonException("bad literal")
            pos += word.length
            return v
        }

        fun obj(depth: Int): Map<String, Any?> {
            if (depth > maxDepth) throw JsonException("too deep")
            pos++
            val m = LinkedHashMap<String, Any?>()
            ws()
            if (pos < s.length && s[pos] == '}') { pos++; return m }
            while (true) {
                ws()
                if (pos >= s.length || s[pos] != '"') throw JsonException("expected key")
                val k = string()
                if (m.containsKey(k)) throw JsonException("duplicate key")
                ws()
                if (pos >= s.length || s[pos] != ':') throw JsonException("expected ':'")
                pos++
                ws()
                m[k] = value(depth)
                ws()
                if (pos >= s.length) throw JsonException("unexpected end")
                if (s[pos] == ',') { pos++; continue }
                if (s[pos] == '}') { pos++; return m }
                throw JsonException("expected ',' or '}'")
            }
        }

        fun arr(depth: Int): List<Any?> {
            if (depth > maxDepth) throw JsonException("too deep")
            pos++
            val l = ArrayList<Any?>()
            ws()
            if (pos < s.length && s[pos] == ']') { pos++; return l }
            while (true) {
                ws()
                l.add(value(depth))
                ws()
                if (pos >= s.length) throw JsonException("unexpected end")
                if (s[pos] == ',') { pos++; continue }
                if (s[pos] == ']') { pos++; return l }
                throw JsonException("expected ',' or ']'")
            }
        }

        fun string(): String {
            pos++
            val sb = StringBuilder()
            while (true) {
                if (pos >= s.length) throw JsonException("unterminated string")
                val c = s[pos++]
                when {
                    c == '"' -> return sb.toString()
                    c == '\\' -> {
                        if (pos >= s.length) throw JsonException("bad escape")
                        when (val e = s[pos++]) {
                            '"' -> sb.append('"'); '\\' -> sb.append('\\'); '/' -> sb.append('/')
                            'b' -> sb.append('\b'); 'f' -> sb.append('\u000c'); 'n' -> sb.append('\n')
                            'r' -> sb.append('\r'); 't' -> sb.append('\t')
                            'u' -> {
                                val cp = hex4()
                                if (cp in 0xD800..0xDBFF) {
                                    if (pos + 6 > s.length || s[pos] != '\\' || s[pos + 1] != 'u') throw JsonException("lone surrogate")
                                    pos += 2
                                    val lo = hex4()
                                    if (lo !in 0xDC00..0xDFFF) throw JsonException("lone surrogate")
                                    sb.append(cp.toChar()).append(lo.toChar())
                                } else if (cp in 0xDC00..0xDFFF) {
                                    throw JsonException("lone surrogate")
                                } else sb.append(cp.toChar())
                            }
                            else -> throw JsonException("bad escape '$e'")
                        }
                    }
                    c < ' ' -> throw JsonException("control character in string")
                    else -> sb.append(c)
                }
            }
        }

        fun hex4(): Int {
            if (pos + 4 > s.length) throw JsonException("bad \\u escape")
            var v = 0
            for (i in 0 until 4) {
                val d = Character.digit(s[pos + i], 16)
                if (d < 0) throw JsonException("bad \\u escape")
                v = v * 16 + d
            }
            pos += 4
            return v
        }

        fun number(): Any {
            val start = pos
            if (s[pos] == '-') pos++
            if (pos >= s.length) throw JsonException("bad number")
            if (s[pos] == '0') pos++
            else if (s[pos] in '1'..'9') { while (pos < s.length && s[pos] in '0'..'9') pos++ }
            else throw JsonException("bad number")
            var integer = true
            if (pos < s.length && s[pos] == '.') {
                integer = false; pos++
                if (pos >= s.length || s[pos] !in '0'..'9') throw JsonException("bad number")
                while (pos < s.length && s[pos] in '0'..'9') pos++
            }
            if (pos < s.length && (s[pos] == 'e' || s[pos] == 'E')) {
                integer = false; pos++
                if (pos < s.length && (s[pos] == '+' || s[pos] == '-')) pos++
                if (pos >= s.length || s[pos] !in '0'..'9') throw JsonException("bad number")
                while (pos < s.length && s[pos] in '0'..'9') pos++
            }
            val t = s.substring(start, pos)
            if (t.length > 24) throw JsonException("number too long")
            if (integer) t.toLongOrNull()?.let { return it }
            val d = t.toDouble()
            if (!d.isFinite()) throw JsonException("number out of range")
            return d
        }
    }
}
