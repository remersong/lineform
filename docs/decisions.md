# Decisions

## Register
| # | Decision | Status |
|---|---|---|
| 001 | Web runtime: mini apps are React + TS + Tailwind web bundles | Accepted |
| 002 | iOS hub is native SwiftUI; apps run in `WKWebView` under Guideline 4.7 | Accepted |
| 003 | External agents (Claude Code, Claude.ai via MCP) are the IDE; no browser IDE | Accepted |
| 004 | Hosting: Cloudflare Workers + R2 + Queues; Supabase Postgres + Auth | Superseded by 016 for the $0 phase |
| 005 | App data: document API over one shared table of JSON documents, isolated by `app_id` + `env` | Accepted (D1/SQLite JSON in the $0 phase, per 016; Postgres JSONB later) |
| 006 | Builds happen on the server from source; one template, dependency allowlist | One template still applies. The allowlist is superseded by 042, and where builds run by 017 for the $0 phase |
| 007 | No service workers; the iOS hub caches bundles and serves them through `WKURLSchemeHandler` | Accepted (S1 passed on simulator; device check pending) |
| 008 | Web app isolation: opaque-origin sandboxed iframes now, per-app subdomains on our own domain later | Accepted |
| 009 | Apps can't call external APIs (CSP `connect-src` = API only) | Superseded by 025 |
| 010 | No offline writes; apps launch offline, writes need a connection | Accepted (revisit after M3) |
| 011 | Mini apps can't be monetized | Accepted |
| 012 | Organizations in the schema now, UI in M3 | Accepted |
| 013 | Immutable deployments; separate prod and preview data | Accepted |
| 014 | Foundation apps are Feedback (`collect`) + one personal daily app (Meds); `collect` mode and CLI member management move into M1 | Accepted |
| 015 | Reminders are declarative rules scheduled as iOS local notifications by the hub, with lock-screen actions; in M1 | Accepted |
| 016 | $0 phase: Cloudflare free plan only (Workers, D1, KV, workers.dev). No R2, Supabase, Queues or Hyperdrive | Accepted; Workers is on the $5 plan since 031 |
| 017 | $0 phase: builds run on the developer's device (CLI native esbuild, web shell esbuild-wasm). The server stores files and never builds | Accepted |
| 018 | Auth: our own sessions in the API Worker; Google sign-in for now, Sign in with Apple when the Apple account exists | Accepted |
| 019 | Versions are a straight line; every editing surface records the version it started from, and saving onto a newer version is a conflict the person resolves (merge / replace) | Amended by 022: no merging |
| 020 | Desktop app (Electron) for coders: link folders, see changes, push/pull with merge, history, local live preview | Accepted |
| 022 | Syncing is overwrite-only: on a conflict, the person picks which snapshot wins (upload mine, or discard mine and get theirs). Merging belongs to Git (GitHub integration) | Accepted |
| 023 | The desktop app is account-centric: it lists every app on the account; each is on this Mac (a tracked folder) or not (download, or locate an existing folder) | Accepted |
| 021 | Don't publish packages to npm yet (a published name is hard to take back); linked folders get the SDK's type definitions copied in for editor support | Accepted |
| 025 | Integrations without permission prompts: apps declare what they connect to in lineform.json, and everyone who uses an app can see it. Direct hosts (`connects`), keyed APIs through a server proxy that adds the owner's key (`services`), app-to-app reads of shared/readonly collections (`exports`/`reads`, granted by the provider's owner, automatic between one owner's apps), and device location (`device`) | Accepted |
| 026 | Native feel comes from the platform, not from each app: plain React plus a hub-tuned UI kit, native UI through the bridge (dialogs, share sheet, haptics), hub fixes (keyboard), and a builder that injects a base stylesheet, flags webby patterns and turns a screens folder into a native-feeling navigation stack. No custom framework | Accepted |
| 027 | Third-party code: own the contracts (bridge, SDK, `@lineform/ui` API, design), borrow commodity implementations. Only permissive licenses (MIT, ISC, BSD, Apache, …), checked in CI with justified exceptions; generated notices shipped with the web shell and linked from the hub; exact versions for libraries bundled into apps | Accepted |
| 028 | Shared runtime: the hub and web shell provide React, the SDK and the kit as versioned runtime packages that apps load instead of bundling | Accepted, built 2026-12-24 |
| 029 | The library is a gallery of the apps themselves: each app shows its own card (a small, non-interactive picture its creator draws in `src/card.tsx` with React and Tailwind, packed into `card.html`, with its data declared in lineform.json; the hub renders and snapshots it), else a snapshot of its last screen, else a poster made from its icon | Accepted, building 2026-12-24 |
| 030 | Designed icons: a stored spec on the app, drawn by each shell on the fixed Lineform tile (rounded, bottom-right corner cut): a mark (Lucide glyph, letters in one of 8 bundled typefaces, smoothed drawing or photo), a layout (centered or bleed), a background fill (solid, gradient, dark, light), a mark color and a pattern (grid, circle, compass, vesica, none). Default: the app's first letter on a color seeded by its id, with the grid | Accepted (v3, 2026-12-24) |
| 024 | Live preview uses dev sessions: preview-env tokens whose access rules come from the person's local lineform.json (admins only); desktop serves builds from a private lineform-preview:// origin, the web editor from a self-contained srcdoc page | Accepted |
| 031 | App backends: an optional `server/` in each app runs in its own Dynamic Worker (Workers Paid, $5/month; supersedes ADR-016's free-only rule and ADR-017's "never executes app code" for this). Documents stay the one data model. People own their data, but only their own | Accepted (2026-12-25) |
| 032 | Live data: each app and env has a hub (a Durable Object) that apps connect to over a WebSocket; every write tells it which collection changed and it tells everyone connected, who refetch through the normal access rules. `useQuery` updates live by itself | Accepted (2026-12-25) |
| 033 | People: Lineform accounts are every app's sign-in; connections are remembered across apps and formed by sharing; developers pick a sharing mode (`together`, `pairs`, `spaces`, `solo`, or fine-tuned), optionally letting the sharer or joiner choose; apps see only the people someone picks; servers get the same toolkit | Superseded by 034 (accounts, shell-owned screens and the server toolkit still apply) |
| 034 | People, simpler: `sharing` is `everyone`, `groups` or `friends`; collections add `sent`, `on` another collection, and `"edit": "anyone"`; connections count in one app, and sharing connects two people only if both leave *Connect us* on. The system provides and never takes away: apps can use just the connections, or just the accounts | Accepted (2026-12-26) |
| 038 | "Friends" are only Lineform friends. The setting is `"sharing": "connections"`, and people using an app see it as sharing: Share, Sharing with, Stop sharing | Accepted (2026-12-26) |
| 039 | Deleting your account deletes your apps for everyone in them, after offering a copy. Nothing is kept | Accepted (2026-12-26) |
| 040 | Making apps with AI: our walkthrough teaches the person; the AI gets facts, tools that show it its own errors, and four rules | Accepted (2026-12-26) |
| 041 | One name everywhere: Lineform replaces the working name in code, files and packages, with nothing kept for the old one | Accepted (2026-12-26) |
| 042 | npm packages in apps: any package works, fetched and bundled on the developer's device, with exact versions locked in `lineform.lock.json`. What comes with Lineform is a default, not a limit. Cards and servers keep their short lists (supersedes ADR-006's allowlist; changes ADR-027's rule for apps) | Accepted (2026-12-26) |
| 043 | The Mac app installs from a line in Terminal and updates itself from the site | Accepted (2026-12-26) |
| 044 | Webhooks, scheduled jobs, secrets and logs for app servers, and servers in live previews | Accepted (2026-12-26) |
| 045 | Writing when people act at once: conditions, increments and all-or-nothing batches; `"write": "server"`; totals in the server | Accepted (2026-12-26) |
| 046 | Apps get your name and picture only if you say so, and ask for location and reminders themselves; nobody's email. Moderators can take down apps and close accounts. Replaces the "no prompts" half of ADR-025 for what apps get about people; what they connect to is still shown, not asked | Accepted |
| 047 | Guests: people who use an app from a link, without an account. The app says what they can see and change; the owner makes the links; getting in can be open, a code, or whatever the app's server decides. Changes "every app needs an account" (ADR-033) | Accepted (2026-12-30) |
| 049 | Signing in an AI that works on another computer, from a link the person opens in their own browser. Grok in the walkthrough | Accepted (2026-12-30) |
| 051 | Apps can use WebAssembly, background workers, audio and video, and carry the files libraries need. `eval` stays blocked. Changes "the security rules don't change" in ADR-042 | Accepted (2026-12-30) |
| 056 | Codex uses the connector, not the terminal. The helper stays for Claude Code, and in Codex for people who want it. An AI that can't run commands sends the person somewhere that works. Changes how ADR-040 sets up Codex | Accepted (2026-12-31) |
| 057 | A plugin in OpenAI's directory, so Codex and ChatGPT connect with one button. Its reviewers use App Review's account, on the web too | Accepted (2026-12-31) |
| 058 | Claude Code asks less: an app's folder allows the helper's everyday commands, a plugin brings the helper with it, and links open Claude with things filled in. Making an app live still asks | Accepted (2026-12-31) |
| — | AI integrations beyond the MCP connector | Superseded by ADR-040 (no built-in chat) |
| — | Budget | $5 a month of infrastructure (031); a few dollars is OK for testing with a handful of users |
| — | Product name and domain | **Lineform**, for now, in the code too (ADR-041). No domain bought yet |
| — | Apple Developer account | A friend's individual account (`ios.md`, TestFlight) |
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
can't add arbitrary npm packages. The allowlist grows on request. (Superseded by ADR-042: they can.)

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

### ADR-016: $0 infrastructure phase
**Context.** Hosting other people's apps for free means fronting costs. We want to defer pricing and build as much
as possible without paying, then get a few test users for at most a few dollars.
**Decision.** Use only Cloudflare's free plan: Workers (API, MCP, bundle serving, web shell), D1 for all
relational data and documents, Workers KV for source and bundle files, and `workers.dev` URLs. Supabase is out
because free projects pause when idle. R2 is out because it needs billing enabled.
**Consequences.** One vendor and nothing to keep running. Documents are JSON in SQLite (`json_extract`) rather than
Postgres JSONB. The SDK and HTTP API don't change, so moving to Postgres later is a data migration. Server
invariants (scoping every query by `app_id` + `env` from the token) never depended on Postgres. A home desktop
was considered for builds and set aside for now.

### ADR-017: Builds on the developer's device
**Context.** Server builds need about 2 s of CPU (S2), and the free Workers plan allows 10 ms per request.
**Decision.** The builder package (from S2) runs where the developer is: the CLI builds with native esbuild before
uploading, and the web shell builds source-only deployments (from MCP) in the browser with esbuild-wasm, then
uploads the result. The server validates bundles (size, paths, content types, `files.json` hashes) and serves
them, but never builds or executes app code.
**Consequences.** $0 builds and a smaller server attack surface. A Claude.ai deploy is `source_only` until an
admin opens it in the web shell, which is one extra step for the agent workflow (M2). Build errors from that path
reach the agent through `list_deployments` / `get_runtime_errors`. An uploaded bundle is only as trusted as its
uploader, an admin of that app, so it's no worse than that admin writing any code. CSP and origin isolation
still contain it. A build server can be added later without changing clients.

### ADR-018: Auth in our own Worker, Google sign-in first
**Context.** Supabase Auth is out (ADR-016). Magic-link email needs an email provider. Sign in with Apple needs the
Apple Developer account.
**Decision.** The API Worker owns accounts and sessions (random tokens stored hashed in D1). Google sign-in, via a
free Google Cloud OAuth client, is the first method. Web shell sessions are HttpOnly cookies (the shell is served
from the API origin). iOS and the CLI use bearer tokens. Apps only ever get app tokens.
**Consequences.** No email provider needed yet. Test users need a Google account. Before an App Store build ships
with Google sign-in, Sign in with Apple must be added (guideline 4.8).

### ADR-019: A straight line of versions, with conflict detection
**Context.** Several surfaces will edit the same app: the web editor, the CLI, the desktop app and Claude via MCP.
The API applies a deploy's changes on top of its base version, so pushing from a stale base would silently drop
newer versions' changes.
**Decision.** Versions stay linear: no branches. Every surface records the version it started from and sends it as
`baseDeploymentId`. If that isn't the newest version, the API refuses with `409` and describes the newer version.
The client then offers **pull and merge** (a three-way merge: files changed on only one side merge cleanly, and
files changed on both sides get conflict markers) or **replace anyway** (`force`). Omitting the base means "on top of
the newest", which suits one-shot tools.
**Consequences.** No lost work, and no git concepts to learn. People who want git can put the folder in a repo
themselves.

### ADR-020: An Electron desktop app for coders
**Context.** A GitHub-Desktop-like way to manage apps from disk was requested, as a real app rather than a local web
page.
**Decision.** Electron, because it reuses all existing TypeScript: the builder (native esbuild), CLI logic, file
watching and a local preview server. It links folders to apps and offers changes vs. the start version, push as a new
version, pull with merge, history, open in an editor, and a live preview with test data.
**Consequences.** About 100 MB to download. Distribution to others needs an Apple Developer ID to avoid Gatekeeper
warnings; personal use doesn't.

### ADR-021: No npm publishing yet
**Context.** Publishing `@lineform/*` would publish a name that may change.
**Decision.** Don't publish. Building never needs npm, because the builder's snapshot bundles the SDK. For editor
support outside this repo, linking a folder writes the SDK's type definitions into it (`.lineform/types`) with a
`tsconfig.json` that points at them.
**Consequences.** Local editing works from any folder once the CLI or desktop app is installed from this repo. Revisit
when the name is final.

### ADR-022: Overwrite-only syncing
**Context.** ADR-019 resolved conflicts with a three-way merge and conflict markers. For most people that's git's
hardest part, and people who want real version control will get it through a GitHub integration.
**Decision.** Versions are snapshots. Every surface still records the version it started from and still gets a clear
warning when the app has moved on (the API's 409 stays). Resolution is choosing which snapshot wins:
**upload mine** (your files become the new version; the newer version's changes are replaced but stay in the history)
or **discard mine and get version N** (your folder or editor is replaced). Getting a newer version with no local
changes is a plain replace. The three-way merge is removed from the CLI, web editor and desktop app.
**Consequences.** One simple model everywhere, and no lost work without an explicit choice. Teams editing the same
files at the same time should use the GitHub integration.

### ADR-023: An account-centric desktop app
**Context.** The first desktop app listed folders. People think in apps: "my account has these apps; some are on
this Mac."
**Decision.** The sidebar is the account's apps (ones you can change). An app is either on this Mac (one tracked
folder per app, remembered in `~/.config/lineform/desktop.json`) or not, in which case you can **download** it (choose
where; the folder is created and filled with the newest version) or **choose a folder** you already have (linked to the
newest version, so any differences show up as changes to upload or discard). Status refreshes on file changes, on
window focus and every 30 seconds.
**Consequences.** It works like GitHub Desktop's repository list and clone, without branches or merging.

### ADR-024: Live preview with dev sessions
**Context.** Previews should update as you edit, before anything is pushed. A normal preview token binds to a
deployment, whose manifest decides the access rules, so collections added locally wouldn't work until pushed.
**Decision.** `POST /v1/apps/:id/dev-token { manifest }` (admins only) stores the person's local lineform.json in
`dev_manifests` and issues a preview-env token with `dep: "dev"`. The data API reads access rules from that manifest
for such tokens. Errors from dev sessions aren't filed under a deployment.
- **Desktop:** the main process rebuilds on every save (native esbuild, roughly 60 ms) and serves the build from a
  privileged `lineform-preview://<appId>/` origin with the normal app CSP. Measured about 200 ms from save to updated
  preview.
- **Web editor:** rebuilds in the worker about 0.5 s after typing pauses and shows a self-contained page (CSS/JS
  inlined, CSP as a meta tag) in a sandboxed srcdoc iframe. Measured about 0.75 s from starting to type, typing
  included.
- The bridge host is shared (`@lineform/shell-kit`).
- **Phone (added 2026-12-24):** with "Show on iPhone" on, the desktop app and web editor upload each build to
  `dev_builds` (one per app per person, replaced each time). The hub lists recent ones under "Live preview", serves
  them from a separate origin (`lineform://dev-<appId>`), and polls `dev-build/status` every 1.5 s while one is on
  screen, reloading on a new build. Polling, not push, keeps it on the free plan; it only runs while a preview is
  open.
- **App Store build (added 2026-12-26):** it doesn't contain the code that runs previews. The same row in the library opens
  `/apps/:id/live` in Safari, which shows the same build and follows it the same way.

**Consequences.** No new power: an admin could deploy any manifest anyway, and dev sessions only reach preview
data. The web preview allows inline script, but only within its own self-contained page. A full reload on each change
loses in-app state (no hot module replacement).

### ADR-025: Integrations without permission prompts
**Context.** Useful apps talk to other things: maps, weather, a friend's app. ADR-009 blocked every outside call to
stop apps leaking data. But your own apps are written by you, and the owner of a shared app can already see what you
save in it, so prompts would add friction without protecting much. What's actually new is data reaching a third party
or tracking, and API keys being stolen from app code. Those call for transparency and keeping keys on the server.
**Decision.** Apps declare their connections in lineform.json. People aren't asked; they can see the list ("Connects
to", "Through Lineform", "Reads data from", "Uses your location") in the app's info on the web and iPhone.
- **`connects`**: public hostnames (no IPs, localhost, ports or paths; `*.` for subdomains) added to the app's CSP
  `connect-src` and `img-src`. Undeclared hosts stay blocked, so a stray dependency can't phone home.
- **`services`**: `{ name: { url, key? } }`. Apps call `/v1/services/<name>/<path>` with their app token. The server
  adds the owner's key as a header or query parameter and forwards only to the declared https URL, under its path,
  without following redirects, with a few safe headers each way and best-effort rate limits. Keys are stored
  AES-GCM-encrypted (`SECRETS_KEY`, bound to app and service) and can't be read back through the API.
- **`exports` / `reads`**: an app exports `shared` or `readonly` collections (whatever every member can already
  read; never `private` or `collect`). Another app lists it in `reads` and queries `/v1/exports/<appId>/<collection>`.
  It's allowed when both apps have the same owner, or the provider's owner granted that app. Results are read-only,
  from production, without who wrote each document.
- **`device: ["location"]`**: a bridge request answered by the shell (CoreLocation on iPhone, the browser's
  geolocation on web). The system asks once for the hub; undeclared apps are refused.
**Consequences.** The things to see live in one place (lineform.json → capabilities). Server code (webhooks, scheduled
jobs) and per-person account links (OAuth to someone's Google or Spotify) are later; the latter needs that service's
own consent screen. The proxy costs only waiting time on Workers, which the free plan allows.

### ADR-026: Native feel is the platform's job
**Context.** On a real iPhone, Lineform apps feel close to native, but the tells are clear (Feel Test): hand-built
gestures, no edge-swipe back, no haptics, the form bar above the keyboard. Asking every app (mostly written by Claude)
to rebuild what UIKit gives native apps would be a grind, and a custom framework compiled to React wouldn't help: feel
comes from runtime behavior, and a new language would cost AI fluency, tooling and upkeep. React Native is ruled out
by Guideline 4.7 (mini apps must be web content in WebKit; see Expo Go).
**Decision.** Apps stay plain React. The platform provides the feel, in layers:
- **Hub fixes** that apply to every app: no form accessory bar, apps resize above the keyboard, handle hidden while typing (done).
- **Done (2026-12-24):** builder base stylesheet, viewport and warnings; bridge haptics, dialogs and share sheet;
  `@lineform/ui` with Navigator (edge-swipe back), Sheet, SwipeRow, Segmented, Toggle, Stepper, TabBar, PullToRefresh and
  Toast. Dropped: the `src/screens/` file convention (`nav.push(<Screen />)` already does it; a file convention pays
  off with URLs and deep links, which hub apps don't have) and routing `confirm` to native dialogs (it's synchronous;
  the builder warns instead). Still to do: a native navigation bar.
- **Builder:** injects a base stylesheet (tap highlight, selection on controls, overscroll, 16 px inputs), reports
  webby patterns as build warnings Claude sees, routes `alert`/`confirm` to native dialogs, and wires
  `src/screens/` into a navigation stack with an interactive edge-swipe back (like Expo Router; native navigation
  around web content like Hotwire Native).
- **`@lineform/ui`:** sheets, swipe rows, lists, tab bars and toasts with iOS timing.
- **Bridge-native UI:** alerts and action sheets, share sheet, haptics, later a native navigation bar.
The agent guide tells Claude to use them. Precedents: WeChat Mini Programs (host plus bridge), Hotwire Native,
Ionic/Capacitor, Expo Router. Build order follows the Feel Test ratings.
**Consequences.** Lower ceiling than native for heavy animation and deep device features; much lower floor. Each
bridge feature is iOS work, done once for all apps.

**Amended (2026-12-25): screens fit the phone.** A page that scrolls as a whole (and rubber-bands even when it
fits) is the commonest web tell. The builder's base styles now fix the page (`html, body { height: 100%; overflow:
hidden }`), the hub turns off the web view's bounce, and `@lineform/ui` adds `Screen` and `Scroll` so only the long
parts of a screen scroll, inside their own area. Apps don't have to opt in. As a safety net, `@lineform/sdk` lets the
page scroll again (and warns in the console) when an app's content is taller than the screen, so nothing becomes
unreachable.

### ADR-027: Borrowing third-party code
**Context.** Lineform will be published, and the native-feel work (ADR-026) can either rebuild solved problems or
use existing open-source work (Capacitor, Motion, Ionic, Telegram's mini-app API).
**Decision.** Own the contracts, borrow the implementations: the bridge protocol, SDK, `@lineform/ui` component API,
hub, builder and design are ours; gesture physics, sheet mechanics and platform quirks come from proven projects,
used as a dependency (big and maintained, e.g. Motion), copied into the repo with attribution (small and stable,
e.g. Capacitor Swift snippets), or reimplemented from their ideas (Ionic's swipe-back, Telegram's API shape).
- **Licenses:** MIT, MIT-0, ISC, 0BSD, BSD-2/3-Clause, Apache-2.0, CC0, Unlicense, BlueOak only. Anything else needs
  a justified exception in `scripts/licenses.mjs` (today: MPL-2.0 lightningcss and CC-BY caniuse-lite, build tools
  used unmodified; LGPL libvips inside miniflare, dev-only). `node scripts/licenses.mjs check` runs in CI.
- **Notices:** `THIRD_PARTY_NOTICES.md` is generated (`node scripts/licenses.mjs notices`), published by the web
  shell at `/third-party-notices.txt` and linked from Account on web and iPhone. App bundles keep libraries' license
  comments (`legalComments: "eof"`).
- **Pinning:** libraries bundled into apps (the builder's snapshot) use exact versions; the lockfile pins the rest.
  Every library added to the app allowlist ships in every app, so additions need a size and license check. (ADR-042: packages developers add to their own apps are
  their choice, and this policy doesn't cover them.)
**Consequences.** Regenerate the notices when dependencies change (CI could later fail if they're stale). Copied
code keeps its original license header.

### ADR-028: A shared runtime for apps
**Built (2026-12-24), differing from the proposal:** no import map (inline import maps would need a CSP change);
the builder rewrites the runtime imports to relative URLs, `../_runtime/1/<name>.js`, which resolve next to the
app's own files: the API serves them under the signed bundle URL from the web shell's static assets (`ASSETS`
binding), and the hub from its app bundle (`packages/runtime/dist`). Libraries in the snapshot (lucide-react,
recharts) use the runtime's React too. Deployed builds (CLI, desktop, web app page and editor) use it; the editor and
desktop previews keep bundling everything (they're single self-contained pages). Sizes: Meds 359 → 49 KB, Last Time
371 → 64 KB, Feel Test 352 → 39 KB, Liquor Finder 235 → 12 KB. The runtime is 326 KB, downloaded once. Apps built
before keep working. An app built with the runtime needs a hub that ships it (update the hub before redeploying).

**Context.** Every app bundles its own copy of React, the SDK and `@lineform/ui` (with Motion). Measured on Meds
(359 KB minified): React and react-dom are 218 KB, the kit up to 97 KB, the SDK 7 KB; Meds' own code is about 40 KB.
So 80–90% of every app is the same code, downloaded, parsed and cached once per app. Worse, fixing the SDK or kit
means rebuilding every app (done three times on 2026-12-24 alone), and an app built with a buggy SDK keeps the bug
until someone redeploys it. WeChat Mini Programs solve this with a "base library" the host provides and versions.

**Proposal.**
- **Runtime packages:** `runtime@<major>.<minor>` bundles React, react-dom, the SDK and the kit as ES modules,
  published by us (in the web shell's assets and in the hub's app bundle, so it works offline and on the free plan).
- **Builder:** marks those imports external and writes the runtime version the app was built against into
  `files.json` (e.g. `"runtime": "1.4"`). App bundles shrink to their own code (Meds: ~40 KB instead of 359 KB).
- **Shells:** serve the runtime from the app's own origin (`lineform://<appId>/_runtime/1.4/…` in the hub,
  `/b/…/_runtime/…` on the web) and resolve the app's bare imports with an import map. CSP is unchanged ('self').
- **Compatibility:** minor runtime releases are additive and bug-fix only; an app built for 1.2 runs on the newest
  1.x the shell has, which is how fixes reach every app without a redeploy. A major (for example a new React) is
  opt-in per app on its next build; shells keep the previous major for a year.
- **Rollout:** apps without a `runtime` field keep bundling everything (today's behavior), so nothing breaks.

**Trade-offs.** Faster opens, much smaller downloads and fixes that reach every app, against owning a compatibility
promise: a "bug fix" in a minor release can still change behavior an app relied on, so minor releases need a
changelog and testing against the example apps. React upgrades become a platform event rather than a per-app choice.
The kit's ~30 KB of Motion would be paid once instead of per app.

**Recommendation.** Accept, and build it before going online, while there are four apps rather than forty.

### ADR-029: The library is a gallery of the apps themselves
**Context.** The hub's library was an iOS-style grid of icons, which made apps feel like icons rather than apps and
looked like a worse home screen. Three rounds of mockups (2026-12-24) landed on a gallery: each app shown as itself,
the most recent one large. Robert asked that creators can make "a little preview, widget style", with a clear and
limited place to do it, and that apps without one still look good.

**Decision.**
- **Card, if the app has one.** `src/card.tsx` exports a function built only from `@lineform/card`'s pieces (Title,
  Value, Text, Caption, Row, Column, Spacer, Pill, Dots, Progress, List; tones instead of colors). The builder
  makes `card.js` from it (imports limited to `@lineform/card` and `date-fns`). The data it reads is declared in
  lineform.json (`card.data`, at most 5 queries with `{date}`/`{me}`), so `GET /v1/cards` reads every card's data in
  one request, as the person, with the normal access rules. Shells run the function in a sandbox without DOM or
  network (JavaScriptCore on iPhone), validate the tree (`parseCard`) and draw it natively in the library's style,
  with the app's color as the accent. Cards update without opening the app (a dose logged from a notification
  shows up), and work offline from the last data.
- **Otherwise a snapshot:** the hub keeps an image of the app's screen from when you last left it.
- **Otherwise a poster:** the app's icon large on its background, with its name.

**Amended (2026-12-24): creators draw their cards.** The first version gave cards a fixed set of pieces (Title,
Dots, List…) drawn natively. Robert rejected the results as text-heavy and generic: cards are widgets, and each app
should present its information its own way ("liquor on a map", "the newest post"). Now `src/card.tsx` is a React
component styled with Tailwind and the app's theme, built into one self-contained `card.html` with a strict policy
(no data calls; images only from `connects`). Consistency comes from the frame (two fixed sizes, rounded, nothing to
tap) and the declared data, not from a widget kit. The hub renders cards one at a time in a hidden web view and keeps
snapshots (fast, offline, nothing interactive); the web and desktop render them in sandboxed frames. `card.data` gained
`{ "members": true }` for showing who wrote what.

**Why this shape.** A declarative data list plus a pure function keeps the card consistent (fixed pieces), cheap
(one request, no web view per card, no server code), safe (no network, no DOM, validated output) and familiar to
write (JSX). Alternatives: apps pushing a status when open (stale for apps you don't open, and work for every app);
a web view per card (heavy, and every card would look different); server-side rendering (runs app code on the
server).

### ADR-030: Designed icons
**Decision.** Icons are a spec stored on the app (`apps.icon_design`, `packages/contracts/src/icon.ts`), set by the
icon maker in the hub or web shell and drawn by each shell: a symbol (lucide glyph, emoji, letters, a drawing stored
as smoothed SVG paths in a 0–100 box, or an uploaded photo), a background (solid, linear, radial, angular or mesh,
with stops, angle, center and grain) and a finish (gloss, matte, rubber, metal, sticker). Not part of a deployment,
so changing an icon never needs a version. Apps without one are drawn from the manifest's `icon` and `color` with
the same renderer (`defaultIconDesign`), so every app looks finished.

**Amended (2026-12-24), v2: sleek, not skeuomorphic.** The first icon maker (emoji, five backgrounds including mesh
and angular, and gloss/rubber/metal/sticker finishes with extruded edges) produced toy-like icons. Robert asked for
"sleek, minimal, yet cool and expressive". v2 keeps one mark and one color and lets a style decide the composition:
**flat** (solid, white mark; the default), **bleed** (two-tone gradient, the mark oversized and thin, breaking out of
the corner), **ink** (near-black, the mark glowing in the color) and **tint** (pale wash, the mark in full color), plus
thin/regular/bold and a size. No emoji: apps whose manifest icon is an emoji get a monogram. v1 designs aren't
accepted; shells that can't read a design fall back to the default.

**Amended (2026-12-24): the Lineform tile.** Every icon has one shape, rounded with the bottom-right corner cut (as if
drawn with a ruler), and by default a faint construction grid behind the mark; patterns are a choice (grid, a compass
circle, a compass arc swung from the cut, the vesica, none). Default icons are the app's first letter in Geist on a
color picked from a curated palette by a hash of the app id (identical in every shell), with a mark color chosen by
luminance. Letters can use 8 bundled OFL typefaces (Geist, Geist Mono, Sora, Instrument Serif, Bricolage Grotesque,
Unbounded, Fraunces, Syne), listed in the third-party notices.

**Amended (2026-12-24), v3: one question per control.** Robert found the maker confusing, and wanted gradients back
without the earlier confusion. The v2 "style" bundled three unrelated things (the background, the mark's color and the
composition). v3 splits them: `mark`, `layout` (center at `size`, or bleed), `fill` (`solid`, `gradient` with from, to
and an angle, `dark` with the color as glow, `light` as a pale wash) and `pattern`. The maker has three tabs that
match: Mark, Background, Pattern. Gradients are picked from curated pairs, with From/To wells and four direction
buttons; no stops or angle sliders. The API accepts only v3; shells still read stored v2 designs and convert them
(flat → solid, bleed → gradient + bleed, ink → dark, tint → light).

### ADR-031: App backends
**Context.** Apps run entirely on the device; the only server-side pieces are the document API and the key-adding
service proxy (ADR-025). Robert wants apps to have a full custom backend: logic the app calls, webhooks from other
services, and scheduled jobs. Running many people's server code safely needs one sandbox per app.
**Decision.**
- **Where it runs.** An app may have `server/index.ts`. It's built on the device with the rest of the app (ADR-017
  still holds for building) and stored with the deployment, so it's immutable and versioned with the app. The API
  Worker loads it into its own isolate with Cloudflare's Worker Loader (Dynamic Workers), passing no bindings except a
  scoped Lineform object, and routing all outbound traffic through the API so `connects` and `services` still apply.
  This needs Workers Paid ($5/month for the whole account, approved 2026-12-25). Staying free was considered: one
  deployed Worker per app on our account (100-script cap, and an account-wide deploy key inside the API) or each
  maker's own Cloudflare account (free and isolated, but every maker needs one). Leaving Cloudflare was considered
  and rejected: everything is built here and nothing else isolates untrusted code as cheaply.
- **What it can do** (docs/backends.md): handle requests from its app with the caller verified; receive webhooks at a
  public URL; run scheduled jobs declared in lineform.json. Drafts run against test data, like the app.
- **One data model: documents.** The server gets the same `lineform.data` API as the app, acting as the app (it can read
  and write every document in its app and env, which is why only admins can deploy server code, as today). The model
  grows where people would otherwise want SQL: totals and group-by, batches of writes that succeed or fail together,
  and indexes when needed. A hosted MongoDB was considered: it would add a second vendor, a network hop and a bill,
  and it wouldn't remove our layer, because that layer is mostly Lineform's own rules (access modes, prod/preview,
  cards, app-to-app reads). The storage under it stays replaceable (ADR-005).
- **People own their data, and only theirs.** Owners and admins can download all of an app's data (as today). Anyone
  else can download only documents they wrote themselves, never anyone else's, even in shared collections. Leaving an
  app deletes your private and collect documents in it; deleting your account deletes everything you wrote.
**Consequences.** The platform gains a paid dependency and a new attack surface (untrusted server code), contained by
the isolate, the scoped Lineform object, outbound filtering and per-app limits. Builds and the bundle checks don't
change. Lifting the 10 ms CPU limit also lets the server do work that had to happen on devices, though builds stay on
devices for now. Local, on-device storage for an app's data is a later option (roadmap "Later").

### ADR-032: Live data
**Context.** Shared apps (Ballot, Nudge, family lists) should update on every screen when anyone changes something,
without refreshing. Robert asked for it after trying Ballot on two devices.
**Decision.** One hub per app and env: a Durable Object (`LiveHub`) holding the WebSockets of everyone who has the app
open, using hibernation so idle connections cost nothing. The SDK opens one connection per running app (the app token
rides in the WebSocket subprotocol, since browsers can't set headers), reconnects with backoff and when the app comes
back to the foreground, and then tells every listener to refetch, so nothing is missed while disconnected. Every write
(the data API, an app's server, the data viewer) tells the hub which collection changed. Messages carry only the
collection name, never data: each device refetches through the normal access rules, so live updates can't leak a
private document. `useQuery` subscribes to its collection automatically; `lineform.data.onChange` and `useLive` are for
apps that read through their server. Polling was considered and rejected: laggy, and its cost grows with every open app.
**Consequences.** Every existing app gets live updates without changes once the hub (iPhone) and SDK are updated.
A connection outlives its token by at most the token's lifetime: the hub drops connections whose token has expired, and
the SDK reconnects with a fresh one. Costs are per change (a Durable Object request per write and one message per
connected device), included in Workers Paid at this scale.

### ADR-033: People, connections and sharing modes
**Context.** Sharing today: invite links or email, roles, and "the app is the group". Robert sees people as a core
strength (no accounts inside apps) and wants a built-in connections system that developers can shape: connect with
everyone, only with the sharer, or keep groups isolated, with prebuilt options and the choice optionally handed to the
person sharing or joining. Lineform accounts stay the sign-in for every app, whatever the mode.
**Decision.** See docs/people.md. Connections are a platform concept (pairs of accounts, with where they came from),
visible to each person on a People page. Apps declare `"sharing"` in lineform.json: presets `together` (default, today's
behavior plus connections), `pairs`, `spaces`, `solo`, or `{ groups, connect, choose }`. Spaces add `space_id` to
documents and tokens; scoping stays "from the token, never the request". Apps reach people only through shell-owned
UI (`lineform.people.pick`, `invite`), so they learn only who was picked. Servers use the same accounts and get the full
sharing toolkit (`ctx.spaces`, `ctx.invites` with codes and approval, `ctx.people`), so custom rules are composed, not
built.
**Consequences.** Existing apps keep working (one space each, `together`). The data model and tokens gain a space; the
data API, live hubs and card queries become space-aware. Guest access and Sign in with Lineform are separate, later.
### ADR-034: People, connections and sharing, simpler
**Context.** ADR-033 grew to five sharing presets plus an object of options, and still couldn't express comments,
messages or a list everyone ticks off without server code. Joining an app could connect you with people you'd never met.
**Decision.** See docs/people.md. A developer answers up to three questions: who people are to each other (`sharing`:
`everyone`, `groups`, `friends`), who sees each collection (`access`, now with `sent`, or `on` another collection, whose
items are seen by whoever sees the item they're on), and who can change it (whoever added it, or `"edit": "anyone"`).
The first item of an `on` chain decides visibility, stored on each document so queries stay one level deep. Connections
matter only in `friends` apps, count in one app, and need both people: a *Connect us* switch on each side of an invite, or
a request. `ctx.data.as(personId)` gives servers one person's view, through the same rules.
**The system provides; it never takes away.** Every part is optional. An app can read the connections and apply its own
rules, or use only the accounts. No setting may make that harder.
**Consequences.** Old names keep working, with a build warning. In `friends` apps, admins can't change other people's
`shared` items, and picking people offers friends only. Blocking and reporting are needed before strangers share these
apps.

### ADR-035: Finding people, blocking and reporting
**Context.** ADR-034 left out what strangers sharing an app need, and its people lists showed everyone in a `friends` app to
everyone else.
**Decision.** *Finding people:* nobody can browse strangers unless the developer says so. A `friends` app lists your friends
and requests, and whoever is behind something you can see; `"findPeople"` adds suggestions (friends of friends, with a count
but no names) or everyone. Only people you can find can be asked to connect. `everyone` apps list everyone unless they set
`"none"`, and older `circles` apps are unchanged.
*Introductions:* when an app's server connects two people, Lineform tells them both, and either can undo it.
*Blocking* is one list for all of Lineform and works both ways. It ends connections everywhere and is part of the SQL
condition that decides who sees an item. It leaves alone what a group shares: a chore list with holes is worse, and leaving
the group is the answer. The blocked person isn't told.
*Reports* go to the app's owner and admins, who can remove the item or the person, and always to Lineform's moderators.
Those about the people who run the app go only to the moderators. The app isn't told who reported.
**Consequences.** `ctx.members()` and `ctx.data` still give servers everything, and `ctx.people.blocked(id)` lets apps with
their own rules respect blocks. A server that shows blocked people to each other anyway isn't prevented. There are no push
notifications, so people hear about introductions when they open the app or their People page.

### ADR-036: Friends and profiles
**Context.** People on Lineform only knew each other through an app, and joining someone's link put them on your People page
without asking. There were no pictures, and nowhere to see what a friend uses. This changes ADR-034's "Lineform-wide
connections are only for quick sharing".
**Decision.** *Friends* are for all of Lineform and both people agree: by a link or QR code (sharing it is the yes), or a request
to someone you've come across in an app. There's no search. Sharing an app now only suggests you to each other.
*Being friends opens no data.* Connections in `friends` apps stay separate, so one tap in one place never shows someone
everything everywhere. Apps aren't told who's friends; Lineform's own screens use it to find people and share faster.
*Profiles* have a name, a picture, a line about you, and your apps. Friends see all of it. People who can find you in an app see
your name and picture. Nobody else sees anything.
*Apps on profiles* show when three things agree: it's live, its owner or admins allow it (on by default), and the person shows
it. Until someone has chosen, nothing shows: which apps you use can say a lot about you. Their one choice covers all their
apps, and any app can differ from it.
*Asking for an app* on a friend's profile goes to that friend, who shares it under the app's usual rules.
Pictures are kept in D1, at most 200 KB each: R2 needs billing turned on (ADR-016).
**Consequences.** Everyone already on someone's People page became a friend. Ending a friendship leaves apps alone; blocking is what
ends everything. Profile reports have no app, so only Lineform's moderators get them. Apps get people's pictures with their
names.

### ADR-037: Invitations are accepted
**Context.** Adding someone by email or as a friend put the app in their library without asking. Leaving an app left them in its
groups, which then refused to add them back.
**Decision.** Adding someone sends an invitation, and they're in once they accept. A yes already given still counts: opening a
link, typing a code, or asking a friend for an app. An app's own server can still put people who have the app into groups.
Accepting checks again that whoever sent it may add people. In `friends` apps it also connects the two, unless either turned
that off; this replaces the separate request to connect.
*Leaving* undoes what joining did, except what the person added. Nothing about having left or declined stops another invitation.
Someone removed over a report still needs one from the owner or an admin.
**Consequences.** `people.pick` with `include: "connections"` invites friends from outside the app instead of returning them,
since they aren't in it yet. `people.invite` resolves to how many were invited. Hubs from before this can send invitations but not
show them, so those people answer on the web. There are no push notifications.

### ADR-038: People share with each other; "friend" means one thing
**Context.** `"sharing": "friends"` meant people connected in one app, not Lineform friends (ADR-036), so someone could be your
friend and still have a Connect button, and "3 friends in common" counted connections. Lineform's people screen could connect two
people but not disconnect them, though ADR-034 says either can at any time.
**Decision.** The two stay separate, as in ADR-036; only the names change. *Friend* always means a Lineform friend.
*In code* the in-app one is a connection: `"sharing": "connections"`, matching `connection: "connected"`. *On Lineform's screens*
it's described by what it does: Share, Sharing with Sam, Stop sharing, and a *Share with each other* switch on invites
(ADR-034's *Connect us*). An app's server connecting two people is "introduced you".
*Stop sharing* is on everyone you share with in the people screen, after a confirmation.
*Friends come first* in that screen, so sharing with several takes a tap each. Apps still aren't told who is a friend.
`people.pick` takes `include: "friends"` for Lineform friends to invite.
**Consequences.** `"friends"` still builds, with a warning, and live versions that use it behave the same. The bridge and HTTP API keep
their names (`people.connect`, `connectUs`, `include: "connections"`), since installed hubs and apps use them. Hubs from before this
keep the old words.

### ADR-039: Deleting your account
**Context.** People must be able to delete their account in the app (App Store 5.1.1(v)). Their apps may have other people in them.
**Decision.** Deleting is immediate and for good. *Your apps go*, for everyone in them, with all their data. The screen lists them
and offers their code and data to download first. Nothing is handed to someone else, because nobody agreed to run it.
*Other people's apps stay*, without what you added and anything on it (comments on your photo). Versions you made there become the
app owner's. Groups you owned pass to someone else in them, as when leaving (ADR-037).
You confirm by typing your email. The command line and AI assistants can't do it.
**Consequences.** There is no undo and no backup of ours to restore for someone. Signing in again with the same address starts a
new, empty account.

### ADR-040: Making apps with AI
**Context.** People who don't write code should be able to make a good app with an AI they already have. Connecting one took
knowledge nobody gave them, an AI chat never found out that its version didn't build, and our prompt scripted how the assistant
should run the conversation.
**Decision.** *We teach the person, not the AI.* A public walkthrough at `/start` covers Codex, Claude Code, Claude chat (MCP) and
copying to and from any chatbot, one thing to do per step, and ticks steps by looking at what happened in Lineform.
*The AI gets facts and tools.* The same guide everywhere (as `AGENTS.md` and `CLAUDE.md`, under the 32 KB some tools stop at), three
complete examples that CI builds, errors that say the fix, and a way to see its own errors: `check` and `preview` in a helper it
downloads (`lineform.mjs`), `check_build` over MCP. After the first real runs (one app per tool, same request): an AI that can't see its app makes a
web page, so the helper takes pictures (`look`), and the code is checked for mistakes that only show when it runs. How an app looks
is the person's to say, so the walkthrough asks them. The walkthrough says
what each AI costs and which we'd pick: Codex to learn on for free, Claude Code for an app to keep, offered again once a first app is
live. Copy and paste asks for one
block with every file, and takes them one at a time too. And the app's folder is the person's from the start, somewhere they can find it, not in
the AI tool's scratch space.
*Four rules, and no more:* check that it works before saying it's done; ask before making a version live; say who will see what
people add before that; never ask for passwords or keys in the chat. How it asks, plans, explains and designs is its own business.
*No provider is preferred.* Every path works on the same app, so people can switch.
**Consequences.** The helper needs Node, which some people will have to install (their AI helps). Versions from a chat only build
while a Lineform page is open; both pages keep building from a background tab. A new app takes its first icon from `lineform.json`.
The builder never runs on our servers (ADR-017 stands), and nothing here costs money.

### ADR-041: One name everywhere
**Context.** The working name stayed in the code when the product became Lineform: `CLAUDE.md` in every app had to explain it, and each
new app added files with it. There were ten apps, all ours, and the iPhone app hadn't shipped.
**Decision.** Rename all of it, including what apps import, and convert the ten apps instead of accepting both names. Names inside apps
carry the brand (`lineform.json`, not something neutral).
**Consequences.** Versions from before can be read but not made live again. A later rename costs more the more apps other people have:
what it takes, and what is permanent, is in `docs/renaming.md`.

### ADR-042: npm packages in apps
**Context.** Apps could import about ten libraries. Developers expect all of npm, and it was the limit they minded most. The list was there
for builds that repeat exactly, small apps, licenses we'd checked, and a builder that runs in a browser without a file system. A test of 33
popular packages in the real security rules (2026-12-26) found that 27 worked without changes.
**Decision.** An app can import any package on npm.
- **No install step.** Importing it is enough: the newest version is used and written to `lineform.lock.json`, with everything it needs and
  their checksums. The lock is saved with the source, so the same code builds the same app later, whatever npm has by then. `"packages"` in
  `lineform.json` picks a version. A version saved without a lock, as AI chats do, gets the one from its first build.
- **Still on the developer's device** (ADR-017). `packages/builder/src/npm.ts` finds, checks and unpacks packages in memory, the same way in
  the command line tools, the desktop app and the browser. Downloads are kept, so only the first build needs npm. Install scripts never run.
- **A default, not a limit.** What comes with Lineform stays in the guide as the first choice: it's there offline, it's small, and AI tools
  know it. React, the SDK and the kit are always ours (ADR-028), including for packages that ask for React.
- **The security rules don't change.** Packages that need Node fail the build, once, with the reason and what to use instead. `eval`,
  WebAssembly and background workers stay blocked, and a package that has them gets a warning, since many work without. On the web, where
  asking for cookies or storage throws, apps with packages get empty ones that last until the app closes.
- **Cards and servers keep their short lists.** A card is one small picture, and server code runs on our computers. Servers can come later.
- **Licenses are the developer's to check,** like any app they'd ship. Bundles keep the license comments. ADR-027 still covers what we ship.
**Consequences.** A package can be malicious, or a name an AI made up can belong to someone else. It can do what the app's own code can and
no more: the app's data, for the person using it, and the hosts `lineform.json` declares. Apps can get big, so builds say what each package
adds, and one file stops at 5 MB. Building an app with a new package needs `registry.npmjs.org`. Tailwind plugins don't work.

### ADR-043: The Mac app installs from a line in Terminal
**Context.** The desktop app only ran from this repo. macOS blocks an ordinary download that isn't signed with a Developer ID ($99 a
year), and telling people to click past that warning teaches a bad habit.
**Decision.** `/download/mac` gives one line that runs `/mac.sh`. It gets Electron from its own releases on GitHub, checks every file
against hashes our site publishes, adds our name, icon and a small starter, and signs the app on that Mac. Files fetched in
Terminal aren't quarantined, so macOS opens it. The app itself (7 MB) lives in Application Support and updates from the site.
**Consequences.** It costs nothing and every deploy ships the matching app. The trust is in our site over HTTPS: whoever controls the
site controls the app, as with the helper (ADR-040). Electron updates need the installer again. With a Developer ID, replace
the line with a signed download and keep the updater.

### ADR-044: Webhooks, scheduled jobs, secrets and logs for app servers
**Context.** ADR-031 planned these. Until now a server only answered its app, ran only in saved versions, and nobody could see what it did.
**Decision.** *Webhooks* are at `/hooks/<app id>/`, live version only, and the app checks the sender. Since that's the address people sign
in at, answers go out as JSON or plain text and can't set cookies or redirect. *Jobs* are cron with an explicit time zone (UTC without
one), because we don't know anyone's; one trigger a minute runs whichever are due, and a missed run isn't made up. *Secrets* are declared by name
and set on the app's page. *Logs* keep the newest 500 calls worth keeping per app. *Previews* send their server code to Lineform with each build
that changed it and run it on test data, so all four editors behave alike.
**Consequences.** Still inside the $5 a month. Each edited server a preview runs counts as one loaded Worker (1,000 a month included, then
$0.002 each). When apps have their own domains, webhooks can move there and answer freely.

### ADR-045: Writing when people act at once, and collections only the server writes
**Context.** `PATCH` read an item, merged, and wrote all of it back, so of eight people changing different fields at once, seven lost their
change and were told it worked. There was no safe way to count or to give the last slot to one person. An app's rules lived in its server,
but the app could write around it. Totals meant adding up pages.
**Decision.** *Every write* saves only if the item is still as it was read, and starts over if not; `updatedAt` always moves forward, so it can
serve as the version. Apps can use it too: `ifUnchanged`, and `ifMissing` for a new id. *`increment`* adds where the item is stored. *`batch`* and
*`aggregate`* are for servers. *`"write": "server"`* refuses everyone else, the owner included, since a rule with an exception isn't one.
**Consequences.** One way to save for apps and servers. A very busy item can answer `409 busy`. Totals in the app itself wait for a real app that
needs them without a server. Sharing set per collection stays out: it makes every sharing rule harder to follow.

### ADR-046: Asking before an app gets something about you, and taking things down
**Context.** ADR-025 had no prompts: every app got the name, picture and email of whoever opened it, and iOS asked about location once for
every app together. That was fine among friends. Apple's guideline 4.7.3 asks for consent in each app, and 4.7.1 for a way to report and
remove what's harmful. We could only remove an item or a person, never an app or an account.
**Decision.** *Name and picture:* asked the first time you open an app someone else made. It opens either way; without a yes you're "Someone"
to the app, its server, its cards and the other people's copies of it. Lineform's own screens (people, invitations, requests to join) still
show who you are. *Email:* never given; `lineform.user.email` stays, always empty, so saved apps don't break. *Location and reminders:* each
app's first request asks. Answers are kept per person and app, can be changed in the app's menu, and go when you leave. The API leaves the
name out itself, so an app can't get around a shell. *What an app connects to* is still declared and shown, not asked.
*Taking down:* anyone can report an app; only Lineform's moderators see it. They can take an app down (nobody opens it, its server, jobs and
invites stop; the owner can still export or delete it) or close an account (signed out everywhere, its apps down). Both can be undone. A short
word list keeps slurs out of the names of people, apps and groups. Pictures and what's inside apps rely on reports.
**Consequences.** One more question before a shared app opens. People already in an app keep their name there until they're asked. Apps must
cope with a missing name, which the SDK's types always said. App tokens already handed out last up to 15 minutes after a takedown. Moderators
judge a reported app by the report and what it connects to, since they can't open other people's apps.

### ADR-047: Guests, and links that open without an account
**Context.** Every app needed a Lineform account. The first person from outside to try making one wanted cleaners to mark what's running low
in a rental, from a link. Nobody makes an account for that. She also wanted a link for her blog.
**Decision.** A *guest* is a third kind of person, next to members and admins, who comes in by a link.
*Closed unless opened:* a collection says what guests may do (`"guests": { "see", "add", "change": ["low"] }`). Without it they get nothing, so
no app from before changes. The API checks it in the same place as everyone else's access. The same goes for an app's server: guests reach only
`guests.requests`, never `requests`, because servers written before this don't expect someone without an account.
*Links are the owner's, not the code's:* made, named, given a code and turned off on the app's page. Each works until it's turned off.
*Getting in* has three levels: open; a code, which Lineform asks for; or the app's own screen, whose answers go to `guests.enter` in its server.
That says no, or who this is (`id`, so they're the same guest on any phone), what the app should know about them (`info`) and for how long.
Lineform keeps the sessions, limits wrong answers and shuts people out at once, when the owner or the app's server (`ctx.guests.signOut`) says so; until someone is in, there's no token to read anything with.
*Names* are up to the app (`<AskName />`). They're shown as a guest's, since anyone can type any name.
*Drafts* can have a guest link too, on test data, so the guest's side is tried before it's live.
**Consequences.** Links get passed on, so guests are never told secrets the link alone should protect. An app's code loads before its own door, so
it can't hold secrets either. Guest tokens are checked against the database on every call, which costs a read and is what makes shutting someone out
immediate. Guests can fill at most half of an app's 10,000 items. No texts or emails: an app that wants to send a code uses a service of its own.
Guests are on the web only; the iPhone app is for people with accounts. Later: each visitor's own data kept in their browser, for a link on
a blog, and signing in to keep it.

### ADR-048: Sign in with Apple, and a way in for App Review
**Context.** The iPhone app only had Google sign-in. Apple wants a private alternative next to it (guideline 4.8), and its reviewers need an
account to sign in with. A Google account of ours would stop them at a code sent to our phone.
**Decision.** *Sign in with Apple* on the iPhone, using iOS's own button. The hub sends Apple's token to the API, which checks its signature.
Someone with an account under the same verified email gets that account; anyone else gets a new one.
*App Review* gets one fixed account with a password, shown on the sign-in screen only while the `REVIEW_PASSWORD` secret is set. It's an ordinary
account with no extra rights. Its address ends in `.invalid`, so it can never belong to someone real.
**Consequences.** No passwords for anyone else. Someone who hides their email from Apple's button gets a new account, and can't reach it on
the web, which only has Google: that needs a web sign-in set up by the Apple account holder. Telling Apple when such an account is deleted
needs a key from them too, before the App Store release.

### ADR-049: Signing in an AI that works on another computer
**Context.** The helper signs in by opening a browser on the computer it runs on. Some AIs, like Grok, work on a computer of their own in the
cloud. The first person to try that got stuck there: they'd have had to sign in to Google in the AI's browser. Connectors (MCP) avoid it, but
most people have never set one up.
**Decision.** `login --link` prints a link. The person opens it in their own browser, on any device, signs in as usual and presses Allow; the
helper then gets an access token like any other. It's the device sign-in that TVs use. The command stops after printing the link and is run
again to finish, because many AI tools can't pass on what a command says until it ends. The walkthrough has a path for Grok, with its connector as
the second choice.
**Consequences.** Any AI with a terminal and the network can make apps, without a connector or anything installed. Someone could send a person
their own link and be let into the account, which is true of every sign-in like this: the page warns about it, links last 15 minutes and work once.

### ADR-050: New accounts start with demo apps
**Context.** A new account was empty, and the iPhone app told people to run a command. People trying Lineform from a link, and App Review, need
something good to open first. Inviting everyone to one shared app would put strangers in the same one, able to see each other.
**Decision.** Every new account gets its own copies of Good Dog, Window Seat, Pedalboard and Freezer, with made-up things in them. They're ordinary
apps the person owns, to use, change, share or delete. They were picked because each looks finished, works without setup or a key, and shows
something different: a shared log, live data from other sites, private things, and a shared list.
`apps/api/scripts/starters.mjs` builds them from `examples/` and stores one set of files under a hash of what's in them. A copy's version ID ends in
that name, so every copy reads the same files and an account costs about 40 small rows. `STARTERS=1` turns it on, in production only.
**Consequences.** Stored starter files can never be deleted or changed, because older accounts run on them. Improving a demo app reaches new accounts
only; the ones people have are theirs. If adding them fails, the account is still made, just empty. They're kept off profiles.

### ADR-051: WebAssembly, workers and files that libraries bring
**Context.** ADR-042 let apps use any npm package, but the security policy still blocked WebAssembly and workers. Nobody had decided that: it came
with a policy that starts from "nothing". It ruled out much of what's new in browsers: reading text or barcodes in pictures, small AI models,
PDF, picture and audio tools, bigger games. The first case was reading a screenshot of a ticket. Building that into Lineform would have helped one
app, and on the iPhone each such feature needs Apple's permission (4.7.2). Developers should be able to do it themselves.
**Decision.** *Allowed:* WebAssembly (`'wasm-unsafe-eval'`), workers, and sound and video from the app itself or the hosts it declares.
*Still blocked:* `eval`, scripts from anywhere else, and every site the app doesn't declare, in workers too: they start from a `blob:` or `data:`
address, which carries the page's policy.
*Files travel with the app* (`packages/builder/src/files.ts`): workers and library files are saved in `assets/`, found the way Vite and webpack find
them (`new URL("./x", import.meta.url)`, `?url`), so libraries work as published. `Worker` is wrapped, because browsers won't start one from another
origin and on the web an app's frame has none.
*Cards and servers don't change.* A card is one still picture.
**Consequences.** An app can use more battery, since workers and WebAssembly make heavy work easy; reports and takedowns (ADR-046) are the answer to
abuse. An app can now run code it makes up or gets from a host it declared, inside a worker or as WebAssembly, though with no more reach than its own
code. The limits stay (5 MB a file, 10 MB an app), so big models don't fit yet. Files come from npm packages: an app's own source is still
text only. On the iPhone these are WebKit's own features, not ones we add, so we don't expect 4.7.2 to cover them; App Review has the last word.
Phone previews keep files too big for a database row in KV for a week. In the web editor's one-page preview, Chrome can't start a library's
ready-made module worker; the saved app can.

### ADR-052: Age ratings for apps, and asking people's age
**Context.** Apple rates Lineform as a whole, but it hosts apps that anyone can write. Guideline 4.7.5 asks for a way to see which apps are above
Lineform's own rating, and to keep younger people out by verified or declared age. The terms already said 13 and over, and nothing asked.
**Decision.** *Lineform is 13+.* Everyone says which month they were born, once, after signing in. The screen gives no hint about which ages matter.
Under 13, the account closes at once, the date isn't kept, and the account is deleted after 14 days. A grown-up's birth month isn't kept either,
only that they're one. A wrong answer is fixed by writing to us, or trying again would be the way around it.
*Apps are 13+, 16+ or 18+.* Makers don't pick an age. They list what's in the app (`contains` in lineform.json) and Lineform works it out, using
Apple's levels at their "frequent" end. It's part of a version, like the code it describes. Some things aren't allowed at any age (the terms).
*No answer means no rating.* People we know are under 18 can't open such an app unless it's theirs. Everyone else can, so apps from before keep working.
*The API decides*, wherever an app opens or someone joins. Being too young counts for owners too, except in live previews of their own code.
*Moderators can raise a rating* after a report, never lower what the maker said. *Guests* can't open 16+ or 18+ apps.
**Consequences.** One more question for everyone. An older iPhone app doesn't ask, so there the server's message says to update. Declared age can be
a lie; Apple accepts it. Next: Apple's Declared Age Range (iOS 26), where a parent's answer counts. It needs a capability only the Apple
account holder can add. Makers aren't told that someone was too young. Laws about age checks in app stores differ by place, so ask a lawyer before
a wide release.

### ADR-053: Privacy the maker of an app can't get around
**Context.** Whoever made an app could read everything saved in it, private items too, and saw everyone's email address. You couldn't make someone
an app without being able to see their data, or make one for friends without seeing who they are. An update could also open up what people had saved
as private, and an app could get data out past our security policy (WebRTC, or going to another page). None of that is good enough for a company.
**Decision.**
*Owners and admins see what the app shows them.* The data viewer, the download and `query_data` follow the app's own rules and only count the rest.
`collect` is how an app says that the people who run it can see something.
*Names, not emails.* People who run an app see a name if the person shares it with the app or they know each other, else "Someone". Never an email.
*Items keep their rule.* An item is shown if today's rules allow it and the ones it was saved under did too (`documents.seen_by`). Changing the rules
never opens up older items, and editing an item doesn't either.
*Servers ask.* An app's server reads people's private and sent items only as the caller, unless the collection says `"serverReads": true`.
*People agree to more.* Before joining, people see who can see what they add, in our words, worked out from lineform.json. When a new version shows more,
sends it to more places or lets its server read more, it doesn't open until they've said yes. They can take their things and go instead.
*Your own copy.* A link gives someone their own copy of an app: no data comes with it, its maker isn't in it and isn't told. Newer versions are
offered, never pushed.
*Leaving a page is closed off.* Pages of apps start with a guard script (`packages/contracts/src/guard.ts`) that takes away WebRTC, frames and link
hints. On the web only our own site can load in the frame; on the iPhone the web view refuses to leave the app.
*Everyone sees what was done.* New versions, downloads, role changes, removals and keys are listed for everyone in the app. Being removed works at once.
**Consequences.** An app whose code can send something out can still pass on what its people type, so we only say "only you can see this" when an app
has no way to do that (`privacyOf(...).sealed`). An owner's download no longer holds everything; each person downloads their own. Versions from before
this with a server count as saying `serverReads`, so nothing breaks. A site's name can still be looked up by a page that tries to go there, which
can carry a few characters; browsers give no way to stop it. Whoever runs Lineform can reach the database, and moderators see what's
reported. Companies will also want workspaces, their own sign-in and contracts, which aren't built.

### ADR-054: What's in an app can be said on its page too
**Context.** ADR-052 rates an app by `contains` in its code. For an app that already exists, or a maker who doesn't touch code, that meant a new version
just to say "nothing sensitive in here".
**Decision.** The people who run an app can also tick what's in it on its page. It counts at once, for every version. The code and the page add up: if
either says alcohol, the app is 18+. So an AI's update can't lower what someone ticked, and the page can't hide what the code says. Nobody picks an age,
as before, and a moderator's rating still comes on top. Someone's own copy of an app starts with what was ticked on the original. The Apps page lists
apps with no rating.
**Consequences.** An app can be 18+ from the page while its code says nothing, so the page shows which of the two said what. Ticking something shuts out
people too young for it the next time they open the app.

### ADR-056: Codex uses the connector, not the terminal
**Context.** People got stuck setting up. Codex runs commands in a sandbox with no network, so our helper meant approving a download, a sign-in, files outside
its folder, and Node if it was missing. One person's message ended up in a normal ChatGPT chat on a phone, which can't run commands at all. It asked for
permission twice, because our message told it to, and then stopped.
**Decision.** *Codex connects like Claude chat does.* The person adds `/mcp` once in its settings and signs in. Calls to it don't go through the
command sandbox, so there's no terminal, Node or network permission. The walkthrough's page builds the versions. The tools say which of them only read,
which add a draft and which go live (MCP annotations).
*The helper is still there.* Claude Code uses it, and Codex can, for people who want it to take pictures of the app.
*A chat that can't do it says so.* `start.md` starts by asking whether the AI can run commands, and the messages say where to send the person if not. On a phone,
`/start` lists what works there first.
**Consequences.** Adding the connector is a few steps in Codex's settings, done by hand. There's no link that does it. A plugin in OpenAI's directory would
make it one button, and needs its review. Through the connector Codex can't see the app, so how it looks depends more on the person saying what's wrong.

### ADR-057: A plugin in OpenAI's directory
**Context.** Adding the connector by hand (ADR-056) takes several steps in Codex's settings. ChatGPT and Codex share a directory of plugins that install
with a button, and a link can open a chat that offers to install one.
**Decision.** *A listing around the same server.* `plugins/openai` has the name, texts, icons and review cases. It has no code or skills of its own, so there's
nothing to keep in step: what the tools do is in `mcp.ts`.
*Reviewers use App Review's account* (ADR-048), now on the page where an AI connects too. There it isn't asked its age, because OpenAI turns down plugins that need
more steps after signing in.
*Submitting is ours to do by hand.* It needs someone's identity checked and their agreement to OpenAI's terms. `docs/plugin.md` has the steps.
**Consequences.** Anyone can find Lineform and sign up. OpenAI rescans our tools daily, and holds back changed ones until they pass, so old inputs have to keep
working. Moving to our own domain means everyone who connected signs in again.

### ADR-058: Claude Code asks less
**Context.** Claude Code asks before each command. Our helper meant about eight yeses for a first app, one of them for a line of code nobody could read. The walkthrough also had people
find the Code tab, copy a message and paste it, and type our address into Claude's settings.
**Decision.** *The app's folder says what's allowed.* `new` and `open` write `.claude/settings.json`, which lets `check`, `look`, `preview`, `save`, `logs` and `versions` run without asking.
`live` isn't on the list, because it changes what other people get, and neither is `update`, which replaces the helper. Claude Code uses the list only once the person has trusted the folder.
The helper has Claude tell them about it, and an existing settings file is left alone.
*A plugin with the helper inside* (`plugins/claude`), installed with one command from our own site. Its skill allows the same commands, signing in, and making or getting an app.
It works from any folder, and there's no setup page to read. It needs no review by Anthropic.
*Links that fill things in.* `/start` opens Claude Code or a chat with the message written, and Claude's form for adding a connector with our name and address. The person still sends or adds it.
**Consequences.** Someone who can change the helper in an app's folder can run what they like through those commands, so the list is only as safe as the folder. That's true of any
project with scripts. Plugins from our site don't update by themselves unless the person turns that on, so old helpers will be around: each app's folder still says when there's a newer one.
Claude still asks before the first file change, and to delete a file.

### ADR-059: The walkthrough asks before it offers (`/start` replaced by ADR-060)
**Context.** `/start` opened with five AIs side by side, each with a price, a rating and what it needs. People who only knew they wanted an app had to choose between things they'd
never heard of first, and found it confusing and intimidating.
**Decision.** Two questions, one at a time: what do you want to make, and which AI do you have. Then *one* way to do it, with its cost and what will happen in four lines, and at
most one other to fall back on. Work on the code yourself is one of the answers, and leads to the Mac app; people with ChatGPT or paid Claude on a Mac are shown it too, under the way we
suggest. The Mac app has a box for what you want that opens the folder in Claude Code or Codex with the request written. The AI only edits files there: building, previewing and saving are the
Mac app's, so it has nothing to install or ask permission for. On a phone, a way that needs a computer gives a link to send there, with the idea in it (after the `#`, so it isn't sent to us). The comparison is at `/start/compare`
for those who want it. The iPhone app has a page that explains how apps are made and leads to the website. It doesn't make them: the hub hosts mini apps and isn't an app builder
(`docs/app-store.md`).
**Consequences.** We pick for people, so the picks have to stay right: they were in `apps/web/src/start/Begin.tsx`. No provider is preferred beyond that (ADR-040): the answer follows from what someone has.

### ADR-060: `/start` is a page that shows how an app is made
**Context.** ADR-059's questions were still a form to get through before anything happened, and people would rather tell the AI what they want than tell us. A version that had you edit the
template in the page was a tour, and left an app in your library for looking. Neither showed what making an app is: taking one that works, changing it, and sending it back. Or that Lineform
is the base, and you build on top of it.
**Decision.** One page to read, with nothing to answer and nothing to finish. It opens on the template, really running (built with the site, its data kept in the page), beside three apps made from it, all
standing on what Lineform does for every app. Then the same three steps three times: by hand, with the Mac app, and with an AI, where orange marks what you do yourself. There's less orange each time, and
we don't say why. Then a real conversation, with what Lineform was doing beside it, and every AI in one table with what it makes, costs and needs. We say which to start with. That's our own judgment, and the page says so.
*Looking makes nothing.* The folder downloads without an account (`GET /v1/template` is public) with the helper in it, and becomes an app the first time it's previewed or saved. An AI makes its own app when it starts.
*Apps with nothing in them are out of the way.* An app whose only version is the template is left out of Home and search, and folded away at the end of Apps. It's hidden, not deleted.
**Consequences.** The pictures, the conversation and the table go stale: check `apps/web/src/start/ais.tsx` and `apps/web/public/start/ais.json` when a provider changes its prices or menus. The AI table is a judgment to keep honest (ADR-040).
We've moved a small React project over by following the page's message. We haven't tried every coding AI, and the page says which ones we have.

### ADR-061: The iPhone app shows how apps are made, and hands over to a computer
**Context.** What the iPhone app said about making apps was a short page, mostly for people with no apps. But everyone with the app has some, and ideas come up on the phone. The best ways to make an app
need a computer, so the thing that matters most is getting there, and our address is long and hard to remember.
**Decision.** *Make an app* is one of the hub's pages, always there, and reachable below your apps, from each idea, and from the settings of an app you can change. It's `/start` told for a phone: the template, really
running; what Lineform does underneath; the three ways; a real conversation; and every AI, split into what works on this phone and what needs a computer. Nothing in it opens Safari unless you ask.
*Getting to the computer* is one button that stays on the page: email it to yourself, AirDrop or send it, copy it, read the address, or show its code to somebody. On a Mac with the same Apple Account the page is also
offered by Handoff. The link goes to the right steps, with the idea after the `#`, so it isn't sent to us, or with the app to change.
*One file for what the AIs are like:* `apps/web/public/start/ais.json`, used by the website and the hub. The hub has a copy inside and gets the newest from the site, so a changed price doesn't need an app update.
**Consequences.** The hub explains and links, and still doesn't make apps (`docs/app-store.md`). `ais.json` is a contract with hubs already installed: add fields, don't change what's there, and a hub ignores a file whose
`version` it doesn't know. The hub only opens `https` links from it. Steps for a computer are still written in `apps/web/src/start/ais.tsx`, with a short version in the file for the phone, so check both when one changes.
