# MeshDrop

[Rescue desk setup and 26-section review](docs/rescue-review.md) · [Open local coordinator view](http://localhost:5173/admin)

Offline disaster-communication application under development. **Not production-ready and not a replacement for emergency services.**

This branch adds a native Android assistance workflow using GPS, bundled offline state boundaries, persistent requests, signed public messages, local Wi-Fi, Wi-Fi Direct integration and BLE endpoint negotiation. Android HPKE private messages, SQLCipher storage, responder credential verification and a native-compatible desktop assistance client are included. Deployment trust enrollment, hardware validation and the remaining acceptance gates are unfinished. Physical-device validation has not been performed.

**Upgrade both peers together.** The signed location challenge introduced in revision `4eed1aa` changes the wire exchange. Earlier builds cannot participate. Any participating key holder can request location. Public traffic can be observed on the LAN. See [protocol and privacy limits](docs/native-application.md#coordinated-protocol-upgrade).

## Flood assistance

Start with **Flood SOS** on Android or the desktop home page. Review the public location notice and confirm. Typing is optional. The 112 link opens a dialer in India and is separate from mesh delivery. [Field workflow, routing defaults and release checks](docs/flood-operations.md).

## Android

Open `android/` in Android Studio with JDK 17 and Android SDK 36, or run:

```sh
gradle -p android :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

The Android GitHub Actions workflow uploads `meshdrop-native-debug` when its build succeeds. Install on a phone, grant precise-location and nearby-device permissions, and select **Start offline communication**. Start with two phones on the same local Wi-Fi, with WAN access disabled. Public SOS messages are signed, not end-to-end encrypted.

Read [native architecture, protocol and storage](docs/native-application.md), [acceptance matrix](docs/acceptance-matrix.md), [validation evidence](docs/validation.md), and [physical testing](docs/physical-test-matrix.md).

## Native-compatible desktop

```sh
npm ci
npm run native:desktop
# In another terminal:
npm run dev
```

Open the Vite URL with `/native`. This client exchanges signed assistance requests, offers and closure records with the Android protocol. Browser location is required and may be unavailable offline. It does not invent GPS. Messages supports encrypted composition and recipient receipts. Use the default local Vite ports 5173 or 4173. The native view is also the default at /.

Read [data licenses](docs/DATA-LICENSES.md). Country, state and district snapshots are bundled; deployment must review their age and accuracy.

## Legacy desktop and laboratory

```sh
npm ci
npm run check
npm run boundaries:install
npm run peer
# In another terminal:
npm run dev
```

The legacy view at /lab uses Node/libp2p and a localhost browser bridge. `npm run lab` explicitly launches synthetic regression peers; these are never proof of physical-device communication. The previous `npm run mobile:test` command tests the old probe protocol, not the new Android application protocol.

The full requested specification is preserved in [task-specification.md](docs/task-specification.md). See the matrix for unresolved requirements instead of treating a successful build as production acceptance.
