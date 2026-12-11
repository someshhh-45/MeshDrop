# Requirements acceptance matrix

Branch: `amster`, as requested in the latest instruction (overrides the attached prompt's main-branch instruction). No physical-device results are claimed. No requirement is accepted and complete merely because source exists.

Automated evidence is recorded separately in validation.md. Physical validation is **Blocked** for every hardware-dependent row: this environment has no attached phones. Native source status remains **Implemented but unverified** until Android CI confirms compilation and applicable tests. Existing desktop tests are not native transport tests.

| Requirement / original limitation | Implementation and source | Status | Remaining gate |
|---|---|---|---|
| Desktop-only probe UI | Native MainActivity, MeshService and MeshEngine | In progress | Private messaging, accessibility review, real device usability |
| Monolithic architecture | Native discovery, transport, geography, lifecycle, identity, admission and database classes | In progress | Desktop peer.ts still large; all 14 module boundaries not complete |
| Simulated location | GnssLocation and Position; actual GPS provider, age, mock and uncertainty validation | Implemented but unverified | Offline GNSS device test; mock flag is not spoofing proof |
| Location failure | Awaiting-location persistence; conservative in-memory cached fix | In progress | Trusted anchors and supported physical ranging not implemented |
| Hardcoded regions | BoundaryDatabase and bundled licensed ADM1 pack | In progress | Country/district/local packs, source accuracy and currency review |
| Dataset integrity/version | SHA-256 and publisher provenance in assets | Implemented but unverified | Signed provisioning authority, reviewed updates |
| Spatial lookup | Polygon/MultiPolygon, holes, bounding-box filter and uncertainty intersection | Implemented but unverified | Android geometry tests; benchmark and geofence safety review |
| Geographic forwarding | MeshEngine eligibility before send and receive | Implemented but unverified | Physical boundary/isolation tests; explicit policy provisioning |
| Recipient versus relay | Current strict eligibility treats all nodes as public recipients | Not started | Protected transit and recipient-key policy |
| Adaptive endpoints | SearchPolicy bounded radii, age, congestion and expiry | In progress | Category-specific policy, responder availability, global budget |
| Durable requests | SQLite requests and reconciliation; awaiting/queued/search/offer/accept/resolve/cancel/expiry | Implemented but unverified | Process death tests; lifecycle migration; state-machine review |
| Distributed closure | Signed closure, transactional tombstones, stale suppression | Implemented but unverified | Partitions, delayed closure and restart integration tests |
| Automatic LAN discovery | Android NSD and desktop mDNS | Implemented but unverified | Physical interoperability between discovery domains |
| Local Wi-Fi messaging | Native framed signed requests and signed durable ACK | Implemented but unverified | Android socket integration and physical tests |
| Wi-Fi Direct | DNS-SD discovery, group establishment, same TCP transport | Implemented but unverified | OEM behavior, group recovery, multi-device tests |
| BLE | Advertising, bounded scan and GATT endpoint negotiation | Implemented but unverified | Real BLE exchange; Wi-Fi still required for messages |
| Background networking | Consent-driven foreground service, notification stop, permissions | Implemented but unverified | OS/device lifecycle and battery tests; no unrestricted restart claim |
| Multi-hop and DTN | Durable bounded forwarding, duplicate detection, backoff, retry after reconnection | Implemented but unverified | Three/four physical devices; congestion and partition tests |
| Persistent identity | EC signing key in Android Keystore | Implemented but unverified | Key loss, hardware-backed availability, rotation |
| Signed reports and replay | Bidirectional UUID challenge, signed timestamp and signed envelope | In progress | Independent location evidence, movement plausibility, formal protocol review |
| E2E private communications | Existing traffic remains public/signature protected | Not started | Reviewed private-session protocol and recipient key distribution |
| Encrypted database | SQLite with Keystore AEAD encrypted payload fields | In progress | Full database encryption, retention, migrations, secure deletion |
| Responder authentication | UI explicitly labels all offers unverified | Not started | Authority enrollment, offline signed credentials, revocation |
| Admission control | Bounded frames, peers, workers, queues, local rate and storage limits | Implemented but unverified | Adversarial load and Sybil risk evaluation |
| Product UX | Native assistance, nearby requests, active request actions, connectivity status | In progress | Private conversation screen and verified responder flow |
| Desktop dashboard | Existing actual topology/activity retained | In progress | Native bridge and expanded monitoring |
| Strict backend types | tsconfig.backend.json added to check; restore and signed-event fixes | Automated tests passed | Further runtime decoder hardening |
| Automated tests | Existing suite plus envelope lifetime and Kotlin policy tests | In progress | Native database/security/transport integration tests |
| CI/APK | Android test/lint/assemble workflow and deterministic npm installation | In progress | Actual branch CI outcomes and installable artifact |
| Physical validation | See physical-test-matrix.md | Blocked | One phone+laptop, then three/four phones |
| Complete production application | All requirements above | In progress | All unresolved requirements; not production-ready |
