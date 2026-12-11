# MeshDrop Android

Native assistance application; no Node server or React runtime on the phone. See [architecture and limitations](../docs/native-application.md) and [acceptance matrix](../docs/acceptance-matrix.md).

Build with JDK 17, Gradle 8.11.1 and Android SDK 36:

```sh
gradle -p android :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

APK: `app/build/outputs/apk/debug/app-debug.apk`. The GitHub workflow uploads the APK after tests and lint succeed. Debug signing is for testing, not app-store release signing.

Grant precise GPS and nearby device permissions. Start communication explicitly. Start with two physical Android phones on the same isolated Wi-Fi network. The persistent foreground notification has a Stop action. Reopen and start the app after force-stop/device restart; the application does not promise unrestricted background execution.

The native app uses signed public assistance, private HPKE messages between known device identities, SQLCipher storage, automatic local Wi-Fi discovery, Wi-Fi Direct integration and BLE endpoint negotiation. BLE does not independently carry application messages. Hardware-specific networking and positioning remain unverified until the physical matrix is executed.

Full database encryption, migration and Keystore operations require Android device/emulator integration validation. A successful JVM test or APK build does not establish those runtime results.
