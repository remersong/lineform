#!/usr/bin/env bash
# Build the hub for TestFlight and sign it, ready to upload with Transporter.
#
#   ./testflight.sh            the team: the Team configuration, marked internal only
#   ./testflight.sh external   outside testers and public links: the Release configuration, which Apple reviews
#   PROFILE=/path/to/other.mobileprovision ./testflight.sh
#
# Needs the App Store provisioning profile, and its Apple Distribution certificate and private key in the Keychain
# (docs/ios.md, "TestFlight"). An internal-only build can never go to outside testers; upload an external one instead.
set -euo pipefail
cd "$(dirname "$0")"

case "${1:-team}" in
  team) CONFIG=Team INTERNAL_ONLY=true ;;
  external) CONFIG=Release INTERNAL_ONLY=false ;;
  *) echo "Usage: ./testflight.sh [team|external]"; exit 1 ;;
esac

PROFILE=${PROFILE:-$HOME/Documents/lineform-signing/Lineform_App_Store.mobileprovision}
[ -f "$PROFILE" ] || { echo "No provisioning profile at $PROFILE. Set PROFILE=..."; exit 1; }
OUT=build-testflight
rm -rf "$OUT/Lineform.xcarchive" "$OUT/export" # "derived" stays, so the next build is faster
mkdir -p "$OUT"

security cms -D -i "$PROFILE" -o "$OUT/profile.plist" 2>/dev/null
UUID=$(plutil -extract UUID raw "$OUT/profile.plist")
TEAM=$(plutil -extract TeamIdentifier.0 raw "$OUT/profile.plist")
INSTALLED="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
mkdir -p "$INSTALLED"
cp "$PROFILE" "$INSTALLED/$UUID.mobileprovision"

# Every upload needs a higher build number than the last, so it's the time (UTC).
BUILD=$(date -u +%Y%m%d%H%M)

(cd ../.. && pnpm --filter @lineform/runtime build >/dev/null && pnpm --filter @lineform/glyphs build >/dev/null && node apps/web/scripts/make-starter.mjs >/dev/null) # they ship in the app
xcodegen generate -q
xcodebuild archive -project Lineform.xcodeproj -scheme Lineform -configuration "$CONFIG" -destination 'generic/platform=iOS' \
  -archivePath "$OUT/Lineform.xcarchive" -derivedDataPath "$OUT/derived" -quiet \
  CURRENT_PROJECT_VERSION="$BUILD" DEVELOPMENT_TEAM="$TEAM" CODE_SIGN_STYLE=Manual \
  CODE_SIGN_IDENTITY="Apple Distribution" PROVISIONING_PROFILE_SPECIFIER="$UUID"

cat > "$OUT/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>export</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>Apple Distribution</string>
  <key>provisioningProfiles</key><dict><key>dev.lineform.hub</key><string>$UUID</string></dict>
  <key>manageAppVersionAndBuildNumber</key><false/>
  <key>testFlightInternalTestingOnly</key><$INTERNAL_ONLY/>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$OUT/Lineform.xcarchive" -exportOptionsPlist "$OUT/export.plist" -exportPath "$OUT/export" -quiet

echo "Build $BUILD ($CONFIG) is ready. Drag this into Transporter and click Deliver:"
echo "$PWD/$OUT/export/Lineform.ipa"
