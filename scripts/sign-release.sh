#!/usr/bin/env bash
# Run on a trusted signing host from the repository root.
set -euo pipefail
umask 077
: "${ANDROID_HOME:?Set Android SDK root}" "${MESH_KEYSTORE:?Missing external keystore}" "${MESH_ALIAS:?Missing alias}"
: "${MESH_STORE_PASSWORD:?Missing store password}" "${MESH_KEY_PASSWORD:?Missing key password}" "${MESH_CERT_SHA256:?Missing approved signer digest}"
[[ "$MESH_CERT_SHA256" =~ ^[[:xdigit:]]{64}$ ]] || { echo "Expected SHA-256 hex" >&2; exit 1; }
[[ -f "$MESH_KEYSTORE" && ! -e MeshDrop-release.apk ]] || { echo "Check keystore or existing output" >&2; exit 1; }
tools="$ANDROID_HOME/build-tools/35.0.0"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
(
 unset MESH_STORE_PASSWORD MESH_KEY_PASSWORD
 node --import tsx scripts/audit-packs.mjs
 npm run check
 gradle --no-daemon -p android :app:clean :app:testReleaseUnitTest :app:lintRelease :app:assembleRelease
 "$tools/zipalign" -f -P 16 4 android/app/build/outputs/apk/release/app-release-unsigned.apk "$tmp/aligned.apk"
)
"$tools/apksigner" sign --ks "$MESH_KEYSTORE" --ks-key-alias "$MESH_ALIAS" \
 --ks-pass env:MESH_STORE_PASSWORD --key-pass env:MESH_KEY_PASSWORD \
 --out "$tmp/release.apk" "$tmp/aligned.apk"
unset MESH_STORE_PASSWORD MESH_KEY_PASSWORD
"$tools/apksigner" verify --verbose --print-certs "$tmp/release.apk" > "$tmp/cert"
digest=$(awk '/^Signer #1 certificate SHA-256 digest:/ {print $NF}' "$tmp/cert")
[[ "${digest,,}" == "${MESH_CERT_SHA256,,}" ]] || { echo "Signer mismatch" >&2; exit 1; }
"$tools/zipalign" -c -P 16 4 "$tmp/release.apk"
cp "$tmp/release.apk" MeshDrop-release.apk
sha256sum MeshDrop-release.apk
