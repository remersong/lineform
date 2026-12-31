# Deploying

Everything runs on Cloudflare Workers Paid, $5 a month (ADR-031): one Worker serves the API and the web shell.

## Production (`lineform` Worker)
- URL: `https://lineform.remersong.workers.dev` (the account's workers.dev subdomain is set in the Cloudflare dashboard,
  Workers & Pages → Account details; renaming it changes every Worker's address and the Google redirect URI).
- Google OAuth client: in Google Cloud, consent screen published (since December 2026), so anyone with a Google
  account can sign in. The downloaded client JSON lives outside the repo at `~/.config/lineform/google-oauth-client.json`.
- D1 and KV `FILES` (ids in `apps/api/wrangler.jsonc`, `env.production`).
- Secrets: `APP_TOKEN_SECRET`, `SECRETS_KEY` (random 32-byte hex, set once; rotating `SECRETS_KEY` loses stored service
  keys, rotating `APP_TOKEN_SECRET` signs everyone out of running apps), `GOOGLE_CLIENT_SECRET`.
- Vars: `DEV_AUTH = "0"` (never 1 in production), `GOOGLE_CLIENT_ID`.

```sh
pnpm --filter @lineform/web build                                   # the shell (also refreshes the builder assets)
cd apps/api
npx wrangler d1 migrations apply DB --env production --remote     # new migrations first
npx wrangler deploy --env production
```

The build also packs the Mac app (`apps/desktop/scripts/pack.mjs`), so installed copies update after a deploy. It fetches esbuild
for Intel Macs from npm the first time, and has to run on a Mac or Linux with `tar`.

## Google sign-in (one-time setup)
1. Google Cloud console → APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
2. Authorized redirect URI: `https://<production URL>/v1/auth/google/callback`.
3. Put the client ID in `env.production.vars.GOOGLE_CLIENT_ID`, then
   `npx wrangler secret put GOOGLE_CLIENT_SECRET --env production`, and deploy.
4. The consent screen is published, so anyone can sign in. Asking Google for more than email and profile would need its review. A new
   client starts in "Testing", where only listed people can sign in, until you press Publish app under Audience.

## Demo apps for new accounts (ADR-050)
After changing Good Dog, Window Seat, Pedalboard or Freezer in `examples/`, or the SDK or kit they're built with, and wanting new accounts to get it:
1. `node apps/api/scripts/starters.mjs production`. It stores the files and rewrites `apps/api/src/generated/starters.ts`.
2. Commit that file and deploy. Always in this order, or new accounts get apps that don't open.

Never delete `bundle:starter-…` or `src:starter-…` from `FILES`: accounts made earlier run on them. To try it locally: `starters.mjs local`, then
`npx wrangler dev --var STARTERS:1` and a new email.

## App Review's sign-in
Apple's reviewers sign in on the iPhone with a password, to an account of their own: `app-review@lineform.invalid` (ADR-048).
1. Make a password of 16 characters or more, and `npx wrangler secret put REVIEW_PASSWORD --env production`.
2. Put both in App Store Connect: TestFlight → Test Information, and App Review Information for a release. In the notes, say to tap
   **App Review sign-in** on the first screen.
3. The account has the demo apps, like any new one. If a reviewer deletes it, signing in again makes a new one with fresh copies.

To turn it off: `npx wrangler secret delete REVIEW_PASSWORD --env production`. Anyone signed in stays signed in.

## Who handles reports
Reports from every app also go to Lineform's moderators, on the web's Requests page. Set who they are, by account email,
separated by commas: `npx wrangler secret put MODERATORS --env production`. Locally, `MODERATORS=` in `.dev.vars`.
Until it's set, reports still reach each app's owner and admins, but nobody sees the ones about those people.

## Local
`cd apps/api && npx wrangler dev` (add `--ip 0.0.0.0` for the phone) uses local D1/KV and `.dev.vars`
(`DEV_AUTH=1`). Local and production data are separate.
