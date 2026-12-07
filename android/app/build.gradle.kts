plugins {
    id("com.android.application")
}

android {
    namespace = "com.tradegate.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.tradegate.app"
        minSdk = 24
        targetSdk = 36
        versionCode = 1
        versionName = "1.0.0"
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
        checkReleaseBuilds = true
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
}
