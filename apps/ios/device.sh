#!/usr/bin/env bash
# Build the hub, sign it with your free Apple ID team, install it on a plugged-in iPhone and launch it pointed at the
# API running on this Mac (cd apps/api && npx wrangler dev --ip 0.0.0.0). The phone must be on the same Wi-Fi.
#
#   ./device.sh                      first time: also signs in as $EMAIL
#   EMAIL=you@example.com ./device.sh
#   API=http://192.168.1.50:8787 ./device.sh
#
# First run on a phone: enable Developer Mode (Settings → Privacy & Security → Developer Mode, restart), and after
# installing trust the developer (Settings → General → VPN & Device Management). Free provisioning lasts 7 days;
# run this again to renew.
set -euo pipefail
cd "$(dirname "$0")"

TEAM=${TEAM:-$(defaults read com.apple.dt.Xcode IDEProvisioningTeamByIdentifier 2>/dev/null | sed -n 's/.*teamID = \([A-Z0-9]*\);/\1/p' | head -1)}
[ -n "$TEAM" ] || { echo "No Apple ID team in Xcode. Add your Apple ID in Xcode → Settings → Accounts, or set TEAM=..."; exit 1; }
# Free teams need an app id nobody else has registered, so it includes the team.
BUNDLE_ID=${BUNDLE_ID:-dev.euclid.hub.$(echo "$TEAM" | tr 'A-Z' 'a-z')}
API=${API:-http://$(ipconfig getifaddr en0 || ipconfig getifaddr en1):8787}
EMAIL=${EMAIL:-rob@example.com}

DEVICES=$(xcrun devicectl list devices --json-output /dev/stdout 2>/dev/null | node -e '
  const j = JSON.parse(require("fs").readFileSync(0, "utf8").replace(/^[^{]*/, ""));
  for (const d of j.result?.devices ?? []) if (d.hardwareProperties?.platform === "iOS" && d.connectionProperties?.pairingState === "paired")
    console.log(d.hardwareProperties.udid + " " + d.identifier + " " + d.deviceProperties.name.replace(/ /g, "_"));')
[ -n "$DEVICES" ] || { echo "No paired iPhone found. Plug it in, unlock it and tap Trust, then run this again."; exit 1; }
read -r UDID COREDEVICE NAME <<<"$(echo "$DEVICES" | head -1)"
echo "Phone: ${NAME//_/ }   Team: $TEAM   App id: $BUNDLE_ID   API: $API"

xcodegen generate -q
xcodebuild -project Euclid.xcodeproj -scheme Euclid -configuration Debug -destination "id=$UDID" -derivedDataPath build-device \
  DEVELOPMENT_TEAM="$TEAM" PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE_ID" CODE_SIGN_STYLE=Automatic \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration build -quiet

xcrun devicectl device install app --device "$COREDEVICE" build-device/Build/Products/Debug-iphoneos/Euclid.app >/dev/null
echo "Installed. Launching…"
xcrun devicectl device process launch --terminate-existing --device "$COREDEVICE" "$BUNDLE_ID" -EuclidAPI "$API" -EuclidDevEmail "$EMAIL" >/dev/null \
  || echo "Couldn't launch it from here (usually: trust the developer first in Settings → General → VPN & Device Management). Then open Euclid on the phone."
echo "On the phone: sign in with $EMAIL and server $API if asked."
