# Decisions

## Register
| # | Decision | Status |
|---|---|---|
| 001 | Web runtime: mini apps are React + TS + Tailwind web bundles | Accepted |
| 002 | iOS hub is native SwiftUI; apps run in `WKWebView` under Guideline 4.7 | Accepted |
| 003 | External agents (Claude Code, Claude.ai via MCP) are the IDE; no browser IDE | Accepted |
| 004 | Hosting: Cloudflare Workers + R2 + Queues; Supabase Postgres + Auth | Accepted (revisit if a spike fails) |
| 005 | App data: document API over one shared Postgres JSONB table, isolated by `app_id` + `env` | Accepted |
| 006 | Builds happen on the server from source; one template, dependency allowlist | Accepted. S2: a Worker (Workers Paid) running esbuild-wasm in-thread, no container |
| 007 | No service workers; the iOS hub caches bundles and serves them through `WKURLSchemeHandler` | Accepted (S1 passed on simulator; device check pending) |
| 008 | Web app isolation: opaque-origin sandboxed iframes now, per-app subdomains on our own domain later | Accepted |
| 009 | Apps can't call external APIs (CSP `connect-src` = API only) | Accepted (revisit after M3) |
| 010 | No offline writes; apps launch offline, writes need a connection | Accepted (revisit after M3) |
| 011 | Mini apps can't be monetized | Accepted |
| 012 | Organizations in the schema now, UI in M3 | Accepted |
| 013 | Immutable deployments; separate prod and preview data | Accepted |
| 014 | Foundation apps are Feedback (`collect`) + one personal daily app (Meds); `collect` mode and CLI member management move into M1 | Accepted |
| 015 | Reminders are declarative rules scheduled as iOS local notifications by the hub, with lock-screen actions; in M1 | Accepted |
| — | Product name and domain | Deferred ("Euclid" is the working name; no domain bought yet) |
| — | Apple Developer account | Deferred (blocks TestFlight; see roadmap) |
| — | Pricing and free-tier limits | Later (after S4) |
| — | Return-to-hub gesture | Open (prototype in M1) |

## ADRs
Short form: context → decision → consequences.

### ADR-002: Native SwiftUI hub
**Context.** Mobile websites are the experience we're replacing. App Store Guideline 4.7 allows HTML5 mini apps
inside a native host. React Native/Expo would add a layer between us and the WebKit APIs we depend on most
(`WKURLSchemeHandler`, `WKContentRuleList`, script message handlers).
**Decision.** A thin SwiftUI app owns navigation, auth and bundle caching. Everything an app does is web.
**Consequences.** iOS only for native. Android later means a second thin shell. Bridge types are mirrored by
hand in Swift.

### ADR-005: Documents over Postgres
**Context.** App developers (and agents) want schemaless collections. We want reliability and no new
infrastructure.
**Decision.** One `documents` table with JSONB `data`, keyed by `(app_id, env, collection, id)`. Access modes per
collection are declared in the manifest.
**Consequences.** Simple provisioning (nothing to provision). No joins or aggregates in the SDK at first. A
heavy app can later move to a dedicated schema.

### ADR-006: Server-side builds
**Context.** Claude.ai can't run a local build. We want deploys from a phone chat.
**Decision.** Every deploy uploads source, and the platform builds it. One template with pinned dependencies.
**Consequences.** Builds are deterministic and auditable, and the source of every deployment is stored. Users
can't add arbitrary npm packages. The allowlist grows on request.

### ADR-007: No service workers
**Context.** Service workers in `WKWebView` need App-Bound Domains (max 10), which doesn't scale to per-app
origins.
**Decision.** The hub downloads bundle files (content-addressed) and serves them through a custom scheme.
**Consequences.** Offline launch, instant start and exact version control on iOS. Spike S1 has to confirm
storage, fetch and CSP behaviour on custom-scheme origins.

### ADR-008: Web isolation without a domain
**Context.** Per-app subdomains need a domain we control with wildcard DNS. No domain will be bought for now.
**Decision.** On web, apps run in `<iframe sandbox="allow-scripts allow-forms">` (opaque origin). The SDK uses
memory-only caching there. Auth is bearer-only, so `Origin: null` is accepted on data endpoints.
**Consequences (ADR-008).** Strong isolation with no domain. Apps get no persistent storage on web, which is acceptable
because the server is the source of truth. When a domain is bought, switch to `<appId>.<usercontent-domain>`
and drop the opaque-origin special cases.

### ADR-014: Foundation apps
**Context.** The gym tracker was going to be the first app, but its real user can't install the hub until the
Apple account exists. It also only exercises private data. A single app doesn't test the hub's library,
switching or cross-app isolation.
**Decision.** M1 ships two apps. **Feedback** (`collect` mode: members submit and see their own reports, the
owner sees and triages all of them) and **one personal app** the builder uses daily (private mode, gym tracker
by default). `collect` mode and member management by CLI/API move from M3 to M1. Invite links, members UI and
orgs stay in M3.
**Consequences.** The multi-user permission path gets real use before the quote tool depends on it. The
builder is the daily user, so there's no wait on the Apple account. Feedback gives M2 a natural agent demo
(read report → fix → deploy) and becomes the default bug-reporting channel for testers.

### ADR-015: Reminders as declarative local notifications
**Context.** The personal foundation app (Meds) has to nag until the dose is marked taken. Mini apps don't run
in the background, push needs APNs (a paid Apple account) plus a server scheduler, and a reminder that silently
stops is the worst possible failure for a medication app.
**Decision.** Apps hand the hub a **rule** (time, repeat interval, per-day cap, a `doneWhen` doc, an optional
action that writes a doc). The hub schedules a rolling window of local notifications, cancels a day when it's
done, and runs the action straight from the lock screen without loading the app.
**Consequences.** Works offline and without a paid account. The "nag until done" pattern can be reused by
chores, plants, bills and so on. iOS only; web reports `supported: false`. Marking done on another device only
stops the phone's reminders at the next hub refresh, until silent push exists. This is the first native bridge
capability, so it sets the pattern for later ones.
