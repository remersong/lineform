#!/usr/bin/env bash
# Loads the builder's output (out/good, from `pnpm bench`) in the S1 iOS harness and prints what rendered.
# Leaves the S1 harness's Bundles/test-app replaced; `pnpm spike:s1` rebuilds it.
set -euo pipefail
cd "$(dirname "$0")/.."
S1=../s1-webview
BUNDLE_ID=dev.lineform.spike.s1

[ -f out/good/index.html ] || { echo "Run 'pnpm bench' first"; exit 1; }
rm -rf "$S1/ios/Bundles/test-app" && mkdir -p "$S1/ios/Bundles" && cp -R out/good "$S1/ios/Bundles/test-app"
rm -f "$S1/ios/Bundles/test-app/files.json"
(cd "$S1/ios" && xcodegen generate --quiet)

UDID=${UDID:-$(xcrun simctl list devices available -j | node -e '
  const d = JSON.parse(require("fs").readFileSync(0, "utf8")).devices;
  console.log(Object.entries(d).filter(([rt]) => rt.includes("iOS")).flatMap(([, ds]) => ds).find((x) => x.name.startsWith("iPhone")).udid);
')}
xcodebuild -project "$S1/ios/LineformS1.xcodeproj" -scheme LineformS1 -sdk iphonesimulator -destination "id=$UDID" \
  -derivedDataPath "$S1/ios/build" CODE_SIGNING_ALLOWED=NO build -quiet
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl uninstall "$UDID" "$BUNDLE_ID" 2>/dev/null || true
xcrun simctl install "$UDID" "$S1/ios/build/Build/Products/Debug-iphonesimulator/LineformS1.app"

# Launch without auto-exit so the app stays up for the screenshot, then stop it.
SIMCTL_CHILD_S1_SMOKE=1 xcrun simctl launch --console-pty --terminate-running-process "$UDID" "$BUNDLE_ID" > out/smoke.log 2>&1 &
for _ in $(seq 1 30); do grep -q '^S1SMOKE' out/smoke.log 2>/dev/null && break; sleep 1; done
xcrun simctl io "$UDID" screenshot out/smoke.png >/dev/null 2>&1
xcrun simctl terminate "$UDID" "$BUNDLE_ID" 2>/dev/null || true
grep '^S1SMOKE' out/smoke.log || { echo "No smoke result"; tail -20 out/smoke.log; exit 1; }
echo "Screenshot: $(pwd)/out/smoke.png"
