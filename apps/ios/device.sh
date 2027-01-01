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
BUNDLE_ID=${BUNDLE_ID:-dev.lineform.hub.$(echo "$TEAM" | tr 'A-Z' 'a-z')}
API=${API:-http://$(ipconfig getifaddr en0 || ipconfig getifaddr en1):8787}
# Dev sign-in only exists on a local server; for the live one you sign in with Google on the phone.
case "$API" in https://*) EMAIL=${EMAIL-} ;; *) EMAIL=${EMAIL-rob@example.com} ;; esac

# Prints "<udid> <coredevice id> <pairing state> <name>" for each iPhone this Mac can see.
phones() {
  local out; out=$(mktemp)
  xcrun devicectl list devices --json-output "$out" >/dev/null 2>&1 || true
  node -e '
    const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8") || "{}");
    for (const d of j.result?.devices ?? []) if (d.hardwareProperties?.platform === "iOS")
      console.log([d.hardwareProperties.udid, d.identifier, d.connectionProperties?.pairingState, d.deviceProperties.name.replace(/ /g, "_")].join(" "));' "$out"
  rm -f "$out"
}
PHONE=$(phones | head -1)
[ -n "$PHONE" ] || { echo "No iPhone found. Plug it in and unlock it, then run this again."; exit 1; }
read -r UDID COREDEVICE PAIRING NAME <<<"$PHONE"
if [ "$PAIRING" != "paired" ]; then
  echo "Asking ${NAME//_/ } to trust this Mac: unlock the phone, tap Trust and enter your passcode."
  xcrun devicectl manage pair --device "$COREDEVICE" >/dev/null 2>&1 || true
  for _ in $(seq 1 60); do
    read -r UDID COREDEVICE PAIRING NAME <<<"$(phones | head -1)"
    [ "${PAIRING:-}" = "paired" ] && break
    sleep 2
  done
  [ "${PAIRING:-}" = "paired" ] || { echo "Still not paired. Unplug and replug, unlock, tap Trust, then run this again."; exit 1; }
fi
echo "Phone: ${NAME//_/ }   Team: $TEAM   App id: $BUNDLE_ID   API: $API"

(cd ../.. && pnpm --filter @lineform/runtime build >/dev/null && pnpm --filter @lineform/glyphs build >/dev/null && node apps/web/scripts/make-starter.mjs >/dev/null) # the shared runtime (ADR-028) and icon glyphs (ADR-030) ship in the app
xcodegen generate -q
xcodebuild -project Lineform.xcodeproj -scheme Lineform -configuration Debug -destination "id=$UDID" -derivedDataPath build-device \
  DEVELOPMENT_TEAM="$TEAM" PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE_ID" CODE_SIGN_STYLE=Automatic \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration build -quiet

xcrun devicectl device install app --device "$COREDEVICE" build-device/Build/Products/Debug-iphoneos/Lineform.app >/dev/null
echo "Installed. Launching…"
xcrun devicectl device process launch --terminate-existing --device "$COREDEVICE" "$BUNDLE_ID" -- -LineformAPI "$API" ${EMAIL:+-LineformDevEmail "$EMAIL"} >/dev/null \
  || echo "Couldn't launch it from here (usually: trust the developer first in Settings → General → VPN & Device Management). Then open Lineform on the phone."
if [ -n "$EMAIL" ]; then echo "On the phone: sign in with $EMAIL and server $API if asked."; else echo "On the phone: tap Continue with Google (server $API)."; fi
