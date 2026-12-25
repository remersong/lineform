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
A website, kin to the iPhone hub but not a copy: Onest, the brand color (`--brand` in `src/index.css`) as an accent
for what's live, waiting or primary, on neutral surfaces (white and a cool off-white; light and dark), and the
Euclid tile. `src/shell.tsx` is the frame: a slim top bar (Desk, Drafts, Problems, New app, Account) and the data
every page shares (apps, their versions, their recorded errors).

The home page is the **Desk** (`src/pages/Library.tsx`): each app's live card (ADR-029) with its icon in the corner
notch, on a dotted surface, where you put it. Drag a card to move it (it snaps to the dots); groups are labeled areas
you add, rename (double-click), move (drag the label, with what's inside) and resize (drag the corner). Drafts and
problems wait in a tray. The **List** view shows the same apps as a table. The arrangement is kept in this browser
(per account). `/drafts` and `/problems` list those across apps. Designed icons are drawn by `src/icon.tsx` (ADR-030,
the same drawing as the hub's `Icons.swift`). The runner and the code editor are full-window. Fonts and glyph data are
copied into `public/hub/` at build time.

## Notes
- App iframes use `sandbox="allow-scripts allow-forms"` (opaque origin): no access to the shell, its cookie or
  other apps. Their module scripts load via CORS, which is why bundle responses send `Access-Control-Allow-Origin: *`.
- In-browser builds run in a Web Worker (`src/build/worker.ts`), which installs the zero-delay timer shim
  esbuild-wasm needs without touching the UI thread.
