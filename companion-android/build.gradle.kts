// Plugin versions live here so every module loads the same Kotlin Gradle plugin (one classloader).
// AGP is put on the classpath only when :app is included (an Android SDK is present), so :protocol builds
// on a machine that cannot reach the Android SDK.
//
// Versions (checked 2026-12-15, see README.md "Versions"): AGP 8.13.2 is the newest AGP line that runs on the
// Gradle 8.14.3 wrapper (AGP 9.x needs Gradle 9); Kotlin 2.3.21 (supported by AGP 8.13.2's R8).
buildscript {
    val withAndroid = (gradle as ExtensionAware).extra.has("itvAndroidSdk") &&
        ((gradle as ExtensionAware).extra["itvAndroidSdk"] as String).isNotEmpty()
    repositories {
        google {
            // Only Android artifacts come from Google's repository.
            content { includeGroupByRegex("com\\.android.*|androidx.*|com\\.google.*") }
        }
        mavenCentral()
        gradlePluginPortal()
    }
    dependencies {
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.3.21")
        if (withAndroid) classpath("com.android.tools.build:gradle:8.13.2")
    }
}
