# Native application architecture and operating limits

MeshDrop now has a standalone Kotlin Android application and a Node/React desktop client speaking its public assistance protocol. This is an implemented development build, not an accepted production emergency system. See acceptance-matrix.md and validation.md for evidence and unresolved requirements.

## Starting the applications

Android: install the workflow debug APK, grant precise location/nearby-device permissions, and select Start offline communication. A foreground notification permits stopping communication. Force-stop and device restart require explicitly reopening and starting the app; unrestricted Android background execution is not promised.

Desktop: run `npm ci`, `npm run native:desktop`, and `npm run dev`; open the Vite URL at `/native`. This protocol is separate from the retained legacy libp2p client and connectivity probe. A laptop browser may be unable to obtain location offline. In that case geographic communication fails closed.

## Module responsibilities

| Responsibility | Implementation |
|---|---|
| Application/UI | MainActivity; NativeDesktop.tsx |
| Foreground lifecycle | MeshService |
| LAN discovery | LanDiscovery; network/native/discovery.ts |
| Wi-Fi Direct | WifiDirectTransport |
| BLE capability negotiation | BleDiscovery |
| GPS and evidence | GnssLocation; Position |
| Offline boundaries | BoundaryDatabase; network/geography.ts |
| Routing/expansion | GeoPolicy, SearchPolicy, RoutingConfiguration; native desktop service |
| Request lifecycle/retries | MeshEngine; native desktop service |
| Identity and signatures | DeviceIdentity; network/native/protocol.ts |
| Private encryption | PrivateMessages (Tink HPKE) |
| Responder trust | ResponderCredentials; issue-responder.mjs |
| Storage | MeshDatabase, DatabaseKey; network/native/store.ts |
| Admission | AdmissionControl; network/rateLimiter.ts |
| Framing and ACK | MeshTransport, MeshPacket; network/native/protocol.ts |
| Monitoring | Native desktop observed contacts/events; retained legacy dashboard |

Desktop orchestration still combines several responsibilities and needs further decomposition. None of these module names alone establishes a completed requirement.

## Native networking

Android NSD advertises `_meshdrop-app._tcp.` on TCP 42420. Wi-Fi Direct DNS-SD discovers application services, forms a group, then uses the same TCP protocol. Clients learn the group owner endpoint; owners learn clients after authenticated inbound exchanges. OEM compatibility, group recovery and concurrent LAN/P2P behavior require physical tests.

BLE advertises an app UUID. Its GATT characteristic contains version byte 1, IPv4 address (four bytes), and big-endian TCP port (two bytes). It negotiates a reachable Wi-Fi endpoint; BLE alone does not carry application messages. Scanning runs ten seconds per minute with bounded GATT connections and timeouts. LAN discovery is advisory until an authenticated exchange succeeds.

## Geography and routing policy

Country, state and district publisher-simplified India datasets are bundled. See DATA-LICENSES.md and adjacent asset metadata for source, license, snapshot version and SHA-256. Source years differ and do not establish current legal boundaries. Local levels below district are not bundled.

The active `routing-policy.json` selects ADM0/ADM1/ADM2, category radius stages, expansion interval, lifetime, hop safety cap, replication cap and strict-region behavior. The exact policy hash and dataset hash are checked before delivery. Deploy the same reviewed pack and policy to every device. `scripts/provision-native-boundaries.mjs` provisions publisher snapshots before offline operation.

See [flood operations](flood-operations.md) for the category-specific timing and distances. Requests expire after 30 minutes. Limits are eight hops and 16 acknowledged outgoing copies per stored packet. Congestion pauses expansion; the maximum stage stops further expansion while bounded in-scope retries continue. Local replication caps are not a global distributed budget.

GPS fixes include timestamp, accuracy and mock indicators. Cached uncertainty grows at an assumed 2 m/s and expires within 60 seconds. Signatures authenticate reporting devices, not physical coordinates. Trusted anchors, independent ranging and robust spoofing resistance are unimplemented. Polygon/MultiPolygon queries handle holes, bounding-box filtering and conservative edge intersection with the uncertainty rectangle. Polar/antimeridian cases fail closed. Source simplification error is not quantified, so this is not a certified geofence.

Administrative association does not exclude cross-border nearby recipients by default. A deployment can require strict region membership. Recipient and relay eligibility are currently the same geographic test; private packets remain ciphertext at relays, but outside-region protected transit is not implemented.

## Assistance lifecycle

Creation without a reliable location is durably awaiting location. A fix and boundary association enqueue a signed request. Bounded retries use backoff, duplicate rejection and priority for closure packets. Offers do not automatically stop search. Explicit acceptance stops search; acceptance is distinct from actual resolution. Volunteers remain visibly unverified unless a provisioned credential verifies.

Requester-signed acceptance/cancellation/resolution creates a persistent tombstone. Later matching requests/offers are suppressed. Closure and packet storage are transactional at the receiver. Local closure emission is reconciled after restart. Disconnected or geographically ineligible devices may not receive closure before expiry; previously received content cannot be recalled.

## Identity, protocol and privacy

Android signing keys are EC/P-256 keys in Android Keystore. Device ID is SHA-256 of X.509 public key bytes. Frames contain a four-byte big-endian length and UTF-8 JSON, bounded to 16 KiB. A UUID challenge elicits a signed proof request. A valid signed proof precedes release of a location report with a fresh send challenge. The sender signs an exchange bound to that challenge. The receiver validates the immutable signed packet and geographic eligibility, stores it durably, then returns a signed ACK. Signature verification preserves exact signed JSON bytes across implementations.

Public assistance announcements are signed but not link-encrypted in the native protocol. Local observers can read public content and routing metadata. Keep private personal information out of SOS announcements.

Android private messages use Tink HPKE X25519/HKDF-SHA256/AES-256-GCM. Signed announcements/offers distribute recipient public keysets; the outer device signature supplies sender authentication. Users can compare full device fingerprints independently. Geographically eligible intermediate devices carry ciphertext. Recipient-signed receipts confirm decryption; a relay ACK only confirms storage. Conversations inherit the assistance scope and network expiry, while encrypted history remains for seven days. Android and desktop rotate HPKE keys after seven days and retain the previous generation for delayed messages. Desktop uses @hpke/core with the pinned Tink public-key and ciphertext format. This does not rotate signing identities, revoke compromised devices or implement forward-secret ratcheting.

Hop fields are mutable relay metadata; malicious devices can modify them. Duplicate persistence, expiry, local quotas and connection limits provide additional bounds but do not eliminate Sybil attacks. A full independent protocol/security review remains required.

## Database and recovery

Android uses SQLCipher 4.21.0 for `meshdrop-v2.db`, with a random passphrase wrapped by an Android Keystore AES key. Payloads additionally use row-bound AES-GCM. Tables include requests, packets, deliveries, closures, conversations and a legacy migration marker. Legacy field-encrypted SQLite data is copied transactionally, and old files are deleted after successful migration. Flash and external backups cannot promise secure erasure.

Requests and conversations have seven-day retention; packets and tombstones expire with their scope. Active requests, messages and connection queues are bounded. Device/emulator migration, corruption and process-death tests remain outstanding. Do not infer runtime SQLCipher acceptance from JVM unit tests.

Desktop uses SQLite with AEAD-encrypted payloads and a file-permission-protected key. IDs/timing metadata remain visible; this is weaker than Android SQLCipher/Keystore and does not protect against full-device compromise.

## Responder enrollment

`trusted-authorities.json` is empty by default. Deployment administrators must independently provision genuine issuer public keys, permitted roles and revocation evidence. Credential import verifies issuer signature, exact device ID, expiry, authorized role and revocation status. Evidence older than seven days fails verification. `scripts/issue-responder.mjs` requires an existing P-256 issuer private key; no authority key or government identity is fabricated.

Operational enrollment, credential revocation distribution and actual trust roots are external prerequisites. Desktop and Android both validate the signed credential against the installed authorities before displaying a role. No credential claim should be inferred solely from owning a cryptographic device identity.

## Verification boundary

Unit tests, a desktop-signed Android codec fixture, HPKE negative tests and loopback integration tests are software evidence. No physical GNSS, Wi-Fi Direct, BLE, multi-hop, database or battery acceptance has been performed. The system remains supplementary communication and must not be presented as a guaranteed replacement for official emergency services.

## Coordinated protocol upgrade

Update Android and the native desktop peer together. Previous builds expect an immediate location response and cannot exchange messages with this version. The first signed reply contains a fresh challenge without coordinates. The connecting peer signs that challenge and the server identity. Only then does the server return a signed position and a separate single-use send challenge. The submitting identity must match the authenticated key.

Anyone can generate a participation key. This exchange provides key possession and freshness only. Participating devices can learn the reported location, and the public transport is observable on the network. Use consenting test devices on an isolated network with non-sensitive requests. Do not rely on this build for emergency dispatch.
