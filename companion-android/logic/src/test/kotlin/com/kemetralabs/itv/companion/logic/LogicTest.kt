package com.kemetralabs.itv.companion.logic

import com.kemetralabs.itv.companion.protocol.CloseCodes
import com.kemetralabs.itv.companion.protocol.Crypto
import com.kemetralabs.itv.companion.protocol.ErrorCodes
import com.kemetralabs.itv.companion.protocol.FakeClock
import com.kemetralabs.itv.companion.protocol.Keys
import com.kemetralabs.itv.companion.protocol.MemoryPairStore
import com.kemetralabs.itv.companion.protocol.PairedTv
import com.kemetralabs.itv.companion.protocol.PhoneEngine
import com.kemetralabs.itv.companion.protocol.Pump
import com.kemetralabs.itv.companion.protocol.ResultItem
import com.kemetralabs.itv.companion.protocol.Results
import com.kemetralabs.itv.companion.protocol.TvRef
import java.io.File
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class InputsTest {
    @Test fun pairingCodeAcceptsArabicDigitsAndSeparators() {
        assertEquals("493027", Inputs.pairingCode("493027"))
        assertEquals("493027", Inputs.pairingCode(" 493 027 "))
        assertEquals("493027", Inputs.pairingCode("493-027"))
        assertEquals("493027", Inputs.pairingCode("٤٩٣٠٢٧"))
        assertEquals("493027", Inputs.pairingCode("۴۹۳۰۲۷"))
        for (bad in listOf("", "49302", "4930271", "49302a", "４９３０２７", "493027\u202E", "49 30 2")) assertNull(Inputs.pairingCode(bad), bad)
    }

    @Test fun textIsCleaned() {
        assertEquals("a b c", Inputs.cleanText("a\nb\tc"))
        assertEquals("abc", Inputs.cleanText("a\u0000b\u202Ec"))
        assertEquals("مرحبا 😀", Inputs.cleanText("مرحبا 😀"))
        assertEquals("x", Inputs.cleanText("x\ud800"))
        assertTrue(Inputs.textFits("x".repeat(1024))); assertTrue(!Inputs.textFits("x".repeat(1025)))
        assertEquals("news", Inputs.query("  news \n"))
        assertNull(Inputs.query("   ")); assertNull(Inputs.query("q".repeat(101)))
    }

    @Test fun phoneName() {
        assertEquals("Pixel 8", Inputs.phoneName("Pixel 8"))
        assertEquals("Android phone", Inputs.phoneName(null))
        assertEquals("Android phone", Inputs.phoneName("\u0000\u0001"))
        assertEquals(40, Inputs.phoneName("M".repeat(60)).length)
    }
}

class LanAddressTest {
    @Test fun picksPrivateIpv4PreferringWifi() {
        val c = LanAddress::Candidate
        assertEquals("192.168.1.20", LanAddress.pick(listOf(c("10.0.0.5", false, true), c("192.168.1.20", true, true))))
        assertEquals("10.0.0.5", LanAddress.pick(listOf(c("10.0.0.5", false, true))))
        assertNull(LanAddress.pick(listOf(c("127.0.0.1", true, true), c("169.254.3.4", true, true), c("8.8.8.8", true, true), c("fe80::1", true, true))))
        assertNull(LanAddress.pick(listOf(c("192.168.1.20", true, false))))
        assertTrue(LanAddress.isPrivateIpv4("172.31.255.1")); assertTrue(!LanAddress.isPrivateIpv4("172.32.0.1"))
        assertTrue(!LanAddress.isPrivateIpv4("192.168.1.256")); assertTrue(!LanAddress.isPrivateIpv4("192.168.01"))
        assertEquals("192.168.1.20:8765", LanAddress.display("192.168.1.20", 8765))
    }

    @Test fun networkChangeDecision() {
        // Review finding A2: a server bound to an address that is gone must be rebound or stopped.
        assertEquals(LanAddress.Change.KEEP, LanAddress.change("192.168.1.20", "192.168.1.20"))
        assertEquals(LanAddress.Change.REBIND, LanAddress.change("192.168.1.20", "192.168.1.31"))
        assertEquals(LanAddress.Change.LOST, LanAddress.change("192.168.1.20", null))
    }
}

class PairCodecTest {
    @Test fun roundTripAndCorruption() {
        val a = PairedTv("a".repeat(32), "Living room", Crypto.random(32), 1L, 2L)
        val b = PairedTv("b".repeat(32), "غرفة النوم", Crypto.random(32), 3L, 4L)
        val back = PairCodec.decode(PairCodec.encode(listOf(a, b)))
        assertEquals(listOf(a.tvId, b.tvId), back.map { it.tvId })
        assertContentEquals(b.token, back[1].token)
        assertEquals("غرفة النوم", back[1].name)
        assertEquals(emptyList(), PairCodec.decode(null))
        assertEquals(emptyList(), PairCodec.decode("{not json"))
        assertEquals(emptyList(), PairCodec.decode("{\"v\":2,\"tvs\":[]}"))
        // Bad entries are dropped, good ones kept.
        val mixed = "{\"v\":1,\"tvs\":[{\"tv\":\"zz\",\"name\":\"x\",\"token\":\"00\"},{\"tv\":\"${"c".repeat(32)}\",\"name\":\"ok\",\"token\":\"${"1".repeat(64)}\"}]}"
        assertEquals(listOf("c".repeat(32)), PairCodec.decode(mixed).map { it.tvId })
        assertTrue(!PairCodec.encode(listOf(a)).contains("<redacted>"))
        assertTrue(!a.toString().contains(Crypto.hex(a.token)))
    }

    @Test fun phoneId() {
        assertEquals("f".repeat(32), PairCodec.phoneId("f".repeat(32)))
        assertTrue(Crypto.isHex(PairCodec.phoneId(null), 32))
        assertTrue(Crypto.isHex(PairCodec.phoneId("bad"), 32))
    }
}

class SessionTest {
    @Test fun messagesForEveryCode() {
        for (c in ErrorCodes.RESULT + ErrorCodes.HANDSHAKE) assertTrue(Msg.ofCode(c) != Msg.FAILED || c == ErrorCodes.FAILED || c == ErrorCodes.BAD_MESSAGE, c)
        assertEquals(Msg.FAILED, Msg.ofCode("something_new"))
        assertNull(Msg.ofClose(CloseCodes.NORMAL)); assertNull(Msg.ofClose(CloseCodes.GOING_AWAY))
        assertEquals(Msg.ANOTHER_TV, Msg.ofClose(CloseCodes.BUSY))
        assertEquals(Msg.DISCONNECTED, Msg.ofClose(CloseCodes.IDLE))
        for (r in PhoneEngine.CodeResult.entries) assertEquals(r == PhoneEngine.CodeResult.OK, Msg.ofCodeResult(r) == null)
    }

    @Test fun followsTheEngineThroughPairingAndOperations() {
        val seen = ArrayList<Snapshot>()
        val s = Session { seen.add(it) }
        s.listening("192.168.1.20:8765")
        val clock = FakeClock()
        val e = PhoneEngine("0".repeat(32), "Pixel", MemoryPairStore(), s, clock)
        val tv = TvRef(code = "112233", clock = clock)
        val pump = Pump(e, tv).open()
        assertTrue(s.snapshot.waitingForCode)
        assertEquals("Living room TV", s.snapshot.tvName)
        e.submitCode("112233"); pump.flush()
        assertTrue(s.snapshot.connected)
        assertEquals(Msg.DONE, s.snapshot.message)
        assertEquals("home", s.snapshot.tv?.screen)
        assertEquals("192.168.1.20:8765", s.snapshot.address)
        s.searching("film"); e.search("film"); pump.flush()
        assertEquals("The Film", s.snapshot.results?.items?.single()?.title)
        // Results for an older query are ignored.
        s.searching("news")
        s.onResults(Results("film", listOf(ResultItem("x:1", "movie", "Old", null))))
        assertEquals("The Film", s.snapshot.results?.items?.single()?.title)
        // A refused operation shows its message.
        val seq = s.snapshot.messageSeq
        s.onResult(5, false, ErrorCodes.KIDS_BLOCKED)
        assertEquals(Msg.KIDS_BLOCKED, s.snapshot.message); assertEquals(seq + 1, s.snapshot.messageSeq)
        s.consumeMessage(); assertNull(s.snapshot.message)
        // Disconnect clears TV state but keeps listening.
        e.disconnect(CloseCodes.IDLE, "idle")
        assertTrue(!s.snapshot.connected); assertNull(s.snapshot.tv); assertTrue(s.snapshot.listening)
        assertEquals(Msg.DISCONNECTED, s.snapshot.message)
        s.stopped(); assertTrue(!s.snapshot.listening)
        assertTrue(seen.isNotEmpty())
    }

    @Test fun pairingFailureMessageIsNotReplacedByTheClose() {
        val s = Session { }
        val clock = FakeClock()
        val e = PhoneEngine("0".repeat(32), "Pixel", MemoryPairStore(), s, clock)
        val pump = Pump(e, TvRef(code = "111111", clock = clock)).open()
        e.submitCode("111112"); pump.flush()
        assertEquals(Msg.PAIR_FAILED, s.snapshot.message)
    }
}

class RemoteLayoutTest {
    @Test fun onlyAllowedKeysAndNoVolume() {
        assertTrue(RemoteLayout.allAllowed())
        assertTrue(RemoteLayout.ALL.none { it.key.contains("VOL") || it.key.contains("POWER") || it.key.contains("MUTE") })
        assertTrue(Keys.ALLOWED.none { it.contains("VOL") || it.contains("MUTE") || it.contains("POWER") })
        assertEquals(10, RemoteLayout.DIGITS.size)
    }
}

/** values/ and values-ar/ define the same strings with the same placeholders; every Msg and key label exists. */
class StringsParityTest {
    private val res = File(System.getProperty("itv.res") ?: "../app/src/main/res")

    private fun load(dir: String): Map<String, String> {
        val f = File(res, "$dir/strings.xml")
        assertTrue(f.isFile, "missing ${f.path}")
        val doc = javax.xml.parsers.DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(f)
        val nodes = doc.getElementsByTagName("string")
        val out = LinkedHashMap<String, String>()
        for (i in 0 until nodes.length) {
            val el = nodes.item(i) as org.w3c.dom.Element
            if (el.getAttribute("translatable") == "false") continue
            assertTrue(out.put(el.getAttribute("name"), el.textContent) == null, "duplicate ${el.getAttribute("name")} in $dir")
        }
        return out
    }

    private fun placeholders(s: String) = Regex("%\\d\\$[sd]").findAll(s).map { it.value }.sorted().toList()

    @Test fun englishAndArabicMatch() {
        val en = load("values"); val ar = load("values-ar")
        assertEquals(en.keys.sorted(), ar.keys.sorted())
        for ((k, v) in en) {
            assertEquals(placeholders(v), placeholders(ar[k]!!), "placeholders of $k")
            assertTrue(!v.contains("'") || v.contains("\\'"), "unescaped apostrophe in $k")
            assertTrue(ar[k]!!.isNotBlank(), k)
        }
        // The Arabic file really is Arabic (not a copy of the English text).
        val arabic = ar.values.count { v -> v.any { it in '؀'..'ۿ' } }
        assertTrue(arabic >= ar.size - 3, "only $arabic of ${ar.size} Arabic strings contain Arabic letters")
    }

    @Test fun everyMessageAndLabelExists() {
        val en = load("values")
        for (m in Msg.entries) assertTrue(en.containsKey(m.resName), m.resName)
        for (b in RemoteLayout.ALL) if (b.labelRes.isNotEmpty()) assertTrue(en.containsKey(b.labelRes), b.labelRes)
    }

    @Test fun noSecretsOrUrlsInStrings() {
        val all = load("values").values + load("values-ar").values
        assertTrue(all.none { it.contains("http://") || it.contains("https://") })
    }
}
