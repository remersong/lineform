#!/usr/bin/env bash
# Builds the hub, installs it on an iPhone simulator and launches it against the local API.
#   ./run.sh                                  just launch
#   EMAIL=you@example.com APP=my-slug ./run.sh  sign in and open an app automatically (autopilot), then screenshot
#   ADD="text" HOME_AFTER=1                     also add an item through the app's own form, then return to the library
# Screenshots go to SHOTS (default ./shots).
set -euo pipefail
cd "$(dirname "$0")"
BUNDLE_ID=dev.lineform.hub
SHOTS=${SHOTS:-shots}
mkdir -p "$SHOTS"

(cd ../.. && pnpm --filter @lineform/runtime build >/dev/null && pnpm --filter @lineform/glyphs build >/dev/null && node apps/web/scripts/make-starter.mjs >/dev/null) # the shared runtime (ADR-028) and icon glyphs (ADR-030) ship in the app
xcodegen generate --quiet
UDID=${UDID:-$(xcrun simctl list devices available -j | node -e '
  const d = JSON.parse(require("fs").readFileSync(0, "utf8")).devices;
  console.log(Object.entries(d).filter(([r]) => r.includes("iOS")).flatMap(([, x]) => x).find((x) => x.name.startsWith("iPhone")).udid);
')}
# Ad-hoc signing ("-"): unsigned apps can't use the Keychain, even in the simulator.
xcodebuild -project Lineform.xcodeproj -scheme Lineform -sdk iphonesimulator -destination "id=$UDID" -derivedDataPath build CODE_SIGN_IDENTITY=- build -quiet
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
open -a Simulator
[ "${FRESH:-0}" = "1" ] && xcrun simctl uninstall "$UDID" "$BUNDLE_ID" 2>/dev/null || true
xcrun simctl install "$UDID" build/Build/Products/Debug-iphonesimulator/Lineform.app

ARGS=(-LineformAPI "${API:-http://localhost:8787}")
[ -n "${EMAIL:-}" ] && ARGS+=(-LineformDevEmail "$EMAIL")
[ -n "${APP:-}" ] && ARGS+=(-LineformOpenApp "$APP")
[ -n "${JOIN:-}" ] && ARGS+=(-LineformJoinLink "$JOIN")      # join an app with this invite link
[ -n "${PREVIEW:-}" ] && ARGS+=(-LineformOpenPreview "$PREVIEW")  # open this app's live preview instead
[ -n "${ADD:-}" ] && ARGS+=(-LineformAutoAdd "$ADD")       # type this into the app's form and tap Add
[ -n "${TAP:-}" ] && ARGS+=(-LineformAutoTap "$TAP")        # tap the app's button with this label (TAP2 for a second one)
[ -n "${TAP2:-}" ] && ARGS+=(-LineformAutoTap2 "$TAP2")
[ -n "${QUIET_NOTIFICATIONS:-}" ] && ARGS+=(-LineformProvisionalNotifications YES)  # notification permission without a prompt
[ -n "${LOG_SAFE_AREA:-}" ] && ARGS+=(-LineformLogSafeArea YES)  # log the bottom safe area the page sees
[ -n "${PRESS_TAKEN:-}" ] && ARGS+=(-LineformTestReminderDone YES)  # press a reminder's Taken action
[ -n "${SCREEN:-}" ] && ARGS+=(-LineformScreen "$SCREEN")  # show a library screen: unwrap:<slug>, icon:<slug>, make or bottom
[ -n "${HOME_AFTER:-}" ] && ARGS+=(-LineformAutoHome YES)  # then go back to the library
[ -n "${REOPEN:-}" ] && ARGS+=(-LineformAutoReopenAfter "$REOPEN")  # …and reopen the app after this many seconds
xcrun simctl launch --terminate-running-process --console-pty "$UDID" "$BUNDLE_ID" "${ARGS[@]}" > "$SHOTS/console.log" 2>&1 &
sleep "${WAIT:-8}"
xcrun simctl io "$UDID" screenshot "$SHOTS/screen.png" >/dev/null 2>&1
grep "LINEFORM:" "$SHOTS/console.log" || true
echo "screenshot: $SHOTS/screen.png"
