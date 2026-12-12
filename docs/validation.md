# Validation evidence — 11 December 2026

## Local results

| Check actually executed | Result |
|---|---|
| `npm run check` | Passed |
| Strict backend TypeScript | Passed, includes network/native |
| Network/native tests | 19 passed, 0 failed |
| Probe regression tests | 3 passed, 0 failed |
| Vite/React production build | Passed |
| oxlint | Passed without findings |
| Android `:app:testDebugUnitTest` | 9 passed, 0 failed |
| Android `:app:lintDebug` | Passed; nonfatal compatibility/dependency warnings remain |
| Android `:app:assembleDebug` | Passed; debug APK generated |

Android build used JDK 17, Gradle 8.11.1, AGP 8.10.1 and compile SDK 36 (target 35, minimum 26). The local execution environment required its normal proxy and CA trust store for dependency resolution; these local settings are not committed.

Tests cover signature tampering and replay, location/radius/uncertainty policy, bounded rate control, request termination rules, SQLite encrypted-payload restart and rollback, signed desktop packet verification by the Android codec, HPKE wrong-recipient/context rejection, and controlled desktop assistance/offer/geographic rejection/cancellation over actual loopback TCP sockets.

The loopback integration test uses explicitly synthetic location fixtures. It does not test real GPS or radios. SQLCipher/Keystore runtime integration, Android process-death recovery, BLE, Wi-Fi Direct, real multi-hop and phone/laptop tests are not claimed.

## GitHub CI

The first branch Android run failed on a BLE constructor reference. That was fixed, followed by local compilation, unit tests, lint and APK generation. Revision `8276ee0d30448d8c2638269f7538f146c14dea7e` passed both [desktop quality CI](https://github.com/someshhh-45/MeshDrop/actions/runs/48834948910) and [Android test/lint/APK CI](https://github.com/someshhh-45/MeshDrop/actions/runs/48834948932). The following small revision improves contact counts, guards stale service startup callbacks, and rechecks closure after an in-flight handshake. Local tests/builds were repeated for it; the branch Actions history records its own CI and artifact. APK signature verification with Android apksigner also passed.

## Physical results

All physical tests remain **Blocked / not performed**: there are no attached phones. See physical-test-matrix.md. No requirement is marked accepted and complete on the strength of a build alone.

## Location challenge and restart regression

Local `npm run check` passed with 20 backend tests, 3 probe tests, type checks, the frontend build and lint. The desktop process test uses a real loopback connection and synthetic fixes. It checks that a wrong challenge proof disconnects, verifies cancellation, stops and relaunches the desktop process against the same database, verifies the persisted identity and cancellation, checks that location was cleared, then resubmits a late offer after restoring a valid location. The late offer must be rejected. Codec tests also reject malformed signed fields and trailing bytes in a signing key.

This evidence covers a controlled desktop restart. It does not exercise an abrupt power loss, Android process death, an actual radio partition or a field deployment.

## Flood workflow revision

- Local npm run check passed 23 backend tests plus 3 probe tests, type checking, production build and lint. The loopback exchange now includes private chat and signed receipt handling. Additional tests cover HPKE key retirement, context binding, offline credential rejection and indexed geometry.
- A separate two-way interoperability check used Python Tink 1.16.1 with the pinned HPKE template and the Node desktop codec. Each endpoint decrypted the other's fixture. This does not test a physical Android keystore.
- A local Chromium smoke test on a 390 × 844 viewport denied location, confirmed a flood request, observed it locally, cancelled it and opened all five tabs without horizontal overflow. No emergency call or external SOS was made.
- A local microbenchmark of 100 lookups of the same Bengaluru fixture against the ADM1 pack went from about 614 ms to 91 ms with bounding boxes. This is one synthetic run, not a field performance claim.
- Selected pack audit passed. Optional packs failed label/count checks. See [operations](flood-operations.md) for findings and release requirements.
