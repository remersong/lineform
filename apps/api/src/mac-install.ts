// /mac.sh installs the Mac app (ADR-043): Electron from its own releases, checked against the hash we ship, with our name, icon
// and the small part that opens and updates the app (apps/desktop/shell). Downloads made in Terminal aren't quarantined, so macOS
// opens the app without a paid Developer ID. The script says what it does as it goes, and changes nothing until it's all there.
import { Hono } from "hono";
import type { AppEnv } from "./env";

export const macRoutes = new Hono<AppEnv>();

macRoutes.get("/mac.sh", (c) => {
  const { origin } = new URL(c.req.url);
  return c.body(macInstaller(origin), 200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
});

export const macInstaller = (origin: string) => `#!/bin/bash
# Installs Lineform for Mac, or replaces an older copy. To remove it, move Lineform to the Trash and delete
# ~/Library/Application Support/Lineform. Your apps' folders are separate, and stay.
set -euo pipefail

main() {
  local site="${origin}" arch dest work app info
  fail() { echo; echo "Lineform wasn't installed: $1" >&2; exit 1; }

  [ "$(uname -s)" = "Darwin" ] || fail "this is the Mac app, and this isn't a Mac."
  [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 13 ] || fail "it needs macOS 13 or newer."
  if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = "1" ]; then arch=arm64; else arch=x64; fi
  dest="\${LINEFORM_APPLICATIONS:-/Applications}"
  if [ ! -w "$dest" ]; then dest="$HOME/Applications"; mkdir -p "$dest"; fi
  if pgrep -f "$dest/Lineform.app/Contents/MacOS/Lineform" >/dev/null; then fail "it's open. Quit Lineform, then run this again."; fi

  work="$(mktemp -d)"
  trap "rm -rf '$work'" EXIT
  info="$work/desktop.json"
  curl -fsSL "$site/desktop.json" -o "$info" || fail "$site can't be reached."
  get() { plutil -extract "$1" raw -o - "$info" 2>/dev/null || fail "the site doesn't have the Mac app right now."; }
  check() { [ "$(shasum -a 256 "$1" | cut -d' ' -f1)" = "$2" ] || fail "a download was damaged. Run this again."; }

  local electron; electron="$(get electron.version)"
  echo "Downloading Lineform for Mac (about 120 MB)"
  curl -fL --progress-bar "https://github.com/electron/electron/releases/download/v$electron/electron-v$electron-darwin-$arch.zip" -o "$work/electron.zip" || fail "the download stopped. Run this again."
  check "$work/electron.zip" "$(get "electron.$arch")"
  ditto -xk "$work/electron.zip" "$work/electron"
  app="$work/Lineform.app"
  mv "$work/electron/Electron.app" "$app"

  local inside="$app/Contents/Resources/app" name plist="$app/Contents/Info.plist"
  mkdir -p "$inside"
  for name in boot.mjs update.mjs package.json icon.icns; do
    curl -fsSL "$site/desktop/$name" -o "$inside/$name" || fail "the download stopped. Run this again."
    check "$inside/$name" "$(get "shell.\${name%%.*}")"
  done
  mv "$inside/icon.icns" "$app/Contents/Resources/lineform.icns"
  printf '%s' "$site" > "$inside/origin.txt"
  rm -f "$app/Contents/Resources/default_app.asar" "$app/Contents/Resources/electron.icns"
  mv "$app/Contents/MacOS/Electron" "$app/Contents/MacOS/Lineform"
  cp "$work/electron/LICENSE" "$work/electron/LICENSES.chromium.html" "$app/Contents/Resources/"
  plutil -replace CFBundleName -string Lineform "$plist"
  plutil -replace CFBundleDisplayName -string Lineform "$plist"
  plutil -replace CFBundleExecutable -string Lineform "$plist"
  plutil -replace CFBundleIdentifier -string dev.lineform.desktop "$plist"
  plutil -replace CFBundleIconFile -string lineform.icns "$plist"
  for name in NSAudioCaptureUsageDescription NSBluetoothAlwaysUsageDescription NSBluetoothPeripheralUsageDescription NSCameraUsageDescription NSMicrophoneUsageDescription; do
    plutil -remove "$name" "$plist" 2>/dev/null || true
  done
  codesign --force --deep --sign - "$app" 2>/dev/null || fail "macOS couldn't sign it."

  echo "Setting it up"
  local version; version="$(ELECTRON_RUN_AS_NODE=1 "$app/Contents/MacOS/Lineform" "$inside/update.mjs")" || fail "the download stopped. Run this again."
  [ "\${version%% *}" = "Version" ] || fail "the app's files didn't arrive. Run this again."

  rm -rf "$dest/Lineform.app"
  mv "$app" "$dest/Lineform.app"
  echo "Done. Lineform is in $dest."
  [ -n "\${LINEFORM_NO_OPEN:-}" ] || open "$dest/Lineform.app"
}

# Wrapped in a function so a download that's cut off runs nothing.
main
`;
