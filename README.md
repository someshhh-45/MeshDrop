# MeshDrop

Offline disaster-communication application under development. **Not production-ready and not a replacement for emergency services.**

This branch adds a native Android assistance workflow using GPS, bundled offline state boundaries, persistent requests, signed public messages, local Wi-Fi, Wi-Fi Direct integration and BLE endpoint negotiation. Private E2E conversations, responder credentials and Android/desktop SOS interoperability remain unfinished. Physical-device validation has not been performed.

## Android

Open `android/` in Android Studio with JDK 17 and Android SDK 35, or run:

```sh
gradle -p android :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

The Android GitHub Actions workflow uploads `meshdrop-native-debug` when its build succeeds. Install on a phone, grant precise-location and nearby-device permissions, and select **Start offline communication**. Start with two phones on the same local Wi-Fi, with WAN access disabled. Public SOS messages are signed, not end-to-end encrypted.

Read [native architecture, protocol and storage](docs/native-application.md), [acceptance matrix](docs/acceptance-matrix.md), [validation evidence](docs/validation.md), and [physical testing](docs/physical-test-matrix.md).

## Desktop and laboratory

```sh
npm ci
npm run check
npm run boundaries:install
npm run peer
# In another terminal:
npm run dev
```

The desktop client uses Node/libp2p and a localhost browser bridge. `npm run lab` explicitly launches synthetic regression peers; these are never proof of physical-device communication. The previous `npm run mobile:test` command tests the old probe protocol, not the new Android application protocol.

The full requested specification is preserved in [task-specification.md](docs/task-specification.md). See the matrix for unresolved requirements instead of treating a successful build as production acceptance.
