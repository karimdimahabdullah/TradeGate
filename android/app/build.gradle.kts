plugins {
    id("com.android.application")
}

android {
    namespace = "com.tradegate.app"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.tradegate.app"
        minSdk = 24
        targetSdk = 37
        versionCode = 2
        versionName = "1.0.1"
    }

    // CI builds an unsigned release APK; it is signed on the owner's PC with apksigner
    // (key never leaves that PC). See android/README.md.
    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    lint {
        abortOnError = true
        warningsAsErrors = true
        // Version nags would fail CI whenever Google ships something newer, with no code change.
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi")
        checkReleaseBuilds = true
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
}
