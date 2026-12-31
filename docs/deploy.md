# Deploying

Everything runs on Cloudflare Workers Paid, $5 a month (ADR-031): one Worker serves the API and the web shell.

## Production (`lineform` Worker)
- URL: `https://lineform.remersong.workers.dev` (the account's workers.dev subdomain is set in the Cloudflare dashboard,
  Workers & Pages → Account details; renaming it changes every Worker's address and the Google redirect URI).
- Google OAuth client: in Google Cloud, consent screen in Testing (add testers under Audience →
  Test users). The downloaded client JSON lives outside the repo at `~/.config/lineform/google-oauth-client.json`.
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
4. While the OAuth consent screen is in "Testing", only listed test users can sign in (up to 100), which suits a few
   testers; publishing it needs Google's review only if you ask for more than email and profile.

## App Review's sign-in
Apple's reviewers sign in on the iPhone with a password, to an account of their own: `app-review@lineform.invalid` (ADR-048).
1. Make a password of 16 characters or more, and `npx wrangler secret put REVIEW_PASSWORD --env production`.
2. Put both in App Store Connect: TestFlight → Test Information, and App Review Information for a release. In the notes, say to tap
   **App Review sign-in** on the first screen.
3. Sign in with it yourself and add some apps, so there's something to open. If a reviewer tries deleting the account, that empties it: check
   before each review.

To turn it off: `npx wrangler secret delete REVIEW_PASSWORD --env production`. Anyone signed in stays signed in.

## Who handles reports
Reports from every app also go to Lineform's moderators, on the web's Requests page. Set who they are, by account email,
separated by commas: `npx wrangler secret put MODERATORS --env production`. Locally, `MODERATORS=` in `.dev.vars`.
Until it's set, reports still reach each app's owner and admins, but nobody sees the ones about those people.

## Local
`cd apps/api && npx wrangler dev` (add `--ip 0.0.0.0` for the phone) uses local D1/KV and `.dev.vars`
(`DEV_AUTH=1`). Local and production data are separate.
