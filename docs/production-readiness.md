> Historical milestone note. For this branch, use [the current acceptance matrix](acceptance-matrix.md) and [native implementation notes](native-application.md). Statements below describe the earlier implementation.

# Production readiness
The current transport is a desktop Node.js LAN peer with a localhost browser bridge. Geographic expansion is an isolated lab feature, not GPS routing. Do not rely on it for emergencies.
## Current refactor
- Policy, message validation, signing, rate limiting and atomic JSON writes are independent modules.
- Search state is saved locally; existing scope signatures and wire version are preserved.
- Unit tests and CI checks are required. Frontend build does not type-check the entire peer backend.
## Release blockers
1. Real device positioning with consent, accuracy and freshness checks; licensed offline boundaries and receiver-side validation.
2. Durable request lifecycle including cancellation, offer acceptance and retry reconciliation.
3. Native Android transport and physical offline-device integration tests.
4. End-to-end encryption, secure key storage, responder authorization, authenticated bridge.
5. Backend type checks, fuzzing, performance and security testing; operational recovery.
Location assertions are not proof of physical location. Geographic routing may fail when no eligible relay exists.
