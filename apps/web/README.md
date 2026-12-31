# @lineform/web

The web shell: sign in, the app library, running apps in sandboxed iframes (the shell side of the bridge), and
Develop (deployments, previews, make live, in-browser builds of source-only deployments). The API Worker serves
`dist/` as static assets on the same origin (`apps/api/wrangler.jsonc`).

## Run locally
```sh
pnpm --filter @lineform/web build        # or `dev` to rebuild on change
cd apps/api && pnpm dev                # http://localhost:8787 serves the shell and the API
```
Sign in with any email (dev login).

## Browser smoke test
With the API running: `node scripts/e2e.mjs`. It signs in, creates an app with a source-only deployment, lets
Develop build it in the browser, makes it live, opens it and saves data through the SDK. Screenshots go to
`e2e-shots/`.

`node scripts/e2e-guests.mjs` does the same for guests (ADR-047), with `examples/restock`: a link with a code, a PIN for each cleaner, and shutting them out.

## Code editor
`/apps/:id/code` (optionally `?version=N`): Monaco with an explorer, tabs, ⌘P quick open and a Problems panel. ⌘S keeps the
work in this browser and checks the build; **Save as draft** builds, uploads and creates a version (merging if someone
saved a newer one meanwhile). Autocomplete types come from `public/editor/types.json`, generated at build time by
`scripts/make-editor-types.mjs` (the SDK, its bridge types, React). Other allowed packages type as `any`. **Preview** opens a live preview that rebuilds about half a second after you stop
typing (a self-contained page in a sandboxed iframe, using a dev session: test data and the editor's lineform.json).
While it's open, Problems follow its builds.

## The front page and the demo
Anyone can open these, signed in or not (`src/App.tsx`): the landing page (`/`, or `/landing` when signed in), `/demo` and `/developers`.
Their recordings come from `demos/` at the repo's root. `scripts/copy-films.mjs` copies the ones that are used to `public/films/` at
build time, and the API serves them (`apps/api/src/films.ts`), because Safari needs videos in pieces. To show another film, add it to that
script. Nothing on these pages is a drawing of the product: film it instead. If a film is recorded again, check the seconds given for it in `src/pages/Demo.tsx` and `Landing.tsx`.

## Look and layout
A website, kin to the iPhone hub but not a copy: Onest, the brand color (`--brand` in `src/index.css`, trying blue) as
an accent on neutral surfaces (light and dark), and the logo (`public/logo.svg`). The name people see is `NAME` in
`src/brand.ts`. `src/shell.tsx` is the frame: a slim left nav on the page's own background (search with ⌘K, **Home**,
**Apps**, **Requests**, recently opened apps, New app, Account) beside the page on a soft panel; on phones it folds
into a bar at the top. It also loads what every page shares (apps, their cards, versions, errors, people, open
requests) and hosts the ⌘K palette (`src/palette.tsx`). Apps open full-window, like a native app, never inside the
site.

- **Home** (`/`, `src/pages/Home.tsx`): your most recently opened apps as their live cards (ADR-029, `src/cards.tsx`
  scales them to fill the columns), then Ideas (your own private list, `/v1/ideas`), Requests, Activity (versions to
  try, What's new notes, errors, people joining) and People. A panel with nothing real in it doesn't show.
- **Apps** (`/apps`): the full library, every app once as its card: yours, then shared with you ("From Alex"). Find by
  name, sort by recent or name. Admins get a corner button to the app page.
- **Requests** (`/requests`; `/studio` is its old address): ask for a change in any app, open requests (Done, Dismiss,
  Withdraw), and recently done ones. Versions to try (`/drafts`) and problems (`/problems`) link from Activity and ⌘K.
- **Guests** (`/g/:token`, `src/pages/Guest.tsx`): an app opened from a link, without an account. It never looks at who's signed in. The links are made on the
  app's page (`src/pages/GuestLinks.tsx`).
- **Docs** (`/docs/:page`, `src/pages/Docs.tsx`): guides for making apps (getting started, files, data, people,
  other sites and services, cards, reminders) and the UI kit, where every component runs live: `src/docs/kit-demo.ts`
  is a small app the page builds once in the browser (the editor's live-preview build) and shows in phone frames.
- **New app** (`src/pages/NewApp.tsx`, from the nav or ⌘K): with Claude (the connector URL), or download the template
  (`/v1/template`, with its CLAUDE.md), change it on your computer and upload the folder or zip. The upload becomes
  version 1, a draft the app page builds and makes live.

Designed icons are drawn by `src/icon.tsx` (ADR-030, the same drawing as the hub's `Icons.swift`). The runner and the
code editor are full-window. Fonts and glyph data are copied into `public/hub/` at build time.

## Notes
- App iframes use `sandbox="allow-scripts allow-forms"` (opaque origin): no access to the shell, its cookie or
  other apps. Their module scripts load via CORS, which is why bundle responses send `Access-Control-Allow-Origin: *`.
- In-browser builds run in a Web Worker (`src/build/worker.ts`), which installs the zero-delay timer shim
  esbuild-wasm needs without touching the UI thread.
