package com.kemetralabs.itv.companion.logic

import com.kemetralabs.itv.companion.protocol.Keys
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * A small stand-in for the Android resource linker, because this repository's CI is the first place :app is
 * really compiled (no Android SDK where it was written): every @type/name used by the app's XML and every
 * R.type.name used by its Kotlin code must be defined, and the remote layout's key tags must be the
 * RemoteLayout keys (all in the protocol allowlist, no volume).
 */
class AppResourcesTest {
    private val res = File(System.getProperty("itv.res") ?: "../app/src/main/res")
    private val src = File(res.parentFile, "kotlin")
    private val manifest = File(res.parentFile, "AndroidManifest.xml")

    private fun names(file: File, tag: String): Set<String> =
        Regex("<$tag\\s+name=\"([A-Za-z0-9_.]+)\"").findAll(file.readText()).map { it.groupValues[1] }.toSet()

    private fun files(dir: String): Set<String> =
        (File(res, dir).listFiles() ?: emptyArray()).map { it.name.substringBefore('.') }.toSet()

    private val defined: Map<String, Set<String>> by lazy {
        val layouts = File(res, "layout").listFiles()!!.toList()
        mapOf(
            "string" to names(File(res, "values/strings.xml"), "string"),
            "color" to names(File(res, "values/colors.xml"), "color"),
            "style" to names(File(res, "values/themes.xml"), "style"),
            "drawable" to files("drawable"),
            "mipmap" to files("mipmap-anydpi-v26"),
            "layout" to files("layout"),
            "xml" to files("xml"),
            "id" to layouts.flatMap { f -> Regex("@\\+id/(\\w+)").findAll(f.readText()).map { it.groupValues[1] }.toList() }.toSet(),
        )
    }

    private fun xmlFiles() = res.walkTopDown().filter { it.isFile && it.name.endsWith(".xml") }.toList() + manifest

    @Test fun everyXmlReferenceIsDefined() {
        val bad = ArrayList<String>()
        for (f in xmlFiles()) {
            for (m in Regex("@(string|color|style|drawable|mipmap|layout|xml|id)/([A-Za-z0-9_.]+)").findAll(f.readText())) {
                val (type, name) = m.destructured
                if (name !in defined.getValue(type)) bad.add("${f.name}: @$type/$name")
            }
        }
        assertTrue(bad.isEmpty(), bad.joinToString("\n"))
    }

    @Test fun everyKotlinReferenceIsDefined() {
        val bad = ArrayList<String>()
        val kt = src.walkTopDown().filter { it.isFile && it.name.endsWith(".kt") }.toList()
        assertTrue(kt.size >= 8, "app sources not found under $src")
        for (f in kt) for (m in Regex("\\bR\\.(string|color|style|drawable|mipmap|layout|xml|id)\\.(\\w+)").findAll(f.readText())) {
            val (type, name) = m.destructured
            if (name !in defined.getValue(type)) bad.add("${f.name}: R.$type.$name")
        }
        assertTrue(bad.isEmpty(), bad.joinToString("\n"))
    }

    @Test fun implicitStyleParentsExist() {
        val styles = defined.getValue("style")
        for (s in styles) if (s.contains('.') && s.startsWith("Zezo.")) {
            val parent = s.substringBeforeLast('.')
            assertTrue(parent == "Zezo" || parent in styles, "style $s has no parent $parent")
        }
    }

    @Test fun remoteTagsAreTheRemoteLayoutKeys() {
        val xml = File(res, "layout/activity_remote.xml").readText()
        val tags = Regex("android:tag=\"([A-Z0-9_]+)\"").findAll(xml).map { it.groupValues[1] }.toList()
        assertEquals(tags.size, tags.toSet().size, "duplicate key button")
        assertEquals(RemoteLayout.ALL.map { it.key }.toSet(), tags.toSet())
        assertTrue(tags.all { it in Keys.ALLOWED })
    }

    @Test fun manifestPermissionsAreTheDocumentedOnes() {
        val perms = Regex("uses-permission android:name=\"android\\.permission\\.(\\w+)\"").findAll(manifest.readText()).map { it.groupValues[1] }.toSet()
        assertEquals(setOf("INTERNET", "ACCESS_NETWORK_STATE", "ACCESS_WIFI_STATE", "FOREGROUND_SERVICE",
            "FOREGROUND_SERVICE_CONNECTED_DEVICE", "CHANGE_NETWORK_STATE", "POST_NOTIFICATIONS"), perms)
        val m = manifest.readText()
        assertTrue(m.contains("android:supportsRtl=\"true\""))
        assertTrue(m.contains("android:allowBackup=\"false\""))
        assertTrue(m.contains("android:foregroundServiceType=\"connectedDevice\""))
        assertTrue(!m.contains("RECEIVE_BOOT_COMPLETED"), "never started at boot")
    }
}
