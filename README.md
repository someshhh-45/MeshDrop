# MeshDrop

**Decentralized, location-aware disaster communication over local networks.**

MeshDrop is an offline-first peer-to-peer communication project for exchanging assistance requests, offers and private messages when internet access is unavailable. It includes a native Android client, a desktop participant interface and a local rescue coordinator dashboard.

> Development prototype. MeshDrop supplements existing emergency communication channels; it is not a production-certified emergency dispatch system or a replacement for emergency services.

## The problem

Conventional messaging applications depend on internet connectivity and central services. During network disruptions, nearby devices may still be able to communicate over local Wi-Fi. MeshDrop explores how to use those connections while limiting unnecessary message propagation, handling intermittent links and preserving assistance requests.

## Key features

| Challenge | Implemented approach |
| --- | --- |
| Internet dependency | Decentralized TCP-based peer communication |
| Manual peer configuration | mDNS/DNS-SD, Android Network Service Discovery, Wi-Fi Direct and BLE-assisted endpoint discovery |
| Excessive broadcast traffic | Haversine-based geographic routing, adaptive search radius, hop limits and local replication caps |
| Intermittent connectivity | Delay-tolerant store-and-forward delivery, durable acknowledgements and exponential backoff |
| Duplicate packets and spam | Persistent deduplication, token-bucket rate limiting and bounded queues |
| Message authenticity and privacy | Signed packets, nonce-based challenge-response and HPKE-encrypted private messages |
| Lost or closed requests | Persistent lifecycle state and signed closure records |
| Rescue coordination | Separate participant and coordinator interfaces showing locally observed assistance requests |

## Architecture

```mermaid
flowchart LR
    A[Android participant] --> AE[Mesh engine]
    D[React desktop participant] --> B[Local Node.js bridge]
    C[Coordinator dashboard] --> B
    AE <--> |Signed framed TCP| B
    AE <--> |Local peer forwarding| P[Eligible peers]
    AE --> S[(SQLCipher)]
    B --> DS[(SQLite)]
    AE --> G[GPS and routing policy]
    B --> DG[Location and routing policy]
```

The Android and desktop clients share a custom application protocol over TCP. Peer discovery identifies available endpoints; geographic eligibility and signed exchanges determine whether messages may be forwarded. BLE discovers and negotiates Wi-Fi endpoints rather than carrying the SOS payload itself.

The retained libp2p laboratory client uses TCP, mDNS, Noise, Yamux and GossipSub for separate networking experiments and topology monitoring.

## Routing and delivery

MeshDrop uses the **Haversine formula** to calculate distance between coordinates, accounting for both devices' reported location uncertainty. Eligible peers receive bounded, persistent messages; a signed application-level ACK confirms acceptance and storage, rather than simply TCP reception.

```mermaid
flowchart TD
    A[Create assistance request] --> B{Reliable location available?}
    B -->|No| C[Persist while awaiting location]
    C --> B
    B -->|Yes| D[Apply geographic scope]
    D --> E[Discover eligible peers]
    E --> F[Send signed packet]
    F --> G{Durable ACK received?}
    G -->|No| H[Store and retry with backoff]
    H --> E
    G -->|Yes| I[Record delivery]
```

### Configured limits

| Parameter | Default |
| --- | --- |
| Rescue / medical search radius | 500 m → 1 km → 2 km → 4 km |
| Supplies search radius | 250 m → 500 m → 1 km → 2 km |
| Expansion interval | 15 seconds for urgent categories; 30 seconds otherwise |
| Maximum application hop count | 8 |
| Local replication cap | 16 acknowledged outgoing copies per stored packet |
| Assistance request lifetime | 30 minutes |
| Maximum age of recipient GPS fix | 60 seconds |
| Maximum accepted reported GPS uncertainty | 100 m |
| Maximum message frame | 16 KiB |

These are configurable policy values, not measured radio coverage or guarantees of delivery. Congestion can pause expansion, and accepting an offer stops the search. See [routing policy](android/app/src/main/assets/routing-policy.json) and [native architecture](docs/native-application.md).

## Technology stack

| Layer | Technologies |
| --- | --- |
| Desktop | TypeScript, Node.js, React, Vite, WebSocket |
| Mobile | Kotlin, Android SDK |
| Networking | TCP/IP, mDNS/DNS-SD, Wi-Fi Direct, BLE |
| Location | GNSS/GPS, offline GeoJSON boundary datasets |
| Storage | SQLite, SQLCipher, Android Keystore |
| Security | EC/P-256 signatures, SHA-256 device identities, HPKE |
| Legacy networking lab | libp2p, Noise, Yamux, GossipSub |
| Quality | Node test runner, Android unit tests, Oxlint, GitHub Actions |

## Getting started

### Desktop

Requires Node.js 24 and npm. Clone the repository and select the `amster` branch.

```sh
git clone -b amster https://github.com/someshhh-45/MeshDrop.git
cd MeshDrop
npm ci --include=optional
npm run native:desktop
```

Start the frontend in another terminal:

```sh
npm run dev
```

- Participant interface: `http://localhost:5173/`
- Coordinator interface: `http://localhost:5173/admin`
- Legacy networking laboratory: `http://localhost:5173/lab`

The coordinator uses the access code printed by the desktop process. Geographic communication requires a reliable location; browser positioning may be unavailable offline.

### Android

Open `android/` in Android Studio with JDK 17 and Android SDK 36, or run the following with Gradle installed:

```sh
gradle -p android :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
```

A successful [Android CI build](https://github.com/someshhh-45/MeshDrop/actions/workflows/android.yml) also publishes a debug APK artifact. Use matching Android and desktop protocol revisions and consenting devices on an isolated test network. For a controlled demonstration, follow the [rescue workflow guide](docs/rescue-review.md) using non-sensitive test requests.

### Development checks

```sh
npm run check
```

The legacy lab has a separate setup and synthetic peers. See the [native architecture guide](docs/native-application.md) and [geographic routing guide](docs/geographic-routing.md) for the distinction between implementations.

## Repository structure

```text
android/           Native Android application
network/native/    Desktop protocol, discovery and storage
network/           Legacy libp2p networking and tests
src/               React participant, coordinator and lab views
scripts/           Development and verification utilities
docs/              Architecture, validation and operating guides
.github/workflows/ CI workflows
```

## Testing and current status

The [validation record](docs/validation.md) documents software checks from previous revisions, including:

- 23 backend tests and 3 probe regression tests in the documented flood-workflow revision.
- Android unit tests, lint and debug APK builds.
- Loopback TCP interoperability, signed packet verification, duplicate handling, routing and persistence tests.
- Private message encryption interoperability checks.

A successful build or loopback test is not evidence of physical radio coverage. Earlier phone/laptop message exchange was reported, but complete physical acceptance of the current revision, including Wi-Fi Direct, BLE, multi-hop delivery and battery behavior, remains pending.

Public SOS packets are signed but readable on the local network; private messages use HPKE encryption. Location reports authenticate the reporting device, not the physical truth of GPS coordinates. The coordinator observes only its reachable network, and responder trust enrollment requires deployment-specific authorities.

## Documentation

| Guide | Contents |
| --- | --- |
| [Native architecture](docs/native-application.md) | Protocol, discovery, security, storage and lifecycle |
| [Geographic routing](docs/geographic-routing.md) | Routing scope and expansion |
| [Flood assistance workflow](docs/flood-operations.md) | Operational defaults and limitations |
| [Rescue coordinator setup](docs/rescue-review.md) | Controlled demonstration and coordinator workflow |
| [Validation evidence](docs/validation.md) | Recorded automated checks and their scope |
| [Physical test matrix](docs/physical-test-matrix.md) | Pending device and network acceptance tests |
| [Requirements acceptance](docs/acceptance-matrix.md) | Implementation status and remaining gaps |
| [Data licenses](docs/DATA-LICENSES.md) | Offline geographic data provenance |
| [Full specification](docs/task-specification.md) | Original engineering requirements |

