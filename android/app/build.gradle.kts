plugins {
    alias(libs.plugins.android.application)
}

android {
    namespace = "net.webstas.sleepsense"
    compileSdk = 37
    buildToolsVersion = "37.0.0"

    defaultConfig {
        applicationId = "io.github.marclawclaw.sleepsense"
        minSdk = 28
        targetSdk = 37
        // Upstream's version (code 19, 0.8.6), then our build of it as an extra last digit
        versionCode = 191
        versionName = "0.8.6-1"
    }

    // Every version must be signed with the same key, or phones refuse the update. See README.md.
    val key = System.getenv("SIGNING_KEYSTORE")
    if (key != null) {
        signingConfigs.create("own") {
            storeFile = file(key)
            storePassword = System.getenv("SIGNING_PASSWORD")
            keyAlias = "sleepsense"
            keyPassword = System.getenv("SIGNING_PASSWORD")
        }
    }
    buildTypes {
        release { signingConfig = signingConfigs.findByName("own") }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
}

// Bundle the watch app so the "Install watch app" button can hand it to the Pebble app. Run
// `pebble build` first; if the watch app has not been built, this leaves the bundle as it is.
val syncWatchApp by tasks.registering(Copy::class) {
    // Named after the folder it was built in
    from(rootProject.fileTree("../build") { include("*.pbw") })
    rename { "watch.pbw" }
    into("src/main/assets")
}
tasks.named("preBuild") { dependsOn(syncWatchApp) }

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.google.material)
    implementation(libs.androidx.activity.ktx)
    implementation(libs.androidx.health.connect)
    implementation(libs.pebblekit.client)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.paho.mqtt)
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303") // Android's own is only a stub outside a phone
}
