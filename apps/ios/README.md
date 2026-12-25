# Euclid for iPhone (the hub)

A SwiftUI app that runs Euclid apps full screen (docs/ios.md, ADR-002/007).

- **Library:** your apps and the ones shared with you, as tiles. Pull to refresh.
- **Running an app:** each app runs in its own `WKWebView`, served from files saved on the phone through
  `euclid://<appId>/` (its own origin, so separate storage) with the app CSP. Files are stored once by content hash and
  checked on download, so versions that share files don't download them twice.
- **Fast:** a pre-warmed spare web view makes opening instant (spike S1), and the last 3 apps stay alive so switching
  back keeps their place. The handle at the bottom goes back to the library.
- **Bridge:** `hello`/`init` (token, user, app, theme, safe areas), token refresh, title, home, error reports. Reminders
  answer "not yet" (D6 is next).
- **When things go wrong:** an app that doesn't start within 10 s gets a notice with Reload; app errors show a toast.
- **Offline:** the library and apps open from what's saved on the phone, with a notice; data needs a connection.
- **Sign-in:** dev sign-in for a local server; the session lives in the Keychain.

## Run (Simulator, against the local API)
```sh
cd apps/api && pnpm dev                 # in another terminal
./run.sh                                # build, install, launch
EMAIL=you@example.com APP=my-slug ADD="hello" HOME_AFTER=1 ./run.sh   # autopilot: sign in, open, add an item, go home
API=http://localhost:9999 APP=my-slug ./run.sh                        # try offline (nothing listens there)
```
`run.sh` prints the hub's `EUCLID:` log lines and saves a screenshot. `FRESH=1` reinstalls from scratch.

## Run on your own iPhone (free Apple ID, same Wi-Fi)
```sh
cd apps/api && npx wrangler dev --ip 0.0.0.0   # reachable from the phone (dev sign-in: home Wi-Fi only)
cd apps/ios && ./device.sh                      # build, sign with your personal team, install, launch
```
First time: enable Developer Mode on the phone (Settings → Privacy & Security), then after installing trust the
developer (Settings → General → VPN & Device Management) and allow local network access when asked. Free provisioning
expires after 7 days; run `./device.sh` again.
