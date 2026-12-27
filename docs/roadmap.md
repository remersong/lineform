# Roadmap

What's built is described in the other documents. How it got here, with the old ticket numbers (M0 to M4, W, D, G…), is in
`docs/old/roadmap-2026-12.md`. Infrastructure stays at $5 a month (ADR-031).

## Current order
1. **The iPhone app on TestFlight.** First for the team, which Apple doesn't review: use the live site by default, take the local
   network settings out of the release build, add a privacy manifest, upload a signed build. It needs an Apple Developer membership.
2. **App Review.** The checklist is `docs/app-store.md`. Ask Apple its questions first, since the answers could change the design. Sign in with
   Apple, a privacy policy and a support contact come before anyone outside the team can test.
3. **Making apps with AI** (ADR-040, built). Follow each path as a first-time user with someone new, and fix what stops them. Ideas:
   pick a look, three questions instead of a blank box, fewer permission prompts.
4. **App backends** (`docs/backends.md`): live preview for servers, webhooks and secrets (B3), schedules (B4), `aggregate` and `batch` (B5),
   data ownership (B6), and showing server logs.
5. **A domain,** after approval. `docs/renaming.md` says what moving takes. Then each app can have its own subdomain (ADR-008).

## Later
Don't build these early.
- Files and photos bigger than a picture, with the safety checks photos need in shared apps
- Push notifications
- Organizations that own apps
- Writing while offline (ADR-010), and apps that keep their data on the person's own device
- Connecting an app to a GitHub repo
- Personal account links to other services (OAuth), beyond ADR-025
- Android

## Open questions
- Favorites, the apps in the hold-to-switch dial: hide the feature for people with fewer than about 5 apps, since recents cover it?
- What Lineform costs, and what the free limits are
