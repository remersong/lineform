# Architecture

## Overview
```
┌──────────── iOS hub (SwiftUI) ─────────────┐   ┌──── Web shell (React) ────┐
│ Library · Shared · Dev · Account           │   │ same areas, desktop layout │
│  WKWebView per app, served from            │   │ sandboxed iframe per app   │
│  euclid://<appId>/ (local cached bundle)   │   │ (opaque origin, see below) │
│        ▲ bridge (init, token, nav, errors) │   │        ▲ postMessage       │
└────────┼───────────────────────────────────┘   └────────┼───────────────────┘
         │ SDK fetch with app token                        │
         ▼                                                 ▼
┌──────────────────────── apps/api (Hono, Cloudflare Workers) ──────────────────┐
│ /v1/auth  /v1/apps  /v1/deployments  /v1/data  /v1/errors  /b/* bundles  /mcp │
└───────┬──────────────────────────┬───────────────────────────┬───────────────┘
        │ SQL (Hyperdrive)          │ enqueue build             │ R2
        ▼                           ▼                           ▼
  Supabase Postgres + Auth     apps/builder (esbuild)     sources/ + bundles/
```

## Components
| Component | Responsibility |
|---|---|
| **iOS hub** | Native navigation, login, downloading and caching bundles, one `WKWebView` per running app, the native side of the bridge |
| **Web shell** | The same functions in the browser, with apps in sandboxed iframes |
| **API** | Auth exchange, app registry, deployments, data API, error ingest, bundle serving, MCP |
| **Builder** | Source snapshot → static bundle. Deterministic, with the dependency allowlist enforced |
| **Postgres** | Accounts, apps, memberships, deployments, documents (JSONB) |
| **R2** | Immutable source snapshots and built bundles |
| **SDK** | Everything a mini app touches: auth context, data, navigation, error reporting |

## Key flows

### Login
1. A shell signs in with Supabase Auth (email magic link; Sign in with Apple on iOS when we ship to the App
   Store).
2. The shell holds the Supabase session. **Mini apps never see it.**

### Opening an app
1. The shell calls `POST /v1/apps/:appId/launch` with its session, plus `{ deploymentId? }` for previews.
2. The API checks membership and returns `{ deployment, bundle, appToken }`:
   - `appToken`: a short-lived JWT (15 min) signed by the API. Claims: `sub`, `app`, `env`, `role`, `dep`.
   - `bundle`: the file list with content hashes, plus a signed base URL.
3. **iOS:** download any files whose hash isn't cached, store them under
   `Application Support/bundles/<deploymentId>/`, and load `euclid://<appId>/index.html` through a
   `WKURLSchemeHandler` that serves those files.
   **Web:** set the iframe `src` to the signed bundle URL `/b/<sig>/<deploymentId>/index.html`. The signature is a
   path segment, so relative asset URLs inherit it.
4. The shell sends the bridge `init` message with the token, user, app info, theme and safe-area insets.
5. The SDK calls the API directly with `Authorization: Bearer <appToken>` and asks the shell for a new token
   before expiry.

### Deploying
1. A client (CLI or MCP) calls `POST /v1/apps/:appId/deployments` with `{ baseDeploymentId?, files, message }`.
   `files` maps a path to its content, or to `null` to delete. The result is merged over the base snapshot.
2. The API writes the merged snapshot to `R2 sources/<deploymentId>/`, inserts a `building` row and enqueues the
   build.
3. The builder validates `euclid.json`, checks imports against the allowlist, runs esbuild and the Tailwind
   compiler, writes `R2 bundles/<deploymentId>/` plus `files.json`, and marks the row `ready` or `failed`
   with the build log.
4. New deployments are previews. `POST /v1/apps/:appId/promote` moves `live_deployment_id`. Rollback is
   promoting an older deployment.

### Data
- The SDK calls `/v1/data/:collection...`. The API takes `app_id`, `env`, `sub` and `role` **only from the
  verified token**, checks the collection's access mode from the deployment's manifest, and runs a scoped
  query against `documents`.

### Error reporting
- The SDK installs `window.onerror` and `unhandledrejection` handlers and sends errors to `/v1/errors`. The MCP
  `get_runtime_errors` tool reads them, so agents can fix their own bugs.

## Isolation by surface
| Surface | Origin per app | Local storage | Notes |
|---|---|---|---|
| iOS | `euclid://<appId>` (custom scheme host) | IndexedDB/localStorage per origin (to be confirmed by spike S1) | Fallback if direct `fetch` to https is blocked: proxy API calls through the scheme handler |
| Web, now | Opaque (`<iframe sandbox="allow-scripts allow-forms">` with no `allow-same-origin`) | **None.** Storage access throws, so the SDK keeps an in-memory cache | Works without our own domain. API sees `Origin: null` and allows it because auth is bearer-only (no cookies) |
| Web, later | `<appId>.<usercontent-domain>` | Per origin | Needs a purchased domain with a wildcard DNS entry (ADR-008) |

## Build pipeline constraints
- One template. Entry point `src/main.tsx` and `index.html`.
- Dependency allowlist, initially: `react`, `react-dom`, `@euclid/sdk`, `lucide-react`, `date-fns`,
  `recharts`, `zod`, `clsx`. Weight matters: zod's `z` namespace adds 444 KB and recharts 243 KB, so the template
  should use `zod/mini` and treat recharts as opt-in. Call `z.config({ jitless: true })`, otherwise zod's eval
  probe logs CSP violations. Pinned versions, pre-installed in the builder. Any other import fails the build
  with a clear message.
- Output: hashed assets, `index.html`, `files.json` (`[{ path, sha256, size, contentType }]`).
- Target: under 5 s per build at p50. Spike S2 measured about 1.8 s in a Worker.
- **Implementation (from S2):** esbuild-wasm in-thread inside a Worker on Workers Paid (about 1.5–2 s of CPU per
  build). The dependency snapshot (every file, resolution and `sideEffects` flag, about 10 MB) is generated when
  the allowlist changes and is loaded from R2. Zero-delay timers must run as microtasks, or builds take about
  13 s. No type checking happens at build time.

## Hosting (current default, see ADR-004)
- Cloudflare Workers (API, bundle serving), R2 (objects), Queues (build jobs), Hyperdrive (Postgres pooling).
- Supabase: Postgres and Auth.
- No custom domain yet. Use `*.workers.dev` URLs and keep every base URL in config (`EUCLID_API_URL`, etc.).
