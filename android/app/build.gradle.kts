import java.util.zip.GZIPInputStream
import java.util.zip.ZipFile
import java.security.MessageDigest

plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
// Give Android the verified, uncompressed active GeoJSON under an opaque asset name.
// ZIP compression is handled by the APK. No assumption about .gz asset handling on device.
val sourceAssets = file("src/main/assets")
val mapAssets = layout.buildDirectory.dir("generated/offlineAssets")
val prepareMap = tasks.register("prepareOfflineMap") {
    inputs.dir(sourceAssets)
    outputs.dir(mapAssets)
    doLast {
        val dir = mapAssets.get().asFile
        dir.deleteRecursively()
        dir.mkdirs()
        sourceAssets.listFiles()!!.filter { it.extension == "json" }.forEach { it.copyTo(dir.resolve(it.name)) }
        val policy = sourceAssets.resolve("routing-policy.json").readText()
        val level = Regex(""""boundaryLevel"\s*:\s*"(ADM[012])"""").find(policy)!!.groupValues[1]
        val stem = if (level == "ADM1") "boundaries" else "boundaries-$level"
        val raw = GZIPInputStream(sourceAssets.resolve("$stem.geojson.gz").inputStream()).use { it.readBytes() }
        val hash = MessageDigest.getInstance("SHA-256").digest(raw).joinToString("") { "%02x".format(it) }
        check(sourceAssets.resolve("$stem.metadata.json").readText().contains(hash)) { "Offline map checksum mismatch" }
        dir.resolve("active.mapdata").writeBytes(raw)
    }
}
tasks.matching { it.name == "preBuild" || it.name.endsWith("Assets") && it.name.startsWith("merge") }.configureEach { dependsOn(prepareMap) }
android {
    sourceSets.getByName("main").assets.setSrcDirs(listOf(mapAssets))
    namespace = "org.meshdrop.mobile"
    compileSdk = 36
    defaultConfig { applicationId = "org.meshdrop.mobile"; minSdk = 26; targetSdk = 35; versionCode = 4; versionName = "0.4-offline-map" }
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

tasks.matching { it.name == "assembleDebug" }.configureEach {
    doLast {
        ZipFile(layout.buildDirectory.file("outputs/apk/debug/app-debug.apk").get().asFile).use { apk ->
            for (asset in mapAssets.get().asFile.listFiles()!!) {
                val entry = checkNotNull(apk.getEntry("assets/"+asset.name)) { "Missing asset "+asset.name }
                check(apk.getInputStream(entry).use { it.readBytes() }.contentEquals(asset.readBytes()))
            }
            println("Verified offline map and metadata inside debug APK")
        }
    }
}
tasks.withType<Test>().configureEach {
    dependsOn(prepareMap)
    systemProperty("mesh.assets",mapAssets.get().asFile.absolutePath)
}
