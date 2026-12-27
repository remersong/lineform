# Spike S3: Claude connects over MCP

Throwaway code. Question: can Claude (including the iOS app) use a remote MCP connector with OAuth to deploy
app source to Lineform? See `docs/roadmap.md` (M0) and `docs/cli-mcp.md`.

## What's here
- `src/index.ts` is one Worker. `@cloudflare/workers-oauth-provider` handles discovery, dynamic client
  registration, Client ID Metadata Documents, PKCE and tokens. `agents/mcp/server` serves MCP at `/mcp`.
- **Sign-in** is a consent page with a passphrase (a Worker secret), standing in for real Lineform accounts.
- **Tools:** `whoami`, `list_apps`, `get_app_source`, `deploy` (changed files merged over the latest
  deployment, `null` deletes). `deploy` validates and stores source in KV but **doesn't build**, because the free
  Workers plan can't run the S2 builder.
- Every tool call is logged to KV (`log:*`, kept 14 days) with sizes and file lists, so we can see what Claude
  actually sends.
- `scripts/e2e.ts` plays the client: 401 challenge → metadata → registration → consent + passphrase → token →
  MCP initialize → tool calls.

## Local
```sh
echo 'S3_PASSPHRASE=local-test-passphrase' > .dev.vars
npx wrangler dev                      # http://localhost:8787
npx tsx scripts/e2e.ts                # full OAuth + MCP round-trip
```

## Deploy (free Cloudflare account)
```sh
npx wrangler login
npx wrangler kv namespace create OAUTH_KV     # put both ids into wrangler.jsonc
npx wrangler kv namespace create DATA
npx wrangler secret put S3_PASSPHRASE
npx wrangler deploy --var MCP_RESOURCE:https://lineform-spike-s3-mcp.<subdomain>.workers.dev/mcp
npx tsx scripts/e2e.ts https://lineform-spike-s3-mcp.<subdomain>.workers.dev <passphrase>
```
Then add the connector in Claude: Settings → Connectors → Add custom connector, with the URL
`https://lineform-spike-s3-mcp.<subdomain>.workers.dev/mcp`.

## Pass criteria
| Criterion | How to check |
|---|---|
| Claude connects with OAuth | The connector shows as connected after the passphrase page |
| Works from the Claude iOS app | Same, with the connector used in a chat on the phone |
| Claude can deploy an app's source | Ask Claude to build a small app and deploy it. `deploy` returns `ok: true` |
| Claude can iterate | Ask for a change: Claude calls `get_app_source`, then `deploy` with only the changed files |
| Payload size is workable | `log:*` entries show the bytes per call. A full app (~20 KB) should go through in one call |

## Results
Local (2026-12-24): ✅ The full OAuth + MCP flow works against `wrangler dev` with `scripts/e2e.ts`. Wrong
passphrase → 403; path traversal in `deploy` → rejected.

Deployed (2026-12-24): ✅ Live at `https://lineform-spike-s3-mcp.lineform-spike-s3-mcp.workers.dev/mcp` on the free
plan. `scripts/e2e.ts` passes against it. The first requests failed TLS for about 4 minutes while the new
workers.dev certificate was issued.

**Summary: pass on claude.ai (web).** The Claude iOS app wasn't tested (not installed). Connectors are account-level,
so it should behave the same, but that's unverified.

Claude, first build (2026-12-24): ✅ Connected and deployed.
- **Claude.ai registers with a Client ID Metadata Document** (`client_id` =
  `https://claude.ai/oauth/mcp-oauth-client-metadata`), not dynamic registration. Keep
  `clientIdMetadataDocumentEnabled` and the `global_fetch_strictly_public` flag.
- Calls: `list_apps` + `whoami` (orienting itself), then one `deploy` about 50 s later: 2 files, 5.6 KB
  (`lineform.json` + a 178-line `src/main.tsx`, React + Tailwind classes, no other imports).
- **Claude had to guess the platform.** Its `lineform.json` was just `{"name":"meds"}` with no `collections`, which
  the real builder (S2) would reject. With no SDK to use, it stored doses in `localStorage`, so data is per device.
  It flagged both itself ("I had to guess the contents of lineform.json").
- **Implication for M2:** agents need the contract handed to them through MCP: a docs resource/tool with the
  manifest schema and SDK, `create_app` returning the template files, and `deploy` returning real build errors
  so the agent can fix its own mistakes. Tool descriptions alone aren't enough.

Claude, iteration (2026-12-24): ✅ Asked for a note per dose, it called `get_app_source`, then `deploy` with only
`src/main.tsx` (6.8 KB total; `lineform.json` carried over unchanged). Message: "Add 7-day history list and a note
for each dose".
- Unprompted, it wrote a **migration for the old stored shape** (v1 stored a timestamp string per day, v2 stores
  `{ takenAt, note }`). With the real SDK this is the normal case: documents are schemaless, so changing their
  shape means handling old documents in code. That matches the decision to give agents no data-write tools, and
  the docs resource should say it explicitly ("documents written by earlier deployments may have an older
  shape").
