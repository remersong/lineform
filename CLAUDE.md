# CLAUDE.md

Instructions for agents working on the Euclid platform itself (not on apps built *with* Euclid).

## Read first
- `docs/architecture.md` for how the pieces fit.
- `docs/decisions.md` before changing anything listed there. If a change contradicts an accepted decision,
  stop and ask, or add a new ADR that supersedes it.
- `docs/roadmap.md` for what is in scope right now. Do not build features from later milestones early.

## Repo layout (pnpm monorepo, planned)
```
apps/api          Hono API on Cloudflare Workers: REST, MCP endpoint, bundle serving
apps/web          desktop/web shell (React + Vite + TS + Tailwind)
apps/desktop      Electron app for coders: linked folders, push/pull with merge (on @euclid/local)
apps/ios          SwiftUI hub (Xcode project)
packages/builder  source → bundle (from spike S2); runs in the CLI and the web shell, never on the server
packages/sdk      @euclid/sdk — the API that mini apps import
packages/bridge   bridge message types shared by sdk, web shell and (mirrored by hand) iOS
packages/shell-kit the shell side of the bridge and live-preview page packing, shared by the web shell and desktop app
packages/local    local folder operations (status, push, pull, merge, create) shared by the CLI and desktop app
packages/cli      `euclid` CLI (argument parsing and printing over @euclid/local)
templates/react   the only supported app template
examples/feedback, examples/meds, examples/gym-tracker
spikes/           M0 throwaway experiments; each has a README with its question and results
docs/
```
Spike iOS projects are generated: run `xcodegen generate` in the spike's `ios/` folder (`*.xcodeproj` is
git-ignored).

## Conventions
- **$0 infrastructure** (ADR-016): Cloudflare free plan only. Don't add a paid service or one that needs billing
  enabled without asking.
- TypeScript strict everywhere. Zod for every external input (HTTP bodies, bridge messages, manifests).
- The bridge protocol and the HTTP API are contracts. Changing them means updating `docs/sdk.md` /
  `docs/api.md` in the same change.
- Every data query in `apps/api` must be scoped by `app_id` and `env` from the verified token, never from the
  request body. See `docs/security.md`.
- Deployments are immutable. Never mutate a deployment row or its stored files after it reaches `ready`.
- Keep the SDK surface small. Adding an SDK method needs a reason tied to a real app.

## Renaming
"Euclid" is temporary. Keep the name confined to: the `@euclid/*` package scope, the `euclid` CLI binary, the
`euclid://` URL scheme, the `EUCLID_*` env var prefix, and display strings. Do not bake it into database
column names, token claim names, or bridge message types.
