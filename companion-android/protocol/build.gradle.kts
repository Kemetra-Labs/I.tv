// Pure Kotlin/JVM: no Android and no third-party runtime dependency (JDK + Kotlin stdlib only), so the
// Android app can depend on it and it can be tested on any JDK.
plugins {
    id("org.jetbrains.kotlin.jvm")
    // testFixtures: TvRef (a reference TV peer) and test doubles, shared with :bridge-cli's tests.
    `java-test-fixtures`
}

kotlin {
    // Bytecode level 17 (Android's D8 and CI's JDK 17 both accept it); builds on JDK 17 or 21.
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

java {
    // Android minSdk 26 runs Java 8-level library APIs plus desugared ones; the protocol code only uses
    // java.net.ServerSocket/Socket, java.security.MessageDigest/SecureRandom and javax.crypto.Mac.
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

dependencies {
    testImplementation(kotlin("test-junit"))
}

tasks.test {
    // Shared test vectors (also read by the ES5 TV tests). Regenerate with -Pitv.writeVectors=true.
    val vectors = rootProject.file("../docs/COMPANION-PROTOCOL-VECTORS.json")
    systemProperty("itv.vectors", vectors.absolutePath)
    if (project.findProperty("itv.writeVectors") == "true") {
        systemProperty("itv.writeVectors", "true")
        outputs.upToDateWhen { false }
    } else if (vectors.isFile) {
        inputs.file(vectors)
    }
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
        showStandardStreams = false
    }
}
