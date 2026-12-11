# Validation evidence

Local desktop baseline: backend strict type check passed, 13 existing network tests and 3 probe tests passed, Vite build passed. Additional envelope-lifetime regression test and updated code are being rechecked.

Local Android build: dependencies initially could not resolve through the execution environment's Java network configuration. No successful compilation, APK, native integration, hardware test or production acceptance is claimed at this point. CI results will be recorded after the branch is pushed.

Physical tests: blocked, no Android hardware attached. No synthetic or loopback observation counts as physical validation.
