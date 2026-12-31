# iOS hub

The iPhone app is the main way people use Lineform. This doc covers what Apple allows and how the hub works
within it.

## App Store constraints
| Rule | Implication |
|---|---|
| **2.5.2:** apps can't download code that changes their features | Normally fatal for this product. 4.7 is the exception |
| **4.7:** HTML5/JS mini apps and mini games are allowed if they run in WebKit, provide no native code, and the host app indexes them and takes responsibility for their content | Mini apps are web bundles in `WKWebView`. The hub lists every app with its metadata. Mini apps never get arbitrary native API access, only bridge capabilities we choose |
| **1.2:** user-generated content needs filtering, reporting, blocking and contact info | Required before sharing goes beyond invites between people who know each other (M4) |
| **3.1.1:** digital goods and subscriptions must use in-app purchase | Mini apps can't be monetized. Platform pricing is a later problem |
| **4.8:** offering third-party social login means also offering Sign in with Apple | Email magic link at first. Add Sign in with Apple alongside any social login |
| **5.1.1(v):** account creation means in-app account deletion | Built (ADR-039): Account → Delete account |
| **4.2:** minimum functionality | The hub has real native navigation and app management, so it isn't just a web wrapper |

Precedent to keep in mind: Expo Go on iOS was restricted to loading your own projects. Personal use is the
safest position. Sharing between users is where review will push back, so have moderation ready before
submitting.

## Developing without an Apple Developer account
- Build and run in the **iOS Simulator**. That's enough for the shell, bridge and caching work.
- A **free Apple ID** in Xcode can install on your own device. The provisioning expires after 7 days and
  allows 3 apps. Fine for spikes, not for other people.
- People who aren't on TestFlight use the **web shell** on their phones. It's an
  interim path, not the product.
- Putting it on other people's phones takes the paid account: see TestFlight below.

## Builds
| Configuration | For | Server | Live previews |
|---|---|---|---|
| Debug | Xcode, `run.sh`, `device.sh` | Local by default, or any other. Email sign-in and test arguments work | In the hub |
| Team | TestFlight, team only | The live site | In the hub |
| Release | The App Store, and outside testers | The live site | In Safari |

The code each one leaves out isn't compiled in (`DEBUG` and `LIVE_PREVIEWS` in `apps/ios/project.yml`). The live address is
`Server.live` in `Session.swift`.

## TestFlight
The app is `dev.lineform.hub` on a friend's individual Apple Developer account, where we're App Manager. Apple only lets the account
holder of an individual account make certificates and profiles, so they made ours from a certificate request, and we sign here.

- **Send a build:** `apps/ios/testflight.sh`, then drag the `.ipa` it prints into Transporter, signed in with your own Apple ID.
- **It needs** the Apple Distribution certificate and its private key in the Keychain, and the App Store profile. The files are kept
  outside the repo, in `~/Documents/lineform-signing`. Never commit them. They expire on 2027-12-31.
- **The team:** testers must be users on that account in App Store Connect. These builds are marked internal only, so they can't go
  to App Review or outside testers, and that can't be changed after uploading.
- **Outside testers and public links:** `apps/ios/testflight.sh external` makes a Release build, without live previews. Add it to an
  external group in App Store Connect; Apple reviews the first build of each version before anyone can install it.
- A build stops working after 90 days.
- **The account holder is needed** to renew the certificate and profile, accept Apple's agreements, and add a capability to the
  bundle ID (Sign in with Apple is already on).
- **Moving the app** to another account is only possible after its first App Store release.

## WebKit realities
- **Service workers** need App-Bound Domains (max 10). **We don't use them.** Offline launch comes from the hub
  caching bundles and serving them through `WKURLSchemeHandler`.
- **Storage can be evicted.** The server is the source of truth and local storage is a cache.
- **Each app gets its own origin** (`lineform://<appId>`). Spike S1 confirmed (simulator) that localStorage and
  IndexedDB are isolated per origin and persist, that `fetch` to an https API with a CORS preflight works with
  `Origin: lineform://<appId>`, that the page is a secure context, and that a CSP header from the scheme handler
  is enforced.
- **Safe areas:** the hub passes insets in `init`, and the template also uses `env(safe-area-inset-*)`.

## Hub structure (SwiftUI)
```
TabView
├── Library        grid of the user's apps (icon + name), recents first; long-press: info, preview builds
├── Shared         apps shared with the user, grouped by owner, with role badge
├── Develop        per-app: deployments (preview/live), promote, build + runtime errors, members (M3)
└── Account        profile, connect an agent (CLI token, MCP URL), sign out, delete account

AppRunnerView      full-screen WKWebView; hub chrome hidden
```

### Running an app
- Apps run full screen with no hub chrome.
- **The capsule (decided 2026-12-24):** a pill in the top-right of the row under the status bar, like WeChat Mini
  Programs. ◎ returns to the library; ••• opens a native menu: switch to another app (running ones first), About,
  Share link, Reload, App page. The earlier bottom handle was dropped: it looked like iOS's own home bar. Pages get
  `--lineform-capsule-width` (108px) and `--lineform-capsule-height` (44px) to keep the corner clear; the kit's Navigator
  bar lines up with it. Edge gestures stay free for in-app navigation.
- **App switching:** keep the last 3 `WKWebView`s alive for instant switching. Evict least-recently-used.
- **Keep one spare warmed `WKWebView`.** Create it at hub launch (load an empty document) and replace it each
  time an app takes it. Spike S1 measured 730–1360 ms to first JS with a fresh web view and 26–38 ms with a
  warmed one.
- **Recover from crashes:** on `webViewWebContentProcessDidTerminate`, reload the app from cache.
- **Launch:** show the cached deployment immediately and check for a new live deployment in the background. If
  one exists, download it and offer "Updated — reload" instead of swapping mid-session.

### Bundle cache
- `Application Support/bundles/blobs/<sha256>` (content-addressed, checked on download) plus
  `bundles/apps/<appId>.json` naming the app's current version and its files. Unchanged files are shared between
  versions and apps. The last library list is saved too (`bundles/library.json`), so apps open offline.
- The `WKURLSchemeHandler` maps `lineform://<appId>/<path>` to the active deployment for that app and env.
  Unknown paths fall back to `index.html` for client-side routing.

### Native bridge
- App → hub: `window.webkit.messageHandlers.lineform.postMessage(msg)`.
- Hub → app: `evaluateJavaScript("window.__lineformReceive(<json>)")`.
- Message types are defined in `docs/sdk.md`. Swift `Codable` types mirror `packages/bridge` by hand.
  Keep them in sync.

## Reminders (local notifications, M1; ADR-015) — built 2026-12-24
Implemented in `apps/ios/Sources/Reminders.swift` as described below, with: rules stored in Application Support
(`reminders.json`, up to 10 per app); "Open Lineform to keep reminders going" scheduled one minute after the last
kept reminder; a `BGAppRefreshTask` (`lineform.reminders.refresh`, about every 6 hours) plus a refresh whenever the
hub becomes active; lock-screen writes queued and retried if offline; reminders refused in live previews (their
action would write test data). Automated runs use provisional permission (`QUIET_NOTIFICATIONS=1` in run.sh).
Example: `examples/meds`.

Apps declare reminder **rules** through the bridge (see `sdk.md`). The hub schedules them natively with
`UNUserNotificationCenter`. No server or APNs is needed, so it works without a paid Apple account and with no
connection.

- **Rolling window.** For each rule, schedule one-off notifications for today plus the next 6 days
  (`firstAt + k × repeatEveryMinutes`, `k < maxPerDay`), skipping days already done. Cap the total across all
  apps at 60 (the iOS limit is 64). If over the cap, shorten the window for every app equally. Top it up every
  time the hub becomes active and from a `BGAppRefreshTask`.
- **Don't fail silently.** The last notification in the window says "Open Lineform to keep reminders going".
  That message only fires if the hub hasn't been opened or refreshed for a week.
- **Done.** `markDone` removes that date's pending notifications. When the window is topped up, the hub checks
  `doneWhen` against the API with an app token for that app, which also catches doses marked on desktop. Doses
  marked on another device stop the phone's nagging at the next refresh, not instantly. Silent push fixes that
  later.
- **Lock-screen action.** The notification category has the rule's action button. Tapping it runs the declared
  `set` through the API with an app token, without loading the app's web view. It then cancels the rest of that
  day. If it's offline, queue the write in the hub and retry. Mark the day done locally right away so the
  nagging stops.
- **Permission.** Ask on the first `reminders.set`, not at hub launch: first whether this app may (ADR-046), then iOS's own question for
  the hub. If denied, `reminders.list` reports it
  and the app can explain.
- Identifiers: `<appId>:<ruleId>:<date>:<k>`, so one app's rules can never cancel another's.

## Later (not before M4)
Push notifications through APNs as a bridge capability (silent push for cross-device "done"), Time Sensitive
notifications, haptics, camera and photo picker, Sign in with Apple,
home-screen widgets for individual apps, Android.
