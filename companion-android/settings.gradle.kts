// Zezo T.V companion (Android). See README.md.
//
// :protocol   pure Kotlin/JVM: wire protocol, pairing, crypto, validation, rate limits, WebSocket server.
// :logic      pure Kotlin/JVM app logic (view state, input rules, storage codec), unit-tested on a plain JDK.
// :bridge-cli runnable scripted phone used by the TV-side browser e2e test (never shipped).
// :app        the Android application. Included only when an Android SDK is present (local.properties
//             sdk.dir, ANDROID_HOME or ANDROID_SDK_ROOT), so :protocol builds and tests on a plain JDK.

pluginManagement {
    repositories {
        google {
            // Only Android artifacts come from Google's repository.
            content { includeGroupByRegex("com\\.android.*|androidx.*|com\\.google.*") }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google {
            // Only Android artifacts come from Google's repository.
            content { includeGroupByRegex("com\\.android.*|androidx.*|com\\.google.*") }
        }
        mavenCentral()
    }
}

rootProject.name = "zezo-tv-companion"

include(":protocol")
include(":logic")
include(":bridge-cli")

fun androidSdkDir(): String? {
    val props = java.util.Properties()
    val local = file("local.properties")
    if (local.isFile) local.inputStream().use { props.load(it) }
    val candidates = listOf(props.getProperty("sdk.dir"), System.getenv("ANDROID_HOME"), System.getenv("ANDROID_SDK_ROOT"))
    return candidates.firstOrNull { !it.isNullOrBlank() && file(it).isDirectory }
}

val sdk = androidSdkDir()
gradle.extra["itvAndroidSdk"] = sdk ?: ""
if (sdk != null) {
    include(":app")
} else {
    println("[zezo-tv-companion] No Android SDK found (local.properties sdk.dir, ANDROID_HOME, ANDROID_SDK_ROOT): building :protocol, :logic and :bridge-cli only.")
}
