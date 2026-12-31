# Roadmap

What's built is described in the other documents. How it got here, with the old ticket numbers (M0 to M4, W, D, G…), is in
`docs/old/roadmap-2026-12.md`. Infrastructure stays at $5 a month (ADR-031).

## Current order
1. **The iPhone app on TestFlight.** First for the team, which Apple doesn't review: upload a signed Team build
   (`docs/ios.md`, TestFlight).
2. **Guests** (ADR-047): links that open an app without an account. Built: links, codes, the app's own way in, `see`, `add` and `change`.
   Next: a visitor's own data kept in their browser, and signing in to keep it, for links on a blog.
3. **Starter apps** (ADR-050). Built: new accounts start with four demo apps. Next: getting one back after deleting it, for people who already
   have an account too.
4. **App Review.** The checklist is `docs/app-store.md`. Ask Apple its questions first, since the answers could change the design. Sign in with
   Apple and a support contact come before anyone outside the team can test.
5. **Making apps with AI** (ADR-040, built). Follow each path as a first-time user with someone new, and fix what stops them. Ideas:
   pick a look, three questions instead of a blank box, fewer permission prompts.
6. **App data and backends** (`docs/backends.md`): what happens to your items when you leave an app (the rest of B6).
7. **A domain,** after approval. `docs/renaming.md` says what moving takes. Then each app can have its own subdomain (ADR-008).

## To do later
The list of features we want. Add new ones here. Don't build these early.
- Making an app by hand, as a choice in New app next to the AIs, with its own walkthrough like theirs (`/start`): one thing to do per step, each
  ticked off when it worked. Today New app is about making one with an AI
- A desktop app for Windows. The Mac app is Electron, so most of it carries over; it needs its own installer and updates (ADR-043)
- For companies, on top of ADR-053: workspaces the company owns, joining only with a company address, its own sign-in (SSO), a data processing
  agreement, and an outside security review
- Results from an app's server that update by themselves, the way `useQuery` does. Today an app refetches with `useLive`
- Sharing set per collection, like household chores beside a street-wide feed. It makes every sharing rule harder to follow, so wait for a
  real app that needs it
- GitHub integrations: connecting an app to a repo, so versions and working together go through Git (ADR-022)
- Files and photos bigger than a picture, with the safety checks photos need in shared apps
- Push notifications
- Organizations that own apps
- Writing while offline (ADR-010), and apps that keep their data on the person's own device
- Personal account links to other services (OAuth), beyond ADR-025
- Android

## Open questions
- Favorites, the apps in the hold-to-switch dial: hide the feature for people with fewer than about 5 apps, since recents cover it?
- What Lineform costs, and what the free limits are
