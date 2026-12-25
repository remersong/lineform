# @euclid/web

The web shell: sign in, the app library, running apps in sandboxed iframes (the shell side of the bridge), and
Develop (deployments, previews, make live, in-browser builds of source-only deployments). The API Worker serves
`dist/` as static assets on the same origin (`apps/api/wrangler.jsonc`).

## Run locally
```sh
pnpm --filter @euclid/web build        # or `dev` to rebuild on change
cd apps/api && pnpm dev                # http://localhost:8787 serves the shell and the API
```
Sign in with any email (dev login).

## Browser smoke test
With the API running: `node scripts/e2e.mjs`. It signs in, creates an app with a source-only deployment, lets
Develop build it in the browser, makes it live, opens it and saves data through the SDK. Screenshots go to
`e2e-shots/`.

## Code editor
`/apps/:id/code` (optionally `?version=N`): Monaco with an explorer, tabs, ⌘P quick open and a Problems panel. ⌘S keeps the
work in this browser and checks the build; **Save as draft** builds, uploads and creates a version (merging if someone
saved a newer one meanwhile). Autocomplete types come from `public/editor/types.json`, generated at build time by
`scripts/make-editor-types.mjs` (the SDK, its bridge types, React). Other allowed packages type as `any`. **Preview** opens a live preview that rebuilds about half a second after you stop
typing (a self-contained page in a sandboxed iframe, using a dev session: test data and the editor's euclid.json).
While it's open, Problems follow its builds.

## Look and layout
A website, kin to the iPhone hub but not a copy: Onest, the brand color (`--brand` in `src/index.css`, trying blue) as
an accent on neutral surfaces (light and dark), and the Euclid tile. `src/shell.tsx` is the frame: a slim bar with the
**Library** (using apps) and the **Studio** (making them; everyone has it), search, and Account. It also loads what
every page shares (apps, versions, errors, open requests) and hosts the ⌘K palette (`src/palette.tsx`).

- **Library** (`/`, `src/pages/Library.tsx`): every app once. A list on the left (big icons, and the maker's note
  "New: …" when there is one); the selected app's home on the right: Open, its live card (ADR-029) large, what's new,
  what it connects to, and its requests (anyone in the app can ask for a change). It opens on the app used last. On
  phones the list opens apps directly. What's new can be turned off in Account.
- **Studio** (`/studio`): requests people made (Done, Dismiss, Copy for Claude), versions to try (`/drafts`),
  problems (`/problems`), the apps you make, and how to make a new one.

Designed icons are drawn by `src/icon.tsx` (ADR-030, the same drawing as the hub's `Icons.swift`). The runner and the
code editor are full-window. Fonts and glyph data are copied into `public/hub/` at build time.

## Notes
- App iframes use `sandbox="allow-scripts allow-forms"` (opaque origin): no access to the shell, its cookie or
  other apps. Their module scripts load via CORS, which is why bundle responses send `Access-Control-Allow-Origin: *`.
- In-browser builds run in a Web Worker (`src/build/worker.ts`), which installs the zero-delay timer shim
  esbuild-wasm needs without touching the UI thread.
