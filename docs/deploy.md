# Deploying

Everything runs on the Cloudflare free plan (ADR-016): one Worker serves the API and the web shell.

## Production (`euclid` Worker, until the address moves: `docs/renaming.md`, step 4)
- URL: `https://euclid.remersong.workers.dev` (the account's workers.dev subdomain is set in the Cloudflare dashboard,
  Workers & Pages → Account details; renaming it changes every Worker's address and the Google redirect URI).
- Google OAuth client: project "Euclid" in Google Cloud, consent screen in Testing (add testers under Audience →
  Test users). The downloaded client JSON lives outside the repo at `~/.config/lineform/google-oauth-client.json`.
- D1 `euclid` and KV `FILES` (ids in `apps/api/wrangler.jsonc`, `env.production`).
- Secrets: `APP_TOKEN_SECRET`, `SECRETS_KEY` (random 32-byte hex, set once; rotating `SECRETS_KEY` loses stored service
  keys, rotating `APP_TOKEN_SECRET` signs everyone out of running apps), `GOOGLE_CLIENT_SECRET`.
- Vars: `DEV_AUTH = "0"` (never 1 in production), `GOOGLE_CLIENT_ID`.

```sh
pnpm --filter @lineform/web build                                   # the shell (also refreshes the builder assets)
cd apps/api
npx wrangler d1 migrations apply DB --env production --remote     # new migrations first
npx wrangler deploy --env production
```

## Google sign-in (one-time setup)
1. Google Cloud console → APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
2. Authorized redirect URI: `https://<production URL>/v1/auth/google/callback`.
3. Put the client ID in `env.production.vars.GOOGLE_CLIENT_ID`, then
   `npx wrangler secret put GOOGLE_CLIENT_SECRET --env production`, and deploy.
4. While the OAuth consent screen is in "Testing", only listed test users can sign in (up to 100), which suits a few
   testers; publishing it needs Google's review only if you ask for more than email and profile.

## Who handles reports
Reports from every app also go to Lineform's moderators, on the web's Requests page. Set who they are, by account email,
separated by commas: `npx wrangler secret put MODERATORS --env production`. Locally, `MODERATORS=` in `.dev.vars`.
Until it's set, reports still reach each app's owner and admins, but nobody sees the ones about those people.

## Local
`cd apps/api && npx wrangler dev` (add `--ip 0.0.0.0` for the phone) uses local D1/KV and `.dev.vars`
(`DEV_AUTH=1`). Local and production data are separate.
