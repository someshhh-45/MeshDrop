> Historical milestone note. For this branch, use [the current acceptance matrix](acceptance-matrix.md) and [native implementation notes](native-application.md). Statements below describe the earlier implementation.

# MeshDrop production acceptance criteria
This is a real application target, not a claim of production readiness.
| Requirement | Status |
|---|---|
| Actual GPS/GNSS | Browser positioning path; native GNSS pending |
| Offline geographic boundaries | Installer and state resolver; dataset review and district coverage pending |
| Real location-aware forwarding and expanding search | LAN implementation; integration verification pending |
| Automatic region association | Implemented for scoped requests; optional incident groups remain |
| Automatic discovery | LAN mDNS; native mobile pending |
| Persistent request lifecycle | Search persistence; cancellation, offer acceptance and reconciliation pending |
| Signed timestamped location reports | Challenge-bound direct responses; physical location truth not proven |
| Location failures | Short-lived local cache and explicit two-hop emergency fallback; no geographical guarantee for fallback |
| Trusted anchors and cooperative localization | Pending native ranging, enrollment and proximity validation |
| Encrypted local database | Pending |
| Responder authentication | Pending |
| End-to-end encryption | Pending |
| Android Wi-Fi Direct / local Wi-Fi, BLE, GNSS, SQLite, keystore, background services | Pending |
| Unit, integration, regression tests and CI | Unit tests and CI configured; integration and backend type checks pending |
| Physical device offline acceptance, security and performance | Pending |
## Quality gates
Modular typed code, validation, bounded resources, structured logging, durable recovery, CI build/lint/tests, documentation, no fabricated production coordinates.
## Presentation acceptance
On real devices with internet disabled: discover peers, send SOS, demonstrate actual multi-hop delivery, adaptive coverage, assistance offer, pause, partition and recovery. Lab tests do not replace physical verification.
## Security and limitations
Signed reports authenticate the device and challenge, not the truth of coordinates. Cached fixes increase uncertainty using a heuristic and are kept only in memory; explicit permission withdrawal clears them. A fallback broadcast is separate from strict geocast, has two hops and five-minute expiry, and may cross region boundaries. It uses the existing signed message and admission queue. No trusted-anchor claims are accepted until physical proximity can be measured. The system is not a replacement for official emergency channels.
