# Physical acceptance — all results blocked

No phones were attached during this implementation session. Every physical test below is **Blocked / not performed**. Unit tests, signed interoperability fixtures and loopback TCP tests are not physical evidence.

Use the Android CI APK. For a laptop run `npm ci`, `npm run native:desktop`, and `npm run dev`, then open `/native`. Keep the old connectivity-probe utility separate; it does not test the new application protocol. Both devices must use the same bundled policy/data hash. A laptop browser may lack offline positioning; this must fail closed rather than invent coordinates.

| Test | Required observation | Result |
|---|---|---|
| WAN disabled; local Wi-Fi retained | Actual automatic phone/laptop discovery and signed packet exchange | Blocked |
| Native GNSS outdoors | Provider, age, accuracy and permission behavior with no internet | Blocked |
| Eligible vs excluded device | In-scope delivery; out-of-scope rejection | Blocked |
| Three/four devices | Actual intermediate forwarding, hop and replication constraints | Blocked |
| Expansion | New eligible recipients only after policy stage increases | Blocked |
| Offer/accept/resolve | ACK distinct from offer, acceptance distinct from resolution | Blocked |
| Cancel during partition | Durable signed closure suppresses stale replay when reachable | Blocked |
| Disconnect/reconnect | Retried pending packets without uncontrolled duplication | Blocked |
| Process kill/restart | Requests, messages, receipts and closures recover | Blocked |
| Device restart | Explicit app restart restores durable state | Blocked |
| Wi-Fi Direct | Discovery, group owner/client sockets and reconnect on each OEM | Blocked |
| BLE | Advertising, scan cycle and actual GATT endpoint read | Blocked |
| Private message via relay | Recipient decrypts; unrelated relay cannot decrypt | Blocked |
| SQLCipher | Database unreadable without key, Keystore key loss fails safely | Blocked |
| Legacy migration | Transaction recovery under interrupted migration | Blocked |
| Permissions and stop | Denied/revoked permissions fail clearly; Stop closes radios | Blocked |
| Responder credentials | Real enrolled issuer, expiry, wrong device and revoked credential | Blocked |
| Location failure/spoof | No invented fix; stale/mock/uncertain evidence rejected | Blocked |
| Boundary/policy mismatch | Fail-closed rejection | Blocked |
| Battery/background | Foreground notification, OS limits and service termination | Blocked |

Record device model, Android version, transport, APK commit/hash, policy/data hashes, actions, timestamps, observed result and logs without private content for every real test. Do not fill in passed results without those observations.
