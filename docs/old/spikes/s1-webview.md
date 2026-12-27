# Spike S1: WKWebView custom scheme

Throwaway code. Question: can a SwiftUI app serve a cached React bundle through `lineform://<appId>/` with
per-app isolation? See `docs/roadmap.md` (M0) and ADR-007.

## How it works
- `web/` is a React app that runs probes and posts results through `window.webkit.messageHandlers.lineform`.
  `vite build` writes it to `ios/Bundles/test-app/`.
- `ios/` is a SwiftUI harness. At launch it copies the bundle into `Application Support/bundles/{app-a,app-b}`
  (standing in for the download cache), then loads, each in a fresh `WKWebView`:
  1. `lineform://app-a/`
  2. `lineform://app-b/deep/link` (also tests the index.html fallback for client-side routes)
  3. `lineform://app-a/` again
- `BundleSchemeHandler` serves files with the CSP header from `docs/security.md` (connect-src = httpbin, the
  stand-in API).

## Run
```sh
pnpm spike:s1          # from repo root; needs an iOS Simulator runtime (xcodebuild -downloadPlatform iOS)
```
`run.sh` does a fresh install and launches twice. Output: `results/run-1.log`, `results/run-2.log`.

## Pass criteria and how to read the output
| Criterion | Pass looks like |
|---|---|
| Bundle loads, including deep links | All 3 steps produce `S1RESULT` (no `timeout`) |
| Storage isolated per app | Run 1: step 0 and step 1 both have `before: null` for localStorage and IndexedDB. If step 1 shows `"app-a"`, storage is shared |
| Storage persists | Run 1 step 2 and every run 2 step: `before` is that step's own app id |
| fetch to https API with CORS | `fetchAllowed.ok` with status 200; note `originSentToServer` (the API's CORS rules depend on it) |
| CSP enforced | `fetchBlocked.ok: false`, `eval.ok: false`, and `cspViolations` lists both |
| Cold start | `nativeLoadToHelloMs` < 300 on step 0 of run 2 |

## Results (2026-12-23, iPhone 17 Pro simulator, iOS 26.3.1, Debug build)
**Pass, with one design change: the hub must keep a pre-warmed web view.**

| Criterion | Result |
|---|---|
| Bundle loads, including deep links | ✅ All steps loaded. `lineform://app-b/deep/link` fell back to index.html and absolute `/assets/...` paths resolved |
| Storage isolated per app | ✅ localStorage and IndexedDB both separate: app-b saw `null` after app-a had written |
| Storage persists | ✅ Within a launch and across app relaunches |
| fetch to https API with CORS | ✅ Preflighted POST with `Authorization` returned 200. **Origin sent is `lineform://<appId>`** (not `null`) |
| CSP enforced | ✅ Header from the scheme handler is honoured: `connect-src` blocked example.com, `eval` blocked, both reported as violations. No `<meta>` CSP or `WKContentRuleList` needed for this |
| Secure context | ✅ `isSecureContext: true`, `crypto.subtle` available |
| Service workers | Not available (`'serviceWorker' in navigator` is false), which confirms ADR-007 |
| Cold start < 300 ms | ❌ **730–1360 ms with a fresh `WKWebView`**. ✅ **26–38 ms with a pre-warmed one.** The page itself takes about 9 ms from navigation start to first JS, so nearly all the cost is creating the web view and its process |

Flake: in one of three runs, 3 fetches to httpbin failed with `Load failed`. A curl loop and a full re-run (10/10)
were clean, so this looks like httpbin. The SDK should retry idempotent requests anyway.

### Consequences
- **Hub keeps one spare warmed `WKWebView`** (created at launch, replaced each time it's used). Opening any app
  takes it. Recorded in `docs/ios.md`.
- **API CORS** must accept `lineform://*` origins on the data endpoints (already allowed by "any origin", now
  documented).

### Not covered yet
- **A real device.** Run on your own iPhone with a free Apple ID: open the generated project in Xcode, set the
  team under Signing, then run. Timings will differ from the simulator.
- Release build timings, behaviour under memory pressure (`webViewWebContentProcessDidTerminate` → reload),
  storage eviction.
