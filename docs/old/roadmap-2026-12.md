# Roadmap until 2026-12-26 (history)

Kept for the ticket numbers other documents mention. What is next is in `docs/roadmap.md`.

Milestones are sequential. Each one ends with a demo against its acceptance criteria. Estimates assume about
1–2 people using Claude Code.

Budget: **$0 infrastructure** (ADR-016 to 018); a few dollars is fine for testing with a handful of users.

Gates outside engineering:
- **Apple Developer account** ($99/yr): needed for TestFlight. Blocks M1-A6, getting the gym tracker to its
  real user, and all of M4.
- **Domain**: needed for ADR-008's final state and for nice URLs. Doesn't block M0–M3.

---

## M0: Spikes (about 1–2 weeks)
Throwaway code in `spikes/` (deleted; the write-ups are in `docs/old/spikes`). Each spike ends with a short written result appended to this file, and updates to
the relevant ADR if needed.

| Spike | Question | Pass criteria |
|---|---|---|
| **S1: WKWebView custom scheme** (highest risk) | Can a SwiftUI app serve a cached React bundle through `lineform://<appId>/`? | Bundle loads in the Simulator; IndexedDB written by `lineform://a` isn't visible to `lineform://b`; `fetch` to an https API with CORS works (or the scheme-handler proxy fallback works); CSP header is enforced; cold start under 300 ms from cache |
| ↳ S1 result | **Pass on simulator** (2026-12-23). Needs a pre-warmed web view to meet the start-time target. Device run pending. See `docs/old/spikes/s1-webview.md` | |
| **S2: Server build** | Can we build template source in a Worker (esbuild-wasm plus Tailwind), or do we need a container? | Template app with 10 files builds in under 5 s p50; disallowed import fails with a readable error; output passes S1 |
| ↳ S2 result | **Pass in local workerd** (2026-12-24): ~1.8 s per build, deterministic, readable failures, output runs in the S1 harness. Needs Workers Paid and a zero-delay timer shim. See `docs/old/spikes/s2-build.md` | |
| **S3: Claude.ai MCP** | Can the Claude iOS app use a remote MCP connector with OAuth to deploy? | From the Claude app on a phone: connect, call `deploy` with files, get a build result back |
| ↳ S3 result | **Pass on claude.ai web** (2026-12-24): OAuth via Client ID Metadata Document, deploy, then iterate with `get_app_source` → partial `deploy`. Claude guessed the manifest and used `localStorage`, so M2 must ship docs, template and real build errors through MCP. iOS app untested. See `docs/old/spikes/s3-mcp.md` | |
| **S4: Cost model** | What does a typical personal app cost? | **Deferred** (ADR-016: stay on free tiers). Revisit before opening beyond a handful of test users |

---

## Current order (2026-12-24)
1. ~~Web core experience (W1–W4)~~, 2. ~~Coder tools~~ (C-series below), 3. **iPhone hub** (~~D4, D5~~, D6),
3½. ~~**Integrations** (ADR-025)~~: done 2026-12-24 (declared hosts, key-safe service proxy, app-to-app reads with
grants, location on web and iPhone; example `examples/liquor-finder`), 4. **Sharing** (G2/G3), 5. Meds and Feedback,
6. ~~going online~~ (deployed 2026-12-24; Google sign-in built, needs your OAuth client), 7. ~~M2 (MCP)~~ (built 2026-12-24).
Added 2026-12-25: 8. **App backends** (ADR-031, `docs/backends.md`): ~~B0–B2~~ (requests from the app, built), then
live preview for servers, B3 webhooks and secrets, B4 schedules, B5 `aggregate`/`batch`, B6 data ownership.
9. ~~**Live data**~~ (ADR-032, built 2026-12-25).
Added 2026-12-26: 10. **Making apps with AI** (ADR-040): ~~walkthrough, helper, `check_build`, examples, app map, copy and paste~~ (built);
then do each path for real as a first-time user, and add pictures to the steps from that.

| # | Ticket | Acceptance |
|---|---|---|
| CT1 | Start-version tracking and conflicts (ADR-019): API 409 on a stale base with `force` to override; CLI remembers its base; `lineform pull` does a three-way merge | Pushing from a stale base is refused with a clear message; pull merges non-overlapping changes and marks overlapping ones |
| CT2 | Zip download (any version, files-only or full project) and upload (zip or folder, with a change summary and base check) in the web app page | Download → edit → upload round-trips as a new draft |
| ↳ CT1, CT2 | **Done** (2026-12-24). CLI conflict/merge verified against a local API; the browser test covers download → edit → upload | |
| CT3 | Web code editor (Monaco, VS Code's editor): explorer, tabs, create/rename/delete, ⌘P quick open, TypeScript with SDK and React types, build errors on the right lines (⌘S), work kept in the browser, merge on conflict, Save as draft | Edit a file in the browser and reach "ready to try" without leaving the page |
| ↳ CT3 | **Done** (2026-12-24). Monaco instead of CodeMirror, for the VS Code feel; loads lazily (about 1 MB gzipped) only on the editor page | |
| CT4 | Desktop app (Electron, ADR-020): linked folders, changes vs start version, push/pull with merge, history, open in editor, `.lineform/types` for autocomplete | Manage an app from a folder on disk without the CLI |
| ↳ CT4 | **Done** (2026-12-24). Electron app on `@lineform/local` (shared with the CLI); also builds source-only versions. Run from source; packaging needs a Developer ID | |
| CT5 | Local live preview (desktop app and `lineform dev`): rebuild on save, preview-env data | Saving a file updates the preview within a second |
| CT7 | Account-centric desktop app (ADR-023) and overwrite-only syncing everywhere (ADR-022) | Every account app listed; download, locate, push, get latest, and the two-choice conflict all work from the desktop app |
| ↳ CT7 | **Done** (2026-12-24). Merging removed from the CLI, web editor and desktop app | |
| CT8 | GitHub integration: connect an app to a repo; pushes to a branch become versions, Lineform versions can be committed back; GitHub is the source of truth for teams who want branches, PRs and merging | Design first (two-way sync rules, auth via a GitHub App); then build |
| CT6 | Spike: live preview in the web editor without uploading each change | Decide the approach |
| ↳ CT5, CT6 | **Done** (2026-12-24, ADR-024). Desktop: about 200 ms save-to-preview. Web editor: updates as you type (about 0.75 s) | |

| # | Ticket | Acceptance |
|---|---|---|
| W1 | Change loop: library and app show "new version ready"; draft banner with **Use this version** / **Back to live**; source-only versions build on demand | From a fresh CLI or agent deploy, the owner gets to "live" without visiting a separate page |
| W2 | Crash handling: no handshake within 10 s → "This app didn't start"; uncaught errors → notice with **Go back to the previous version** (owners) or **Reload** | A broken deployment shows the notice; rolling back from it restores the app |
| W3 | App page: versions in plain words (live, drafts, previous, didn't build), rename/icon/color, delete with confirmation | Every version action reachable from one page |
| ↳ W1–W4 | **Done** (2026-12-24). Browser test `apps/web/scripts/e2e.mjs` walks all four | |
| W4 | Data export: `GET /v1/apps/:id/export` (live source + prod documents as JSON), download from the app page | Export of an app with data round-trips as valid JSON with every document |

## M1: "Two apps run in the hub" (about 4 weeks)

The foundation apps are **Feedback** (multi-user, `collect` mode) and one **personal daily app** (private
mode). See ADR-014.

### Epic A: Foundation
| # | Ticket | Acceptance |
|---|---|---|
| A1 | Monorepo scaffold: pnpm workspaces, TS strict, lint, Vitest, CI | `pnpm test` and `pnpm build` pass in CI |
| A2 | D1 database + migrations for `data-model.md` (all tables, SQLite mapping) | Migrations apply from scratch locally and remotely; seed script creates a test account |
| A2b | Google sign-in + sessions (ADR-018): web cookie, iOS bearer via `lineform-auth://`, CLI one-time code | Sign in on web and iOS Simulator; logout revokes; expired session → 401 |
| A3 | `apps/api` skeleton: Hono on Workers, Zod validation, error shape, auth middleware for all 4 credential types | Unit tests cover each credential type, including rejection on the wrong route |
| A4 | Apps CRUD + `GET /v1/me` + PAT creation | Contract tests per `api.md` |
| A5 | App tokens + `launch` + signed bundle URLs | Token claims match `api.md`; expired or forged tokens are rejected |
| A6 | iOS: TestFlight distribution | **Blocked on Apple account.** Until then, demo on Simulator or a free-provisioned device |

### Epic B: Deploy pipeline
| # | Ticket | Acceptance |
|---|---|---|
| B1 | `templates/react` + template `CLAUDE.md` + `@lineform/template-deps` | `pnpm create` from the template runs locally |
| B2 | `packages/builder` from the S2 code, running on native esbuild (CLI) and esbuild-wasm (web shell) | Golden tests on both engines give byte-identical output; bad manifest, bad import and path traversal each fail clearly |
| B3 | Deployments API: merge over base, store source in KV, accept and validate a bundle (`ready`) or leave `source_only`, `PUT .../bundle`, `promote` | A tampered `files.json` hash, oversized file or disallowed path is rejected; promote refuses non-`ready` |
| B4 | Bundle serving `/b/*` from KV with CSP | CSP header present; bad or expired sig → 403 |

### Epic C: Data
| # | Ticket | Acceptance |
|---|---|---|
| C1 | Data access module (the only code that touches `documents`) | Unit tests prove every query is scoped by `app_id` and `env` |
| C2 | Data endpoints with the `private` and `collect` modes | Cross-app and cross-user access tests fail with 403 or 404; in `collect`, members see only their own docs and admins see all |
| C4 | Members API (add by email, list, change role, remove) | Adding an email with no account → 404; owner can't be removed |
| C3 | Query: where ops, orderBy, cursor pagination, limits, doc size cap | Property tests on pagination (no duplicates or gaps) |

### Epic D: SDK + shells
| # | Ticket | Acceptance |
|---|---|---|
| D1 | `packages/bridge` types + Zod schemas | Shared by SDK and web shell |
| D2 | `@lineform/sdk` core + `react` helpers + error reporting | Works against the dev harness and both shells |
| D3 | Web shell: login, Library, app runner (sandboxed iframe), Develop list | Both foundation apps usable in desktop Chrome and Safari, and in iOS Safari |
| D4 | iOS hub: login, Library, AppRunner, bundle cache, scheme handler, bridge | Both foundation apps launch from cache in airplane mode (read-only) |
| D5 | Return-to-hub prototype (bottom handle) + 3-webview LRU | Switching between two apps keeps each one's state |
| ↳ D4, D5 | **Done** (2026-12-24) in the Simulator: library, cached content-addressed bundles, `lineform://` scheme handler, bridge, warm spare web view, 3-app keep-alive, back-to-library handle, crash/offline notices, Keychain session. Verified with the autopilot in `apps/ios/run.sh` | |
| ↳ D6 | **Done** (2026-12-24) in the Simulator: 59 reminders scheduled for a week at the cap, lock-screen Taken writes the dose (`via: notification`); Meds app built on it. Real-device check pending | |
| D6 | Reminders capability (ADR-015): SDK `lineform.reminders`, bridge messages, native scheduler with rolling 7-day window, `doneWhen` check, notification action executing the declared `set` | Reminder fires on a device; tapping **Taken** on the lock screen writes the doc and cancels the rest of that day's reminders without opening the app; marking done in the app also cancels them; reminders keep firing after 6 days without opening the hub |
| D7 | `PUT /v1/data/:collection/:id` + `lineform.data.set` (create-or-replace with a caller-chosen id) | Setting the same id twice leaves one document |

### Epic E: CLI + the app itself
| # | Ticket | Acceptance |
|---|---|---|
| E1 | CLI: `login`, `create`, `link`, `deploy`, `promote`, `deployments`, `pull`, `members` | End-to-end script creates and deploys an app and adds a member |
| E2 | CLI `dev` harness | Template app runs locally with preview-env data |
| E3 | `examples/feedback`: submit a bug or idea (optionally naming which app), "My reports" list, admin view of all reports with status (`new`/`planned`/`fixed`/`wontfix`) | A second account submits a report and sees only its own; the owner sees it and sets the status; the submitter sees the new status |
| E4 | `examples/meds`: daily medication tracker (venlafaxine). Big "Mark taken" button with undo; today's status; calendar history with missed days; settings for medication name, dose, first reminder time, repeat interval and max reminders per day. A dose is `doses/<YYYY-MM-DD>` in local time, so it's idempotent | Used daily by the builder for 1 week before M1 sign-off; nags every interval until marked taken; no duplicate doses when marked from both the notification and the app |
| E5 | `examples/gym-tracker`: machines (name, settings), log a set, history per machine | Builds and runs; goes to its real user once A6 is unblocked |

**M1 acceptance:** sign up and `lineform create` both foundation apps, built in an external editor and deployed
with `lineform deploy` and `promote`. A second account is added to Feedback via `lineform members add`. Both apps open
from the Library on iOS (Simulator or own device until A6) and on desktop with the same data. Switching between
them keeps each one's state, neither can read the other's data, and both launch from cache offline. Meds
reminders work on iOS as in D6.

---

## M2: "Agents can build" (about 3 weeks)
| # | Ticket | Acceptance |
|---|---|---|
| F1 | OAuth 2.1 provider for MCP (DCR, authorize via shell login) | Claude.ai custom connector connects |
| F2 | MCP tools from `cli-mcp.md` | Each tool has contract tests |
| F3 | MCP docs resource + `build_app` prompt | A fresh agent builds a working app from a one-sentence ask, without reading the repo |
| F4 | Runtime errors: ingest, list in Develop, `get_runtime_errors` | An injected bug appears to the agent with a stack trace |
| F5 | Preview launches from the hub (Develop → deployment → Open preview) | Preview uses preview-env data |
| F7 | Web shell builds `source_only` deployments in the browser (ADR-017) and uploads them, or records the build log | A Claude.ai deploy becomes `ready` after opening Develop in the web shell; a build error shows up in `list_deployments` for the agent |
| F6 | Manifest change warnings | Removing a collection produces a warning shown in the MCP result |

**M2 acceptance:**
1. From the Claude app on a phone, the builder asks for a feature in the personal app. Claude deploys a preview,
   the builder tries it in the hub, Claude promotes, and existing data is intact.
2. Claude reads an open bug from Feedback (`query_data`), fixes it in the app named in the report, deploys a
   preview, and after approval promotes it. The builder marks the report `fixed`.

---

## M3: "Multi-user" (about 3–4 weeks)
| # | Ticket | Acceptance |
|---|---|---|
| G1 | `shared` and `readonly` modes (`collect` shipped in M1) | Permission matrix tests for each mode × role |
| ↳ C4, G2, G3 | **Done** (2026-12-24): members API, invite links (role, expiry, max uses, revoke), web invite page, People on the app page, hub joins from lineform://invite/… or a pasted link; Shared with you on web and iPhone | |
| G2 | Invites + accept flow (web and iOS deep link) | Invite link adds a member with the right role |
| G3 | Shared tab (iOS + web), members UI in Develop | Employee sees only the apps shared with them |
| G4 | Orgs: create, members, org-owned apps, transfer app to org | A company owns the quote tool independently of who built it |
| G5 | Port the quote tool (same `collect` shape as Feedback) | Employees submit quotes; owner sees all; employees see only their own |
| G6 | Feedback is installed by default for every new account | New signup sees Feedback in Shared |

**M3 acceptance:** the quote tool runs for the company with several employee accounts, using `collect`
semantics, on iOS and web.

---

## M4: "Ready for strangers"
Apple account required. Quotas and rate limits enforced and shown · export · account deletion · Sign in with
Apple · report/block on shared apps + contact info (Guideline 1.2) · in-hub app index/metadata (4.7) ·
privacy nutrition labels · onboarding · App Store submission.

## Later
Purchased domain → per-app subdomains (ADR-008) · file uploads (R2 on the paid plan; photos shrunk on the device before upload, files follow their collection's access rules; plan to be written, discussed 2026-12-25) together with content safety for shared apps (report, block, removal; Apple Guideline 1.2, also in M4), which photos make pressing · push notifications · haptics and camera bridge
capabilities · offline writes (ADR-010) · local data storage: an option for an app's data to live on the person's own device instead of (or before) Lineform's servers (asked for 2026-12-25; related to ADR-010) · server code for apps (webhooks, scheduled jobs; being designed 2026-12-25, moving up) and per-person account links (OAuth) beyond ADR-025 · built-in conversational builder ·
code viewer · Git sync · Android shell.

Open hub questions (to revisit):
- Favorites (the apps you pick for the hold-to-switch dial in an app): maybe hide the feature entirely when you have
  fewer than about 5 apps, since recents already cover it. Decide once the library overhaul (Favorites row, app
  settings, tappable corner icon) is built.
