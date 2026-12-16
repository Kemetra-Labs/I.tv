// App logic that needs no Android framework (view state, input rules, storage codecs, address choice), so it
// is unit-tested on a plain JDK here and in CI. The Android glue in :app stays thin.
plugins {
    id("org.jetbrains.kotlin.jvm")
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

dependencies {
    api(project(":protocol"))
    testImplementation(kotlin("test-junit"))
    testImplementation(testFixtures(project(":protocol")))
}

tasks.test {
    // The string-resource parity test reads the app's res/ folders.
    systemProperty("itv.res", rootProject.file("app/src/main/res").absolutePath)
    inputs.dir(rootProject.file("app/src/main/res"))
}
