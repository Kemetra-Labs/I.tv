// Scripted phone for the TV-side browser e2e test (part 2). Not part of the Android app.
//   ./gradlew :bridge-cli:installDist   ->  bridge-cli/build/install/bridge-cli/bin/bridge-cli --help
//   ./gradlew :bridge-cli:run --args="--port 8765 --code 123456 --script ops.txt"
plugins {
    id("org.jetbrains.kotlin.jvm")
    application
}

kotlin {
    // Bytecode level 17 (Android's D8 and CI's JDK 17 both accept it); builds on JDK 17 or 21.
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

dependencies {
    implementation(project(":protocol"))
    testImplementation(kotlin("test-junit"))
    testImplementation(testFixtures(project(":protocol")))
}

application {
    mainClass.set("com.kemetralabs.itv.companion.bridge.BridgeMainKt")
}

tasks.named<JavaExec>("run") {
    standardInput = System.`in`
}
