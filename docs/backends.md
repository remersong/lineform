# App backends (design, ADR-031)

Status: accepted 2026-12-25 (ADR-031). B0–B2 built 2026-12-25 (requests from the app); webhooks, secrets, schedules,
`aggregate`/`batch` and the ownership rules are next.
Every write a server makes reaches everyone's screen live (ADR-032). Ballot (`examples/ballot`) is the worked example.

## What a maker writes
An optional `server/index.ts` next to `src/`. It exports handlers; each gets a `ctx` with the app's data and the
verified caller.

```ts
// server/index.ts
import { route, type Server } from "@euclid/server";

export default {
  // Requests from the app: euclid.server.fetch("/leaderboard")
  requests: route({
    "GET /leaderboard": async (req, ctx) => {
      const totals = await ctx.data.aggregate("workouts", { groupBy: "ownerId", sum: "weight" });
      return Response.json(totals.sort((a, b) => b.sum - a.sum).slice(0, 10));
    },
    "POST /check-in": async (req, ctx) => {
      if (!ctx.user) return new Response("Sign in", { status: 401 });
      const { gym } = await req.json();
      return Response.json(await ctx.data.insert("checkins", { gym }, { as: ctx.user.id }));
    },
  }),

  // Webhooks: https://<euclid>/hooks/<appId>/stripe. Nobody is signed in; verify the sender yourself.
  hooks: route({
    "POST /stripe": async (req, ctx) => {
      const event = await verifyStripe(req, await ctx.secret("stripe_webhook"));
      await ctx.data.set("payments", event.id, { amount: event.data.object.amount });
      return new Response("ok");
    },
  }),

  // Scheduled jobs, by the names declared in euclid.json "schedules".
  schedules: {
    "weekly-summary": async (ctx) => {
      const week = await ctx.data.query("workouts", { where: { createdAt: { gte: daysAgo(7) } } });
      await ctx.data.insert("summaries", { count: week.items.length });
    },
  },
} satisfies Server;
```

```jsonc
// euclid.json additions
"schedules": { "weekly-summary": "0 9 * * 1" },   // cron, in the owner's time zone
"secrets": ["stripe_webhook"]                     // values set on the app page, never in code
```

From the app:
```ts
const res = await euclid.server.fetch("/leaderboard");
```

## What `ctx` has
- `ctx.user`: `{ id, name, role }` for requests from the app (verified from the app token); `null` for hooks and
  schedules.
- `ctx.data`: the document API acting as the app. It can read and write every document in the app and env.
  `insert`/`set` take `{ as: userId }` to write on someone's behalf (so it shows as theirs and they can edit it);
  otherwise the document belongs to the app's owner (every document needs an account; a separate "app" owner would
  need a schema change). Plus, new and server-only at first:
  - `aggregate(collection, { where?, groupBy?, count?, sum?, avg?, min?, max? })`
  - `batch([...writes])`: all succeed or none do.
- `ctx.members()`: the people in the app.
- `ctx.secret(name)`: a value from the app page, for keys the server uses itself (the `services` proxy still works
  too, and keeps keys out of code entirely).
- `fetch`: works for hosts in `connects`; everything else is refused. `services` calls go through as today.
- `ctx.env`: `"prod"` or `"preview"`. Drafts' servers run against test data.
- `console.log` (planned, not built yet): shows in the app page's console and the editor; uncaught errors become the app's recorded problems.

## How it runs
```
app ──euclid.server.fetch──▶ API Worker /v1/server/:appId/*   (checks app token → ctx.user)
other service ──────────────▶ API Worker /hooks/:appId/*        (public)
cron trigger (every minute) ▶ API Worker: which schedules are due?
                                  │
                                  ▼  Worker Loader: get("<deploymentId>", () => server bundle)
                          the app's isolate  (no bindings except a scoped Euclid object;
                                              all outbound fetch goes back through the API)
```
- The isolate is keyed by deployment id, so a new version gets a fresh isolate and old ones age out. Deployments are
  immutable, so a loaded isolate never goes stale.
- The scoped Euclid object is an RPC stub created per call with `app_id`, `env` and the caller fixed by the API, so
  server code can't reach another app's data even if it tries (same invariant as today: scope from the token, never
  from the request).
- Limits per call: CPU and wall time caps, request and response size caps, and per-app request and schedule rate
  limits, so one app can't use up the account.
- Building: the builder bundles `server/` separately (no DOM, Workers runtime only) into `server.js`, listed in
  `files.json` like other files. Allowed imports start small: `@euclid/server`, `zod`, `date-fns`.

## Data ownership (same ADR)
| Who | Can download |
|---|---|
| Owner, admin | everything in the app (today's export, plus server code in the source) |
| Member | only documents they wrote (`ownerId` = them), in collections they can read. Never other people's |
| App-owned documents (written by the server without `as`) | owners and admins only |

Leaving an app deletes your `private` and `collect` documents in it. Deleting your account deletes every document you
wrote, in every app.

## Build order (once approved)
| # | Ticket | Acceptance |
|---|---|---|
| B0 | Switch the account to Workers Paid; Worker Loader binding in wrangler config; spike: load a bundle, call it, block outbound fetch | A hello-world server bundle answers through the API, and a fetch to an undeclared host is refused |
| B1 | Builder: `server/` → `server.js`; `@euclid/server` types; template and CLAUDE.md gain an example | The template's server builds on CLI, web and desktop |
| B2 | Requests: `/v1/server/:appId/*`, `euclid.server.fetch`, scoped data object, logs and errors | The template app shows a value computed by its server, on web and iPhone |
| B3 | Webhooks and secrets (app page UI) | A test webhook writes a document |
| B4 | Schedules (cron trigger fan-out) | A schedule runs on time against prod, and against test data for drafts |
| B5 | `aggregate` and `batch` (server first, maybe the app later) | Leaderboard example |
| B6 | Data ownership: member self-export, delete on leave, account deletion | Each rule has a test |

## Open
- Server logs and errors: `console.log` output and uncaught errors aren't shown anywhere yet (a thrown error comes back
  as a 500 with `x-euclid-error`). Next: send them to the app page's console and Problems.
- Live preview: the web editor and desktop preview don't run `server/` yet (`/v1/server` answers 409 for
  live-preview tokens). Next: send the preview build's server with each rebuild and run it against test data.
- Whether apps (not just servers) get `aggregate`. Probably yes later, since it respects the same access rules.
- Speed: documents are already stored in SQL (SQLite in D1). When a collection gets big, add indexes on the data
  fields it's queried by (SQLite expression indexes on `json_extract`), declared in euclid.json or added
  automatically from slow queries. No change for apps.
- Raw SQL, if people want it: give a server its own SQLite database (a Durable Object's built-in SQLite, on the paid
  plan) as an extra beside documents, for tables, joins and migrations. An escape hatch, not a replacement: documents
  keep the access rules, cards and exports.
- Local, on-device data (roadmap "Later").
