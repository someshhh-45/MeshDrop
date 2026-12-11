# MeshDrop — Complete Production Application Transformation

## 1. Project objective

Transform the existing MeshDrop repository into a fully functional, decentralized, location-aware, offline disaster communication application.

Repository: https://github.com/someshhh-45/MeshDrop

The current application appears to be a network simulation because it relies heavily on desktop peers, manually configured topology, simulated geographical coordinates and developer-oriented interfaces.

The final application must operate between actual physical devices and provide meaningful disaster communication functionality without requiring internet access.

Do not build another simulation, proof of concept, disconnected experimental module or demonstration-only application.

Reuse existing functional implementations wherever possible. Audit the entire repository before introducing architectural changes.

## 2. Non-negotiable development requirements

- Implement actual functionality rather than placeholder interfaces.
- Do not fabricate geographical coordinates, connected devices, delivery statistics or test results.
- Remove simulation-related functionality from production execution paths.
- Retain the existing laboratory environment exclusively for development and regression testing.
- Do not consider a feature complete simply because code has been written or pushed.
- Resolve existing architectural and functional limitations.
- Maintain a requirement-by-requirement acceptance tracker.
- Push changes directly to the main branch.
- Preserve existing working functionality unless it is being replaced with a better implementation.
- Do not misrepresent partially implemented functionality as completed.
- Do not leave dummy buttons, hardcoded responses, mock APIs or unfinished production workflows.

## 3. Final product architecture

Develop two clearly separated applications.

### A. Primary user application

Build a standalone native Android application that does not depend on React, a local Node.js server or a desktop computer.

The application must provide:

- Emergency assistance requests.
- Nearby emergency requests.
- Assistance response functionality.
- Offline peer-to-peer communication.
- Automatic device discovery.
- Request status tracking.
- Location availability status.
- Message delivery status.
- Persistent conversation history.
- Verified responder identification.
- Offline geographical awareness.

Users should not encounter technical networking configuration.

### B. Desktop application and developer monitoring dashboard

Retain and improve the existing web application as a desktop communication client and monitoring dashboard.

The monitoring dashboard should display:

- Actual connected devices.
- Real network topology.
- Geographic eligibility decisions.
- Message propagation.
- Request expansion.
- Delivery acknowledgements.
- Network partitions.
- Message recovery.
- Security events.
- Request termination.
- Location confidence.

Clearly separate laboratory monitoring from actual production networking.

Never display simulated information as real device information.

## 4. Architecture refactoring

Refactor the existing backend into independent modules with clearly defined responsibilities.

Required modules:

1. Device discovery engine.
2. Native transport engine.
3. Positioning engine.
4. Geospatial engine.
5. Geographic routing engine.
6. Adaptive search policy engine.
7. Request lifecycle engine.
8. Security and identity engine.
9. Responder authentication engine.
10. Encryption engine.
11. Persistence engine.
12. Admission control engine.
13. Message delivery engine.
14. Monitoring and observability engine.

Avoid concentrating all functionality inside peer.ts or MainActivity.kt.

Use clean interfaces, dependency injection where appropriate, centralized configuration and separation of concerns.

Use strict TypeScript typing for the desktop backend and maintainable Kotlin architecture for Android.

## 5. Actual offline device positioning

Replace simulated geographical coordinates with actual device positioning.

Implement native Android GPS/GNSS acquisition using supported Android location APIs.

The positioning engine must obtain and validate:

- Latitude.
- Longitude.
- Position timestamp.
- Horizontal accuracy.
- Location provider.
- Location age.
- Location confidence.
- Available mock-location indicators.

Native GNSS must operate without requiring an internet-based location service.

Do not assume that browser geolocation always represents GPS.

### Location failure handling

Implement a layered positioning strategy:

1. Native GNSS positioning.
2. Last reliable cached position with increasing uncertainty.
3. Trusted geographical anchors where independently provisioned.
4. Cooperative positioning using supported physical ranging capabilities.
5. Explicitly restricted fallback when reliable positioning is unavailable.

Do not estimate geographical distance directly from Bluetooth signal strength as if it were accurate physical ranging.

Do not claim that cooperative positioning can determine absolute coordinates without trustworthy reference points.

Never substitute fabricated coordinates when positioning fails.

When reliable geographical evidence is unavailable, strict geographical forwarding must fail closed or use a clearly identified, separately consented restricted fallback.

## 6. Offline geographical database

Integrate a real offline geospatial database containing verified geographical boundary datasets.

Support:

- Country boundaries.
- State boundaries.
- District boundaries.
- Relevant local administrative boundaries where reliable data is available.

Implement:

- GeoJSON or equivalent spatial data ingestion.
- Polygon and MultiPolygon support.
- Point-in-polygon queries.
- Spatial indexing.
- Geographical uncertainty validation.
- Dataset integrity verification.
- Dataset versioning.
- Offline geographical association.
- Efficient local geographical queries.

Bundle or provision the required geographical datasets before offline operation.

Document dataset sources, licensing, accuracy limitations and update procedures.

Remove hardcoded Region A and Region B from production functionality.

Administrative boundaries must not automatically exclude nearby useful responders unless a strict geographical isolation policy explicitly requires that restriction.

## 7. Real adaptive geographical routing

Implement adaptive geocasting combined with delay-tolerant networking.

Messages must be routed according to real geographical evidence rather than simulated regions or manually selected hop limits.

When a user submits an SOS:

1. Generate a unique internal request identifier.
2. Obtain the best available location evidence.
3. Determine the originating geographical zone.
4. Select the appropriate assistance-routing policy.
5. Establish an initial permitted search area.
6. Automatically discover connected devices.
7. Evaluate geographical eligibility.
8. Forward the request to eligible devices.
9. Monitor acknowledgements and assistance responses.
10. Expand the search area when appropriate.
11. Enforce maximum geographical and network limits.
12. Terminate the search when the applicable conditions are satisfied.

The entire process must happen automatically.

### Geographical eligibility

Evaluate every participating device using:

- Reported geographical position.
- Location accuracy.
- Location freshness.
- Geographical boundary membership.
- Distance from the request origin.
- Current permitted search scope.
- Device authentication status.
- Request expiry.
- Message duplication status.

Use conservative uncertainty handling near geographical boundaries.

A device whose position cannot be reliably established must not be treated as geographically eligible without an explicitly defined fallback policy.

### Separate recipient and relay eligibility

Differentiate between:

- Devices authorized to receive and read the message.
- Devices permitted to carry a protected message.
- Devices excluded entirely.

Implement strict geographical isolation as an explicit policy.

If encrypted transit outside the target region is supported, ensure that unauthorized intermediate devices cannot decrypt protected content.

Do not confuse encrypted transit with strict geographical isolation.

## 8. Automatically determine the final broadcast endpoint

This is a core project requirement.

The application must automatically determine where message propagation should stop.

The final endpoint is not necessarily a specific device.

It is the permitted set of recipients within the authorized geographical search area.

Determine the search limit using:

- Assistance category.
- Maximum authorized geographical coverage.
- Applicable administrative boundaries.
- Request age.
- Available eligible devices.
- Authenticated responder availability.
- Observed network connectivity.
- Network congestion.
- Location confidence.
- Configured resource and replication limits.

Do not depend entirely on arbitrary hardcoded geographical radii.

Any initial radius, maximum radius or expansion interval must be configurable, documented and justified as an engineering policy rather than an established emergency-response standard.

Implement explicit termination conditions:

- Maximum permitted geographical scope reached.
- Maximum search radius reached.
- Authenticated assistance accepted.
- Request cancelled.
- Request expired.
- Resource or replication budget exhausted.

Hop count should be an additional network safety mechanism, not the primary geographical boundary.

Users must never manually configure hop limits or broadcast endpoints.

## 9. Persistent assistance request lifecycle

Implement a durable request state machine.

Supported states should include:

- Created.
- Awaiting location.
- Queued.
- Searching.
- Expanding.
- Assistance offered.
- Assistance accepted.
- Resolved.
- Cancelled.
- Expired.
- Unreachable or temporarily disconnected.

Persist all required lifecycle state.

The application must recover correctly after:

- Application restart.
- Device restart.
- Temporary loss of connectivity.
- Network partition.
- Interrupted forwarding.
- Temporary location failure.
- Process termination.

Distinguish between:

- Message stored locally.
- Message forwarded.
- Message acknowledged by a peer.
- Assistance offered.
- Assistance accepted.
- Assistance actually resolved.

An acknowledgement must never be interpreted as successful assistance.

Implement authenticated distributed cancellation and persistent closure records.

Peers that receive a valid closure must stop further forwarding of the corresponding request.

Handle delayed closure delivery and stale messages.

Do not claim instantaneous distributed cancellation across disconnected networks.

## 10. Native Android networking

Develop genuine native mobile networking functionality.

Implement and integrate:

### Local Wi-Fi networking

- Automatic service discovery.
- Peer connection management.
- Device-to-device data exchange.
- Connection recovery.
- Actual message acknowledgements.

### Wi-Fi Direct

- Nearby device discovery.
- Supported peer-to-peer connection establishment.
- Group formation.
- Connection lifecycle management.
- Data transfer without internet connectivity.
- Graceful handling of device compatibility and operating-system limitations.

### Bluetooth Low Energy

- Supported device discovery.
- Capability advertisement.
- Connection establishment.
- Supported data exchange or transport negotiation.
- Efficient scanning and advertising.
- Permission management.

Do not represent BLE discovery alone as a complete messaging transport.

### Background execution

Implement appropriate Android foreground services and background execution mechanisms.

Handle:

- Runtime permissions.
- Android-version compatibility.
- Battery restrictions.
- Service lifecycle.
- Network changes.
- Process termination.
- User consent.
- Clear service notifications.

Do not claim unrestricted background execution where Android does not permit it.

## 11. Reliable multi-hop communication

Implement actual multi-hop communication between physical devices.

Support:

- Persistent store-and-forward.
- Delay-tolerant message delivery.
- Bounded message replication.
- Duplicate detection.
- Delivery acknowledgements.
- Retry management.
- Retry backoff.
- Priority-based delivery.
- Network partition recovery.
- Expired message removal.
- Connection-aware forwarding.
- Congestion control.

Messages must survive temporary network disconnections.

Ensure that reconnecting devices automatically exchange eligible pending messages.

Prevent forwarding loops and uncontrolled flooding.

Distinguish between actual network reachability and potential geographical coverage.

## 12. Secure identity and location reports

Provide every device with a persistent cryptographic identity.

Implement:

- Secure device key generation.
- Persistent identity.
- Android Keystore integration.
- Cryptographic message signatures.
- Signed location reports.
- Timestamp validation.
- Nonce-based freshness checks.
- Replay protection.
- Signature verification.
- Identity-bound communication sessions.

Validate location reports independently against available geographical information.

Implement reasonable plausibility checks for impossible movement, stale coordinates and inconsistent location reports.

Signed reports prove the identity of the reporting device, not the truth of its coordinates.

Treat location spoofing resistance as a security limitation requiring independent evidence, rather than claiming signatures alone eliminate spoofing.

## 13. End-to-end encryption

Implement genuine end-to-end encryption for private communications and assistance conversations.

Requirements:

- Authenticated key establishment.
- Secure session keys.
- Authenticated encryption.
- Unique cryptographic nonces.
- Message integrity verification.
- Replay protection.
- Secure key storage.
- Session lifecycle management.
- Key revocation or rotation where applicable.

Use established cryptographic libraries and reviewed protocols.

Do not invent custom cryptographic primitives.

Intermediate forwarding devices must not be able to read private message contents.

Distinguish between:

- Link encryption.
- Encryption at rest.
- End-to-end encryption.
- Signed public emergency announcements.

Define a realistic recipient-key distribution mechanism for geographically scoped broadcasts.

Do not claim that arbitrary, previously unknown geographical recipients can decrypt an end-to-end encrypted broadcast without an appropriate trust and key-distribution model.

## 14. Encrypted persistent database

Replace desktop-only plaintext or encrypted JSON storage with a properly designed persistent database where appropriate.

For Android, implement SQLite with a supported encrypted storage solution and secure key management.

Store:

- Device identity references.
- Messages.
- Pending deliveries.
- Request lifecycle.
- Assistance responses.
- Geographic request scope.
- Delivery acknowledgements.
- Closure records.
- Trusted responder credentials.
- Required location evidence.

Implement:

- Database migrations.
- Transactional updates.
- Crash recovery.
- Data retention policies.
- Storage limits.
- Corruption detection.
- Secure deletion where supported.
- Protection of sensitive geographical information.

Do not hardcode database encryption keys.

Do not expose sensitive information in logs.

## 15. Responder authentication

Distinguish ordinary participants from authenticated responders.

Implement a trusted responder credential system supporting:

- Credential enrollment.
- Trusted issuing authority.
- Signed responder credentials.
- Offline credential verification.
- Credential expiry.
- Authorized responder roles.
- Revocation information where available.
- Credential integrity verification.

A device-generated identity alone must not be treated as an official responder identity.

Ordinary volunteers may offer assistance but must be clearly identified as unverified.

Do not fabricate government affiliations, medical credentials or official responder status.

Document the enrollment and trust model.

## 16. Spam prevention and network admission control

Implement a dedicated admission-control engine.

Include:

- Per-device rate limits.
- Message size limits.
- Duplicate detection.
- Request frequency restrictions.
- Priority queues.
- Storage quotas.
- Replay rejection.
- Input validation.
- Malformed packet rejection.
- Connection limits.
- Bounded forwarding.
- Abuse reporting where appropriate.

Prevent malicious or excessive traffic from overwhelming legitimate emergency communication.

Do not assume that cryptographic identities completely prevent one person from generating multiple identities.

Document the remaining Sybil-attack risks and available mitigations.

## 17. Completely redesign the user experience

The production application should resemble an actual communication product, not a network simulator.

Provide a clean, accessible and professional disaster-focused interface.

### Home screen

- Request assistance.
- Nearby emergencies.
- Messages.
- Active requests.
- Offline connectivity status.

### Request assistance screen

- Assistance category.
- Brief description.
- Location availability.
- Submit request.

### Nearby emergency screen

- Relevant assistance requests.
- Approximate distance where reliable.
- Request status.
- Responder verification status.
- Offer assistance.

### Active request screen

- Request creation status.
- Current search status.
- Confirmed delivery status.
- Assistance offers.
- Accept assistance.
- Cancel request.
- Mark assistance resolved.

### Messaging screen

- Persistent conversations.
- Sending status.
- Queued status.
- Delivery acknowledgements.
- Encryption status where applicable.

Remove the following from the production user interface:

- Peer A, B, C and D.
- Manual incident identifiers.
- IP address configuration.
- Manual hop selection.
- Manual geographical coordinates.
- Simulated region selection.
- Manual network topology selection.
- Simulated responder controls.
- Fake delivery statistics.

Keep advanced diagnostics exclusively in the developer monitoring interface.

Use clear language suitable for users who may be under stress.

## 18. Production code quality

Every implementation must satisfy:

- Modular architecture.
- Strict typing where applicable.
- Centralized configuration.
- Secure defaults.
- Input validation.
- Proper exception handling.
- Structured logging.
- Resource management.
- Thread-safety where required.
- Persistent recovery mechanisms.
- Documented APIs.
- Maintainable code.
- Consistent naming conventions.
- Backward-compatible migrations where practical.

Remove unused dependencies, duplicate logic, dead code and obsolete experimental production paths.

## 19. Automated testing requirements

Implement comprehensive tests for:

### Unit testing

- Geographic distance calculations.
- Boundary membership.
- Location uncertainty.
- Location freshness.
- Eligibility decisions.
- Search expansion.
- Request termination.
- Credential verification.
- Message signatures.
- Encryption.
- Persistence.
- Replay prevention.
- Rate limiting.
- Duplicate detection.

### Integration testing

- Device discovery and connection.
- Message exchange.
- Native transport integration.
- Database recovery.
- Multi-hop forwarding.
- Network partition recovery.
- Distributed cancellation.
- Assistance acceptance.
- Geographic eligibility enforcement.
- Unauthorized access rejection.
- Desktop and Android interoperability.

### Regression testing

Retain the existing laboratory environment only for controlled automated testing.

Clearly identify synthetic coordinates and artificial topologies as test fixtures.

Passing laboratory tests must not be presented as successful physical-device validation.

## 20. CI/CD requirements

Configure GitHub Actions to perform:

- Desktop dependency installation.
- TypeScript type checking, including backend code.
- Frontend build.
- Backend tests.
- Lint checks.
- Android compilation.
- Android unit tests.
- Android lint checks.
- APK generation.
- Integration tests where supported.

Resolve existing Android build failures.

Ensure that each implementation milestone is supported by actual CI results.

Never claim a successful build without verifying its result.

## 21. Mandatory physical-device testing

The application must ultimately be tested between actual physical devices.

Begin with one Android smartphone and one laptop.

Then expand testing to three or four Android devices.

Required physical tests:

1. Disable internet access while retaining the intended local transport.
2. Automatically discover participating devices.
3. Obtain actual geographical positioning.
4. Submit an assistance request.
5. Verify eligible recipients receive it.
6. Verify excluded recipients do not receive protected content.
7. Demonstrate multi-hop forwarding.
8. Demonstrate automatic geographical expansion.
9. Receive an assistance response.
10. Accept assistance.
11. Verify search termination.
12. Disconnect an intermediate device.
13. Reconnect the device.
14. Verify automatic message recovery.
15. Restart the application.
16. Verify durable request and message recovery.
17. Verify encrypted storage.
18. Verify unauthorized devices cannot decrypt private messages.
19. Test positioning failure.
20. Test stale and invalid location reports.

Record actual observations and results.

Do not fabricate physical-device verification if hardware is unavailable.

Mark such tests as blocked until they can be performed.

## 22. Complete limitations acceptance matrix

Maintain a tracked document containing every existing limitation.

For each requirement, record:

- Original limitation.
- Required implementation.
- Relevant source files.
- Implementation status.
- Automated test status.
- CI verification status.
- Physical verification status.
- Remaining security or operational limitations.
- Evidence supporting completion.

Use the following status categories:

- Not started.
- In progress.
- Implemented but unverified.
- Automated tests passed.
- Physical validation passed.
- Blocked.
- Accepted and complete.

Do not mark a requirement complete when only its interface, standalone prototype or partial foundation has been implemented.

## 23. Development execution order

Phase 1: Audit the existing repository and identify incomplete functionality.

Phase 2: Refactor the architecture and isolate laboratory functionality.

Phase 3: Implement integrated native Android discovery and actual message exchange.

Phase 4: Implement native positioning and offline geographical data.

Phase 5: Implement real adaptive geographical routing and automatic endpoint determination.

Phase 6: Implement persistent request lifecycle and distributed termination.

Phase 7: Complete encryption, secure identity, responder authentication and encrypted database storage.

Phase 8: Complete multi-hop networking, background execution and partition recovery.

Phase 9: Redesign the production user interface and desktop monitoring interface.

Phase 10: Complete automated testing, CI verification and physical-device acceptance testing.

Proceed through the phases without repeatedly replacing implementation work with roadmap explanations.

Use incremental, reviewable commits and verify each milestone.

If a requirement cannot be completed with available hardware, credentials, datasets or operating-system capabilities, explicitly document the blocker while continuing independent implementation work.

## 24. Final deliverables

The completed repository must contain:

- Standalone Android application.
- Functional desktop communication application.
- Developer monitoring dashboard.
- Real native transport implementations.
- Offline geographical datasets and processing.
- Adaptive geographical routing engine.
- Secure communication protocol.
- Persistent assistance lifecycle.
- Encrypted local database.
- Responder authentication.
- Automated tests.
- Working CI workflows.
- Installable Android APK.
- Architecture documentation.
- Protocol documentation.
- Database schema documentation.
- Deployment and installation instructions.
- Physical-device test instructions and verified results.
- Complete limitations acceptance matrix.

## 25. Final presentation objective

The final presentation must demonstrate MeshDrop as a real application running on physical devices.

The demonstration must not depend on four browser tabs representing artificial geographical peers.

A user should be able to open MeshDrop, request assistance, automatically discover relevant nearby participants, exchange messages without internet connectivity, receive assistance offers and terminate the request.

Demonstrate actual geographical routing, automatic broadcast restrictions, reliable message recovery and security.

Present MeshDrop as a supplementary disaster communication system, not a guaranteed replacement for official emergency services.

## 26. Instructions to the coding agent

Start implementation immediately by inspecting the complete existing repository.

Do not respond with only another architectural proposal.

Reuse existing verified functionality and replace incomplete or disconnected implementations.

Identify defects, implement solutions, execute available tests, inspect CI results and commit actual changes directly to main.

Continue implementing independent requirements without unnecessary confirmation requests.

At the end of each implementation session, report:

1. Actual functionality implemented.
2. Files modified.
3. Commit identifiers.
4. Tests actually executed.
5. Actual test results.
6. Remaining limitations.
7. External blockers.
8. Acceptance criteria that are genuinely satisfied.

The ultimate objective is a functional, secure, decentralized, geographically aware disaster communication application — not a simulation, not a networking visualization, and not a collection of experimental modules.

Do not hallucinate implementation, successful testing or production readiness.