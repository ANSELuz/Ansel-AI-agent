#!/usr/bin/env bash
# Builds the signed Android release APK:  bash wms/mobile/scripts/build-android.sh
# Needs: JDK 21 (or 17+), the Android SDK with platform 36 and build-tools 36.0.0, Node 22 or newer.
# Signing: ANSEL_KEYSTORE, ANSEL_KEYSTORE_PASSWORD, ANSEL_KEY_ALIAS, ANSEL_KEY_PASSWORD in the environment,
# or the same keys in android/keystore.properties. Without them the APK is unsigned and cannot be installed.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
cd "$here"

npm install --no-audit --no-fund
npm run copy-web          # runs the secret scan first; www/ is generated, never committed
npx cap sync android      # copies www/ and the Capacitor plugins into the Android project

cd android
chmod +x ./gradlew
./gradlew --no-daemon assembleRelease

apk="$here/android/app/build/outputs/apk/release/app-release.apk"
echo
echo "APK: $apk"
if [ -n "${ANSEL_KEYSTORE:-}" ] || [ -f "$here/android/keystore.properties" ]; then
  echo "Signed with the release key. Check it: apksigner verify --print-certs \"$apk\""
else
  echo "NOTE: unsigned build. Set the signing variables (see README section 14) before installing."
fi
