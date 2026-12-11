# Native assistance application

This branch adds an Android application path, replacing the probe-only launcher. It is under development, not an accepted production release. See acceptance-matrix.md for release gates.

## Operation

Install the debug APK built by the Android workflow, open MeshDrop, grant precise location and nearby-device permissions, and select Start offline communication. The foreground notification permits stopping the service. Android restrictions still apply; a force-stopped app does not run or restart itself. After a device restart, open the app and start communication again. Existing encrypted local requests are recovered. Start requires explicit consent to sharing position with participating peers.

Use the same local Wi-Fi network initially. Internet access is unnecessary at runtime. Android NSD advertises `_meshdrop-app._tcp.` on TCP port 42420. Wi-Fi Direct DNS-SD discovers the same application capability, forms a group, and uses the same TCP protocol. Group-owner devices learn reachable clients from authenticated inbound exchanges. OEM compatibility, service discovery and simultaneous LAN/P2P support require physical testing.

BLE advertises an application UUID and exposes a GATT characteristic with a seven-byte capability: version byte 1, IPv4 address (four bytes), unsigned big-endian TCP port (two bytes). The advertised address must be site-local. It negotiates a Wi-Fi endpoint only; it is not an independent BLE messaging transport. Bluetooth scanning is limited to ten seconds per minute, with bounded GATT connections and timeouts. A reachable Wi-Fi transport is still necessary.

## Geography and endpoint policy

The APK bundles the publisher's simplified India ADM1 GeoJSON snapshot with metadata, provenance and SHA-256 integrity checking. Source: geoBoundaries gbOpen, DataMeet India community. License: [CC BY 2.5 India](https://creativecommons.org/licenses/by/2.5/in/). Metadata identifies boundary year 2011; this is not evidence of current legal boundaries. No modifications to publisher geometry were made, only gzip compression. The snapshot URL, publisher boundary ID and full metadata are in `app/src/main/assets/boundaries.metadata.json`.

This pack provides state-level association, not district/local/country coverage. Dataset correctness and suitability must be reviewed before release. Simplification and source uncertainty are not included in GNSS accuracy; the resolver is not a certified geofence. Point-in-polygon handles holes and multipolygons, filters bounding boxes, and rejects uncertainty rectangles intersecting edges. Polar and antimeridian cases fail closed.

Requests use immutable originating evidence. Receiver positioning must be current, accurate and non-mock according to available Android indicators. Cached uncertainty grows by an engineering assumption of 2 m/s and expires within 60 seconds; this is not a physical guarantee. Signed reports authenticate the reporter, not physical coordinates. No ranging or trusted anchor is claimed.

The SearchPolicy defaults (500/1000/2000/4000 m, 30-second expansion, 30-minute expiry, eight-hop safety cap, 16 acknowledged recipients per stored packet) are engineering choices, not emergency-response standards. Congestion pauses expansion. The last permitted radius stops expansion, not delivery retries to eligible peers inside that scope. Per-device bounds do not establish a global replication budget across a partitioned network. Administrative boundaries associate origins; default distance routing can cross state borders. A strict-region flag is understood by the receiver but is not a production deployment configuration yet.

## Lifecycle and persistence

Request creation with unavailable positioning is durably awaiting location. A valid fix and boundary association enqueue signed requests. Timed retries use exponential backoff, priority for closure, duplicate rejection, bounded workers and bounded admission. Offers do not automatically stop search. Explicit volunteer acceptance stops search but is visibly unverified; trusted responder acceptance is not implemented. Accepted assistance remains distinct from resolved assistance.

Cancellation, acceptance and resolution issue signed requester-owned closure records. Receiver persistence atomically stores a closure and its tombstone. Later request/offer packets are rejected. Closure delivery is delayed by partitions, geographic eligibility and expiry; already displayed information cannot be recalled. Local lifecycle updates and closure emission use durable reconciliation after restart.

SQLite schema version 1 has packets, requests, closures and deliveries. Request and packet payloads use AES-256-GCM under an Android Keystore key with row-specific associated data. SQLite indexes, IDs, types and timings remain plaintext. This is **field encryption**, not SQLCipher/full-database encryption. No database key is hardcoded. Missing Keystore keys or corrupted payloads fail rather than resetting silently. Schema upgrades are rejected until a migration is implemented.

## Security and protocol

Each device has an Android Keystore EC signing key. Device ID is SHA-256 of the X.509 public key. Frames are a four-byte big-endian length followed by UTF-8 JSON, limited to 16 KiB. The client sends a UUID challenge. The server signs a response binding that challenge, its current location, timestamp and a fresh reverse challenge. The sender signs its envelope bound to the reverse challenge. The receiver validates signature, expiry, origin, scope, quota and location, then returns a signed ACK only after durable storage.

SOS content is a **signed public announcement**, not E2E encrypted. An observer on the local link can read this native protocol. Do not send private personal information. Android private chat, authenticated recipient-key distribution and reviewed E2E session protocol remain blockers. Hop fields are relay metadata; malicious relays can alter them. Duplicate persistence, expiry and local quotas are additional controls, not complete Sybil protection.

The Android protocol is versioned separately from the desktop libp2p protocol. Desktop-to-Android assistance interoperability is not yet implemented. Existing desktop/probe tooling remains available but must not be presented as proof of cross-platform SOS delivery.
