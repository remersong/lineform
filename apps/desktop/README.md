# @euclid/desktop

The desktop app for people who code (ADR-020): manage Euclid apps from folders on your Mac, GitHub-Desktop style.

- **Apps on this Mac:** link existing folders, or create a new app folder from the template.
- **Where you stand:** the version your folder started from, what's live, and a banner when the app has newer
  versions (from the web editor, Claude or another machine).
- **Changes:** added, modified and deleted files compared with your folder's version, updated as you save in any editor.
- **Push as new version** (optionally straight to live). If the app moved on, you choose **Pull and merge** or
  **Replace it with my version** (ADR-019).
- **Versions:** try one (opens the web shell), make one live, pull one into your folder, or build one that arrived
  as source only (Claude's deploys).
- **Open in editor** (VS Code's `code` command if installed, otherwise Finder). Linked folders get the SDK's type
  definitions in `.euclid/types` and a working `tsconfig.json`, so autocomplete works anywhere on disk (ADR-021).

Shares sign-in and folder links with the CLI: same `~/.config/euclid/config.json` and `.euclid/project.json`.

## Run
```sh
cd apps/api && pnpm dev                      # the local API (DEV_AUTH=1), in one terminal
pnpm --filter @euclid/desktop start          # builds dist/ and opens the app
```

## Test
`node scripts/e2e.mjs` (after `pnpm build`, with the API running) drives the real app with Playwright through sign-in,
a new app, pushes, a change made elsewhere, a refused push, pull and merge, and building a source-only version.

## Not yet
- A packaged `.app`/`.dmg` (needs an Apple Developer ID to avoid Gatekeeper warnings when shared). Run from source.
- Live local preview (CT5).
- Pushes are labelled "from the CLI" (they use the same kind of token); a "desktop" label needs a schema migration.
