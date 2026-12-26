# @lineform/desktop

The desktop app for people who code (ADR-020, ADR-023): your account's apps, synced to folders on your Mac, GitHub-Desktop
style, without branches or merging (ADR-022).

- **Your apps:** every app on your account you can change, grouped into **On this Mac** and **Not on this Mac**, each
  with its sync state ("2 changes to push", "Version 5 available", "Up to date").
- **Getting an app onto this Mac:** **Download to this Mac…** (pick where; the folder is created with the newest
  version) or **I already have it: choose folder…** (differences from the newest version show up as changes). **+**
  makes a new app on the account with a folder from the template.
- **Syncing is overwriting, one way or the other:**
  - Changed files here → **Push as new version** (optionally straight to live).
  - A newer version elsewhere and no changes here → **Get version N** (replaces the folder's files).
  - Both → **Upload mine** (your files become the newest version) or **Discard mine and get version N** (after a
    confirmation listing what you'd lose). Nothing is merged; every version stays in the history.
- **Versions:** try one (opens the web shell), make one live, get one into your folder, or build one that arrived as
  source only (Claude's deploys).
- **Live preview:** the app from your folder in a phone-sized (or full-width) frame, rebuilt on every save (about
  200 ms), with test data and your local lineform.json, so even unpushed collections work. A broken save shows the
  errors over the last version that built.
- Stays current on its own: file changes (watched), switching back to the app, and every 30 seconds.
- **Open in editor** (VS Code's `code` command if installed, otherwise Finder). Linked folders get the SDK's type
  definitions in `.lineform/types` and a working `tsconfig.json`, so autocomplete works anywhere on disk (ADR-021).

Shares sign-in and folder links with the CLI: same `~/.config/lineform/config.json` and `.lineform/project.json`.

## Run
```sh
cd apps/api && pnpm dev                      # the local API (DEV_AUTH=1), in one terminal
pnpm --filter @lineform/desktop start          # builds dist/ and opens the app
```

## Test
`node scripts/e2e.mjs` (after `pnpm build`, with the API running) drives the real app, hidden, with Playwright: a new
app, pushes, getting a newer version, both sides changed with each choice, downloading an app, and choosing an existing
folder.

## Not yet
- A packaged `.app`/`.dmg` (needs an Apple Developer ID to avoid Gatekeeper warnings when shared). Run from source.
- Pushes are labelled "from the CLI" (they use the same kind of token); a "desktop" label needs a schema migration.
