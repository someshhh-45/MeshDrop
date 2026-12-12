# Rescue workflow review · amster

## Use on a trusted laptop

1. With Node 24 installed, run `npm ci --include=optional`, then `npm run native:desktop`. Keep that terminal private. It prints an eight-digit code for this process.
2. In a second terminal run `npm run dev`. Open [Rescue desk](http://localhost:5173/admin) and enter the terminal code. Use Share location to allow routing. The [participant view](http://localhost:5173/) is separate. Both use one laptop identity. Closing a tab removes that tab's location contribution.
3. On Android start offline communication and grant precise location. On a controlled network, submit a harmless Other request and verify the laptop receives the same text. Use Offer help, then review the device label and accept on the originating phone. Check the accepted device in the response panel. Resolve on the phone and check Closed on the laptop. Use Messages in participant view for private conversations.
4. Lock closes the view. Restart the desktop process to invalidate its code. Keep the laptop account and terminal restricted. The code gates the local desk feed only. It grants no responder credentials or remote administrative authority. The normal local participant bridge still belongs to the workstation user and can read that laptop's own private history.

The queue lists only signed, unexpired reports received or originated here. Active includes open, offered and accepted cases. Cases without offers appear first, with Rescue and Medical prioritized within each status. Category is self-reported. Nearby locations are initial reported GPS fixes with accuracy estimates. The grid shows approximate relative positions, not streets, hazards, continuous tracking or safe travel routes. A device fingerprint does not identify a human. An offer links the offering device to the reporting device. An accepted helper appears only when both the signed selection and matching offer arrived. Direct contacts expire after two minutes. Closed cases disappear at packet expiry. Private chat bodies, receipts and identities inferred from private traffic are excluded from the desk case feed. No global view is possible across unreachable partitions.

## Review against the 26 sections

See [acceptance matrix](acceptance-matrix.md) for module-level status and [physical tests](physical-test-matrix.md) for evidence still required. The user reported a working phone/laptop connection and offers on an earlier build, plus phone lag. This is useful field feedback. It does not establish the full test conditions or validate this revision.

| Section | Evidence and remaining work |
|---|---|
| 1 Objective | Android participant and laptop coordination flows exist. Complete field rescue lifecycle unverified. |
| 2 Constraints | Real positions required. Test fixtures are isolated. Deployment still requires independent safety review. |
| 3 Architecture | Native service owns routing and storage. Laptop runs locally. No central dispatch integration. |
| 4 Refactoring | RescueScreen, desk projection and location watcher separated. Legacy developer paths and large engine modules remain. |
| 5 Positioning | GNSS on Android, browser provider on laptop. No independent anchors or trusted ranging. |
| 6 Offline geography | Pack integrity and Karnataka lookup tested. Older ADM1 data needs review. ADM0 and ADM2 discrepancies remain. |
| 7 Routing | Radius, freshness, uncertainty, region and policy checks. No separately authorized out-of-area transit. |
| 8 Endpoint | Bounded expansion, trusted-offer delay and congestion pause. Field tuning and global replication budget remain. |
| 9 Lifecycle | Signed acceptance includes selected offer ID. Cancellation and resolution remain requester actions. Partition reconciliation needs phones. |
| 10 Android networking | LAN, Wi-Fi Direct and BLE discovery. BLE alone does not deliver messages. OEM recovery unverified. |
| 11 Multi-hop | Store, retry and duplicate handling present. Three- and four-device tests outstanding. |
| 12 Identity | Signed exchanges and Android Keystore. Signatures cannot authenticate physical coordinates. |
| 13 Encryption | HPKE messages, key rotation and receipts. Public routing metadata remains observable. No forward-secret ratchet. |
| 14 Storage | SQLCipher and encrypted payloads. Android lock, migration, crash recovery and hardware-backed key tests remain. |
| 15 Responders | Credential checks present. Trusted issuer provisioning and revocation distribution outstanding. Desk code is separate. |
| 16 Admission | Bounded queues and quotas. Load and Sybil testing incomplete. |
| 17 UX | Rescue actions, selected offers, private messages, location grid and status filters. Phone responsiveness and accessibility require real-device review. |
| 18 Quality | Async screen loading and writes, cached immutable packet fields and paginated reads. Full API review, telemetry and legacy cleanup remain. |
| 19 Automated tests | Scope, persistence, encryption, signed TCP, access rejection and case projection covered. Android instrumentation and partition tests incomplete. |
| 20 CI | Node checks and Android unit, lint and APK builds on GitHub. No production-signed artifact. |
| 21 Physical testing | Full 20-step matrix remains open. No measured phone frame times or ANR traces. |
| 22 Limitations | Acceptance matrix and this review record remaining gaps. |
| 23 Execution | Incremental branch commits. Hardware and deployment phases remain open. |
| 24 Deliverables | Debug APK, desktop, protocol, storage and installation docs available. Physical evidence and release approval missing. |
| 25 Presentation | Use real devices on a controlled network. A local desk shows only observed activity. |
| 26 Verification | Branch amster follows the user's explicit branch instruction. Report separate automated and physical outcomes. |

## Phone responsiveness check

On the same phone and request history, compare startup, switching tabs, typing while GPS updates, accepting an offer and opening previous messages. Record time to first usable screen and any stalls. Repeat during reconnects and after backgrounding. Capture Android frame timing and ANR traces without publishing locations, private messages or key material. The new UI performs database and cryptographic actions on a serial background executor, coalesces bursts of callbacks, compares display rows before rebuilding, and loads ten cases or message records per page. A cached request is re-parsed into a fresh object so UI changes cannot mutate the stored copy. Review memory use under a full queue before release.
