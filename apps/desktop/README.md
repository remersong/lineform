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
- **Ask Claude Code / Ask Codex:** write what you want, and the folder opens in the Claude app (`claude://code/new?folder=…&q=…`) or the ChatGPT app
  (`codex://new?path=…&prompt=…`) with that written; you press send. The buttons show for the apps on this Mac. It adds `CLAUDE.md` to the folder if it's missing.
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

## The installed app (ADR-043)
`/download/mac` gives one line for Terminal, which runs `/mac.sh` (`apps/api/src/mac-install.ts`).
- `scripts/pack.mjs` runs with the web shell's build and writes `apps/web/public/desktop.json` and `desktop/`: the app for each
  kind of Mac (this folder's `dist`, the template, esbuild and the builder's snapshot), so every deploy carries the matching app.
- `shell/` is all that's inside `Lineform.app` besides Electron. It opens the newest version from
  `~/Library/Application Support/Lineform/versions`, or the one before it if that can't start, and checks the site for a newer one
  every four hours. The window offers **Restart to update**. A new Electron needs the installer again, and the window says so.
- Anything the main process reads at run time has to be in the pack: the installed app has no repo and no pnpm.
- To test it, install from a local server into a scratch folder with `LINEFORM_APPLICATIONS`, `LINEFORM_DESKTOP_HOME` and
  `LINEFORM_NO_OPEN=1` set, then run `LINEFORM_DESKTOP_APP=<that Lineform.app> node scripts/e2e.mjs <server>`.

## Not yet
- An ordinary download (`.dmg`): it needs an Apple Developer ID, or macOS blocks it.
- Windows and Linux.
- Pushes are labelled "from the CLI" (they use the same kind of token); a "desktop" label needs a schema migration.
