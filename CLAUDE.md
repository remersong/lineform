# CLAUDE.md

Instructions for agents working on the Lineform platform itself. For building an app *with* Lineform, the guide is
`templates/react/CLAUDE.md`.

## Read first
- `docs/architecture.md` for how the pieces fit.
- `docs/decisions.md` before changing anything listed there. If a change contradicts an accepted decision,
  stop and ask, or add a new ADR that supersedes it.
- `docs/roadmap.md` for what is in scope right now ("Current order"). Do not build features from later milestones
  early.
- The README of the app you're changing (`apps/*/README.md`) for its layout, run options and end-to-end test.

## Repo layout (pnpm monorepo)
```
apps/api            Hono API on Cloudflare Workers: REST, MCP endpoint, bundle serving; also serves the web shell
apps/web            web shell (React, Vite, Tailwind): library, app runner, app pages, code editor, in-browser builds
apps/desktop        Electron app for coders: account apps synced to folders, live preview (on @lineform/local)
apps/ios            SwiftUI hub

packages/contracts  Zod schemas shared by API, builder and shells: manifest, bundle, source files, card, icon
packages/bridge     bridge message types shared by sdk and web shell, mirrored by hand in the iOS hub
packages/sdk        @lineform/sdk, the API that apps import
packages/ui         @lineform/ui, native-feeling components for apps (ADR-026)
packages/card       @lineform/card, the pieces an app's library card is made of (ADR-029)
packages/server     @lineform/server, what an app's backend (server/index.ts) imports (ADR-031)
packages/runtime    React, the SDK and the kit built once and shared by all apps (ADR-028)
packages/builder    source → bundle; runs in the CLI, desktop app and web shell, never on the server (ADR-017)
packages/glyphs     Lucide icons as SVG path data, for the iOS hub to draw natively (ADR-030)
packages/shell-kit  the shell side of the bridge and live-preview packing, shared by web shell and desktop app
packages/local      folder operations (status, push, get latest, create), shared by CLI and desktop app
packages/cli        `lineform` CLI, and the `lineform.mjs` helper AI tools download (docs/cli-mcp.md), over @lineform/local

plugins/claude      the Claude Code plugin: a skill with the helper beside it, served from our site (ADR-058)
plugins/openai      the listing for ChatGPT and Codex's plugin directory, around our MCP server (docs/plugin.md)
templates/react     the only supported app template
templates/examples  small complete apps that go into the guide AI tools read (ADR-040)
examples/           real apps built on the platform; use them to check platform changes. Its README says what each one is for
demos/              recordings of the real thing, for the landing page and /demo, and the scripts that make them
docs/               product, architecture, contracts, decisions, roadmap, deploying, logo; docs/old is history, don't build from it
```

## Commands
From the repo root, unless a `cd` is shown. Node version is in `.nvmrc`.
```sh
pnpm install
pnpm typecheck && pnpm test                  # what CI runs, plus the two checks below
pnpm --filter @lineform/api test               # one package

pnpm --filter @lineform/web build              # the web shell, which the API serves from apps/web/dist
cd apps/api && pnpm db:migrate:local         # after adding or pulling a migration
cd apps/api && pnpm dev                      # API and web shell on http://localhost:8787
pnpm --filter @lineform/desktop start          # desktop app (needs the API running)
cd apps/ios && ./run.sh                      # hub in the Simulator (needs the API running)
```
First run: `cp apps/api/.dev.vars.example apps/api/.dev.vars` turns on dev sign-in, so any email works.
Deploying to production is in `docs/deploy.md`. Only do it when asked.

## When you change X, also do Y
| Change | Also |
|---|---|
| HTTP API | `docs/api.md`, in the same change |
| SDK, manifest or bridge messages | `docs/sdk.md`, in the same change. Bridge messages also need the Swift side in `apps/ios/Sources` |
| CLI commands or MCP tools | `docs/cli-mcp.md` |
| Database schema | A new numbered file in `apps/api/migrations` (never edit an applied one), and `docs/data-model.md` |
| Anything in `templates` | `node apps/api/scripts/make-template.mjs`, and commit `apps/api/src/generated`. CI fails if it's stale |
| What apps can do (SDK, kit, cards, manifest) | `templates/react/CLAUDE.md`, or agents building apps won't know about it. Copy it over `examples/*/CLAUDE.md`, which are identical |
| The helper's commands (`packages/cli/src/lineform.ts`) | `ROUTINE` there, and `plugins/claude/skills/app/SKILL.md`, whose `allowed-tools` must match its commands |
| Runtime modules | Keep `packages/runtime/scripts/build.mjs` and `packages/builder/src/config.ts` in sync |
| Dependencies | `node scripts/licenses.mjs check` (CI runs it), then `node scripts/licenses.mjs notices`. Permissive licenses only (ADR-027). Exact versions for libraries bundled into apps |

Never edit generated output by hand: `apps/api/src/generated`, `THIRD_PARTY_NOTICES.md`, any `dist/`, or
`*.xcodeproj` (run `xcodegen generate` in `apps/ios`).

## Conventions
- **Almost free infrastructure:** Cloudflare Workers Paid, $5 a month (ADR-031), and nothing else. Don't add a paid service, or one
  that needs billing enabled, without asking.
- TypeScript strict everywhere. Zod for every external input (HTTP bodies, bridge messages, manifests).
- The bridge protocol and the HTTP API are contracts. Apps and hubs already installed depend on them.
- Every data query in `apps/api` must be scoped by `app_id` and `env` from the verified token, never from the
  request body. See `docs/security.md`.
- Deployments are immutable. Never mutate a deployment row or its stored files after it reaches `ready`.
- Syncing is overwrite-only (ADR-022). Don't add merging.
- Keep the SDK surface small. Adding an SDK method needs a reason tied to a real app.

## The name
**Lineform**, everywhere: screens, docs, code, packages, files. It may change again, so the web shell takes the name people see from
`apps/web/src/brand.ts` and the iPhone app from `Brand.name`, and it stays out of database columns, token claims and bridge message
types. What a rename touches, and what can't change any more, is in `docs/renaming.md`.
