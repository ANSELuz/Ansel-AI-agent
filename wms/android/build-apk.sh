#!/usr/bin/env bash
# Builds the Android release APK from the web app in ../app.
#   bash wms/android/build-apk.sh
# Needs: JDK 17 or newer, the Android SDK (platform 35, build-tools 35.0.0), node (for the secret scan).
# Signing: set ANSEL_KEYSTORE, ANSEL_KEYSTORE_PASSWORD, ANSEL_KEY_ALIAS, ANSEL_KEY_PASSWORD
# (or put the same values in android/keystore.properties). Without them the APK is built unsigned.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"

# Refuse to package a folder that contains a server-only key or a password.
node "$here/../scripts/check-secrets.mjs"

cd "$here"
chmod +x ./gradlew
./gradlew --no-daemon assembleRelease

apk="$here/app/build/outputs/apk/release/app-release.apk"
echo
echo "APK: $apk"
if [ -n "${ANSEL_KEYSTORE:-}" ] || [ -f "$here/keystore.properties" ]; then
  echo "Signed with the release key. Check it with: apksigner verify --print-certs \"$apk\""
else
  echo "NOTE: unsigned build. It cannot be installed on a phone until it is signed."
fi
