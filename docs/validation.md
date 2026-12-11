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
