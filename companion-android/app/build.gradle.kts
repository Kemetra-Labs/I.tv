// The Android app (plain Android Views, no AndroidX, no third-party library; see README.md "Dependencies").
// Built only where an Android SDK is installed (see settings.gradle.kts). NOT compiled in the container that
// wrote it (no Android SDK there): DEVICE VALIDATION REQUIRED, and CI (.github/workflows/companion-android.yml)
// is the first place it is compiled.
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.kemetralabs.itv.companion"
    // 36 is the highest API level AGP 8.13 supports (36.1). API 37 needs AGP 9.4+ and Gradle 9.6+ (AGP 9.4 release
    // notes: maximum API level 37, minimum Gradle 9.6.0; checked 2026-12-16); see README.
    compileSdk = 36

    defaultConfig {
        applicationId = "com.kemetralabs.itv.companion"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // No signing config in the repository: release signing is an owner step (README "Release").
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        abortOnError = true
        checkReleaseBuilds = false
        // Plain framework Views on purpose (no AndroidX); the digit labels 0-9 are not translated.
        disable += setOf("ObsoleteSdkInt", "GradleDependency", "AndroidGradlePluginVersion", "NewerVersionAvailable", "OldTargetApi")
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    implementation(project(":logic"))
    testImplementation(kotlin("test-junit"))
}
