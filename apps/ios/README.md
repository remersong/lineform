# Lineform for iPhone (the hub)

A SwiftUI app that runs Lineform apps full screen (docs/ios.md, ADR-002/007).

- **Library:** your apps and the ones shared with you, as tiles. Pull to refresh.
- **Pages** (`Sources/Pages.swift`): Library, Requests (changes asked for across your apps), Ideas (your private list) and
  Make an app. The first three show the same data as the website. The logo or the page's name in the header opens the list. To add one, add a case to
  `HubPageID` and a view to the switch in `Library.swift`.
- **Make an app** (ADR-061, `Sources/MakeApp.swift`): the website's `/start`, told for a phone. `MakeWithAI.swift` lists the AIs from
  `apps/web/public/start/ais.json`, `StarterApp.swift` runs the template, and `Website.swift` has the ways to get to a computer.
  The template is built by `apps/web/scripts/make-starter.mjs`, which the scripts below run first.
- **Header** (`HubHeader`): the same on every page, with your favorites in it. Tap one to open it; tap
  Edit, or hold one, to change them.
- **Running an app:** each app runs in its own `WKWebView`, served from files saved on the phone through
  `lineform://<appId>/` (its own origin, so separate storage) with the app CSP. Files are stored once by content hash and
  checked on download, so versions that share files don't download them twice.
- **Fast:** a pre-warmed spare web view makes opening instant (spike S1), and the last 3 apps stay alive so switching
  back keeps their place. The handle at the bottom goes back to the library.
- **Bridge:** `hello`/`init` (token, user, app, theme, safe areas), token refresh, title, home, error reports. Reminders
  answer "not yet" (D6 is next).
- **When things go wrong:** an app that doesn't start within 10 s gets a notice with Reload; app errors show a toast.
- **Offline:** the library and apps open from what's saved on the phone, with a notice; data needs a connection.
- **Sign-in:** dev sign-in for a local server; the session lives in the Keychain.

Which build does what (Debug, Team, Release) is in `docs/ios.md`.

## Run (Simulator, against the local API)
```sh
cd apps/api && pnpm dev                 # in another terminal
./run.sh                                # build, install, launch
EMAIL=you@example.com APP=my-slug ADD="hello" HOME_AFTER=1 ./run.sh   # autopilot: sign in, open, add an item, go home
API=http://localhost:9999 APP=my-slug ./run.sh                        # try offline (nothing listens there)
```
`run.sh` prints the hub's `LINEFORM:` log lines and saves a screenshot. `FRESH=1` reinstalls from scratch.

## Run on your own iPhone (free Apple ID, same Wi-Fi)
```sh
cd apps/api && npx wrangler dev --ip 0.0.0.0   # reachable from the phone (dev sign-in: home Wi-Fi only)
cd apps/ios && ./device.sh                      # build, sign with your personal team, install, launch
```
First time: enable Developer Mode on the phone (Settings → Privacy & Security), then after installing trust the
developer (Settings → General → VPN & Device Management) and allow local network access when asked. Free provisioning
expires after 7 days; run `./device.sh` again.

## TestFlight
```sh
cd apps/ios && ./testflight.sh                  # build and sign; prints the .ipa to drag into Transporter
cd apps/ios && ./testflight.sh external         # the same, for outside testers and public links
```
What it needs, and who can install it, is in `docs/ios.md`.

## Look
- **Name:** `Brand.name` in `Sources/Logo.swift`, plus `CFBundleDisplayName` and the permission texts in `project.yml`.
- **Logo:** `LogoMark` draws it as lines, in the gradient or one color; `LogoDrawing` animates it (still with Reduce
  Motion). It's on the launch screen, sign-in, the header (where it draws itself as you pull to refresh, instead of the
  system's spinner, with a large faint one behind), the button back to the library in each app's panel, and wherever the
  hub is loading or empty.
  The source is `docs/logo/03-four-piece.svg`; the app icon is `10-icon-warm.svg` in `Sources/Assets.xcassets`.
- **Color:** `BrandColor.defaultHex`, the logo's vermilion. Account can try others. The header's glow, the cream surfaces
  and dark-mode text are all worked out from it (`Library.swift`), so they follow. `LaunchBackground` is a fixed copy.
