# Architecture

Everything always-on runs on Cloudflare: Workers Paid, $5 a month (ADR-031), with D1 and KV within their free limits.
The server stores and serves files but never builds or runs app code.

## Overview
```
┌──────────── iOS hub (SwiftUI) ─────────────┐   ┌──── Web shell (React) ────┐   ┌──── CLI ────┐
│ Library · Shared · Dev · Account           │   │ same areas, desktop layout │   │ lineform ...  │
│  WKWebView per app, served from            │   │ sandboxed iframe per app   │   │ builds with │
│  lineform://<appId>/ (local cached bundle)   │   │ builds agent-deployed      │   │ native      │
│        ▲ bridge (init, token, nav, errors) │   │ source with esbuild-wasm   │   │ esbuild     │
└────────┼───────────────────────────────────┘   └────────┼───────────────────┘   └──────┬──────┘
         │ SDK fetch with app token                        │                              │
         ▼                                                 ▼                              ▼
┌──────────────────────── apps/api (Hono, Cloudflare Workers Paid) ─────────────────────────────┐
│ /v1/auth  /v1/apps  /v1/deployments  /v1/data  /v1/server  /v1/live  /b/* bundles  /mcp  + shell │
└───────┬──────────────────────┬────────────────────────┬──────────────────────┬────────────────┘
        │ SQL                   │ Worker Loader          │ Durable Objects      │
        ▼                       ▼                        ▼                      ▼
  D1 (SQLite): accounts,   each app's server/      LiveHub per app+env:    Workers KV: source
  apps, members,           in its own isolate      WebSockets, "this       snapshots, built
  deployments, documents   (ADR-031)               collection changed"     bundle files
                                                   (ADR-032)
```

## Components
| Component | Responsibility |
|---|---|
| **iOS hub** | Native navigation, login, downloading and caching bundles, one `WKWebView` per running app, the native side of the bridge |
| **Web shell** | The same functions in the browser, with apps in sandboxed iframes. Also builds source-only deployments (from MCP) in the browser and uploads the result. Served by the API Worker as static assets |
| **CLI** | Create, develop, build (native esbuild) and deploy from a terminal |
| **API** | Auth, app registry, deployments, data API, error ingest, bundle serving, MCP |
| **Builder** (`packages/builder`) | Source → static bundle. Platform-agnostic, the same code from spike S2. Runs in the CLI with native esbuild and in the web shell with esbuild-wasm. Never on the server in this phase |
| **D1** | Accounts, sessions, apps, memberships, deployments, documents (JSON text) |
| **Workers KV** | Immutable source snapshots and built bundle files |
| **SDK** | Everything a mini app touches: auth context, data (live, ADR-032), its own server, navigation, error reporting |
| **App backends** (ADR-031) | An app's optional `server/index.ts`, built on the device into `server/index.js` (never served to devices) and run by the API in its own isolate with the Worker Loader: no bindings but an app-scoped Lineform object, outbound fetch only to declared hosts. `docs/backends.md` |
| **Live hub** (ADR-032) | A Durable Object per app and env holding everyone's WebSocket; every write tells it which collection changed and it tells everyone, who refetch through the normal rules |

## Key flows

### Login (ADR-018)
1. The shell starts Google sign-in at `/v1/auth/google`. The API runs the OAuth flow, creates or finds the
   account, and creates a session (random token, stored hashed in D1).
   - **Web shell:** an HttpOnly, Secure, SameSite=Lax cookie. The shell is served from the API's origin.
   - **iOS hub:** `ASWebAuthenticationSession`, returning a bearer token through the `lineform-auth://` callback.
   - **CLI:** opens the browser, then exchanges a one-time code for a personal access token.
2. **Mini apps never see the session.** They get app tokens only (below).
3. Sign in with Apple comes with the Apple Developer account. It's required by App Store guideline 4.8 once
   Google sign-in ships in the App Store build.

### Opening an app
1. The shell calls `POST /v1/apps/:appId/launch` with its session, plus `{ deploymentId? }` for previews.
2. The API checks membership and returns `{ deployment, bundle, appToken }`:
   - `appToken`: a short-lived JWT (15 min) signed by the API. Claims: `sub`, `app`, `env`, `role`, `dep`.
   - `bundle`: the file list with content hashes, plus a signed base URL.
3. **iOS:** download any files whose hash isn't cached, store them under
   `Application Support/bundles/<deploymentId>/`, and load `lineform://<appId>/index.html` through a
   `WKURLSchemeHandler` that serves those files.
   **Web:** set the iframe `src` to the signed bundle URL `/b/<sig>/<deploymentId>/index.html`. The signature is a
   path segment, so relative asset URLs inherit it.
4. The shell sends the bridge `init` message with the token, user, app info, theme and safe-area insets.
5. The SDK calls the API directly with `Authorization: Bearer <appToken>` and asks the shell for a new token
   before expiry.

### Deploying (ADR-017)
1. A client calls `POST /v1/apps/:appId/deployments` with `{ baseDeploymentId?, files, message, bundle? }`.
   `files` maps a path to its content, or to `null` to delete. The result is merged over the base snapshot and
   stored in KV.
2. Every new deployment starts as `source_only`. Whoever builds it uploads the bundle one file per request
   (`PUT .../bundle/files/<path>`), then calls `.../bundle/complete` with files.json. The API checks every file's
   hash and size, plus paths, types and size caps, and marks it `ready`. Build errors go to `.../bundle/fail`.
3. **CLI:** builds and uploads right after creating the deployment. **MCP (Claude.ai):** nothing uploads at first.
   The next time an admin opens Develop in the web shell (or opens the preview), the shell builds in the browser
   and uploads. MCP's `deploy` returns
   `source_only`, plus validation errors the server can check without building (paths, manifest, allowed
   imports).
4. New deployments are previews. `POST /v1/apps/:appId/promote` moves `live_deployment_id` (it must be `ready`).
   Rollback is promoting an older deployment.

### Data
- The SDK calls `/v1/data/:collection...`. The API takes `app_id`, `env`, `sub` and `role` **only from the
  verified token**, checks the collection's access mode from the deployment's manifest, and runs a scoped
  query against `documents` (SQLite `json_extract` for filters and ordering).

### Error reporting
- The SDK installs `window.onerror` and `unhandledrejection` handlers and sends errors to `/v1/errors`. The MCP
  `get_runtime_errors` tool reads them, so agents can fix their own bugs.

## Isolation by surface
| Surface | Origin per app | Local storage | Notes |
|---|---|---|---|
| iOS | `lineform://<appId>` (custom scheme host) | IndexedDB/localStorage per origin (confirmed by spike S1) | Keep one pre-warmed `WKWebView` |
| Web, now | Opaque (`<iframe sandbox="allow-scripts allow-forms">` with no `allow-same-origin`) | **None.** Storage access throws, so the SDK keeps an in-memory cache | Works without our own domain. API sees `Origin: null` and allows it because data endpoints are bearer-only |
| Web, later | `<appId>.<usercontent-domain>` | Per origin | Needs a purchased domain with a wildcard DNS entry (ADR-008) |

## Build pipeline constraints
- One template. Entry point `src/main.tsx` and `index.html`.
- **What comes with Lineform** (`packages/builder/src/config.ts`): `react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`,
  `@lineform/sdk`, `@lineform/sdk/react`, `lucide-react`, `date-fns`, `clsx`, `recharts`, `zod`, `zod/mini`. Weight matters: zod's `z`
  namespace adds 444 KB and recharts 243 KB, so the template should use `zod/mini` and treat recharts as opt-in. Call
  `z.config({ jitless: true })`, otherwise zod's eval probe logs CSP violations.
- **Any other npm package** (ADR-042, `packages/builder/src/npm.ts`). A quick pass finds which packages the app's code really uses. If they
  match `lineform.lock.json`, it's used as it is. If not, versions are worked out from npm, keeping the ones already locked. Packages are
  downloaded, checked against their checksums, unpacked in memory and resolved the way browser bundlers do it (`exports`, `browser`,
  `module`). Every build returns `lock` for its caller to save. Downloads are kept in `~/.lineform/cache/npm` (the helper),
  `~/.config/lineform/npm` (CLI and desktop app) or the browser's Cache storage. Cards and servers can't use them.
- **Workers and library files** (ADR-051, `packages/builder/src/files.ts`): `new URL("./x", import.meta.url)` and `import x from "lib/file?url"` save
  the file in `assets/` and give its address. Workers are bundled as plain scripts. Only what the finished code still mentions is kept.
- Types for editors and the code check come from the packages or `@types` (`npm-types.ts`). Builds don't depend on them.
- Output: hashed assets, `index.html`, `files.json` (`[{ path, sha256, size, contentType }]`).
- **CLI:** native esbuild with the pinned dependencies from `@lineform/template-deps` (about 0.2 s).
- **Web shell:** esbuild-wasm (about 1.7 s) with the dependency snapshot from spike S2 (every file, resolution and
  `sideEffects` flag, about 10 MB), served as a cached static asset. Zero-delay timers must run as microtasks, or
  builds take 8 s or more. S2 showed both paths produce byte-identical output.
- No type checking happens at build time.
- Later: a build server (Workers Paid, or a home machine pulling jobs) can run the same builder package, so
  Claude.ai deploys get built without opening the web shell.

## Hosting (ADR-016, Workers Paid since 2026-12-25 for ADR-031/032)
| Service | Use | Limits that matter |
|---|---|---|
| Workers (Paid, $5/month) | API, MCP, bundle serving, web shell assets | 10M requests and 30M CPU-ms a month included; we cap each request at 100 ms CPU |
| Worker Loader (Dynamic Workers) | Apps' server code, one isolate per version and env | 1,000 loaded a month included; 50 ms CPU and 20 subrequests per call (our limits) |
| Durable Objects | Live hubs (ADR-032) | Hibernating WebSockets: idle connections cost nothing; billed per write notified |
| D1 | All relational data and documents | 5 GB, 5M rows read and 100k rows written per day |
| Workers KV | Source snapshots, bundle files | 1 GB, 100k reads and 1k writes per day (a deploy is about 5 writes) |
| `*.workers.dev` | URLs | No custom domain yet. Every base URL comes from config (`LINEFORM_API_URL`, etc.) |

Not used yet: R2 (now possible on the paid plan; planned for file uploads), Supabase (free projects pause when idle),
Queues and Hyperdrive. D1 and KV limits above are the free plan's; the paid plan raises them (D1: 25B reads and 50M
writes a month, 10 GB per database). Re-check Cloudflare's published numbers before relying on them.
