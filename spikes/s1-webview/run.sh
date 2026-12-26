#!/usr/bin/env bash
# Builds the probe bundle and the harness, then runs the harness twice on a fresh simulator install.
# Results land in spikes/s1-webview/results/run-{1,2}.log (one S1RESULT JSON line per step).
set -euo pipefail
cd "$(dirname "$0")"

BUNDLE_ID=dev.lineform.spike.s1

pnpm --filter @lineform-spike/s1-web build
(cd ios && xcodegen generate --quiet)

UDID=${UDID:-$(xcrun simctl list devices available -j | node -e '
  const d = JSON.parse(require("fs").readFileSync(0, "utf8")).devices;
  const phone = Object.entries(d).filter(([rt]) => rt.includes("iOS")).flatMap(([, ds]) => ds).find((x) => x.name.startsWith("iPhone"));
  if (!phone) { console.error("No available iPhone simulator. Install one: xcodebuild -downloadPlatform iOS"); process.exit(1); }
  console.log(phone.udid);
')}
echo "Simulator: $UDID"

xcodebuild -project ios/LineformS1.xcodeproj -scheme LineformS1 -sdk iphonesimulator \
  -destination "id=$UDID" -derivedDataPath ios/build CODE_SIGNING_ALLOWED=NO build -quiet

xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl uninstall "$UDID" "$BUNDLE_ID" 2>/dev/null || true
xcrun simctl install "$UDID" ios/build/Build/Products/Debug-iphonesimulator/LineformS1.app

mkdir -p results
for run in 1 2; do
  SIMCTL_CHILD_S1_AUTOEXIT=1 xcrun simctl launch --console-pty --terminate-running-process "$UDID" "$BUNDLE_ID" \
    | tee "results/run-$run.log" | grep -E '^S1(RESULT|DONE|ERROR)' || true
done
