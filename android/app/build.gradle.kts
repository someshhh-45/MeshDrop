plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android {
    namespace = "org.meshdrop.mobile"
    compileSdk = 36
    defaultConfig { applicationId = "org.meshdrop.mobile"; minSdk = 26; targetSdk = 35; versionCode = 2; versionName = "0.2-native-assistance" }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
}
kotlin { jvmToolchain(17) }
dependencies {
    implementation("net.zetetic:sqlcipher-android:4.21.0@aar")
    implementation("androidx.sqlite:sqlite:2.4.0")
    implementation("androidx.annotation:annotation:1.8.2")
    implementation("com.google.crypto.tink:tink-android:1.15.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
