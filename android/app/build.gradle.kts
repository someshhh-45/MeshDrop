plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android {
    namespace = "org.meshdrop.mobile"
    compileSdk = 35
    defaultConfig { applicationId = "org.meshdrop.mobile"; minSdk = 26; targetSdk = 35; versionCode = 2; versionName = "0.2-native-assistance" }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
}
kotlin { jvmToolchain(17) }
dependencies { testImplementation("junit:junit:4.13.2") }
