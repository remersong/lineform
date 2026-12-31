# App backends (design, ADR-031)

Status: accepted 2026-12-25 (ADR-031). B0–B4 are built: requests from the app, webhooks, secrets, schedules, logs, and
servers in live previews (ADR-044). `aggregate`, `batch` and `increment` (B5) are built too (ADR-045). The
ownership rules are next.
Every write a server makes reaches everyone's screen live (ADR-032). Ballot (`examples/ballot`) is the worked example.

## What a maker writes
An optional `server/index.ts` next to `src/`. It exports handlers; each gets a `ctx` with the app's data and the
verified caller.

The running example is **Turns**, a household's chores and whose turn it is (the same app the Docs page uses).
```ts
// server/index.ts
import { route, type Server } from "@lineform/server";

export default {
  // Requests from the app: lineform.server.fetch("/tally")
  requests: route({
    // Who has done how many chores this month, so the app can say whose turn is fair.
    "GET /tally": async (req, ctx) => {
      return Response.json(await ctx.data.aggregate("done", { where: { date: { gte: monthAgo() } }, groupBy: "ownerId" }));
    },
    // Mark a chore done for today: once, by the person who did it.
    "POST /chores/:id/done": async (req, ctx) => {
      if (!ctx.user) return new Response("Sign in", { status: 401 });
      const chore = await ctx.data.get("chores", ctx.params.id);
      if (!chore) return Response.json({ message: "That chore is gone" }, { status: 404 });
      const { date } = await req.json();
      return Response.json(await ctx.data.set("done", `${chore.id}-${date}`, { choreId: chore.id, date }, { as: ctx.user.id }));
    },
  }),

  // Webhooks: https://<lineform>/hooks/<appId>/dishwasher. Nobody is signed in; verify the sender yourself.
  hooks: route({
    "POST /dishwasher": async (req, ctx) => {
      if (req.headers.get("x-key") !== (await ctx.secret("dishwasher_key"))) return new Response("No", { status: 401 });
      await ctx.data.set("done", `dishes-${today()}`, { choreId: "dishes", date: today(), by: "dishwasher" });
      return new Response("ok");
    },
  }),

  // Scheduled jobs, by the names declared in lineform.json "schedules".
  schedules: {
    "weekly-tally": async (ctx) => {
      const week = await ctx.data.count("done", { createdAt: { gte: daysAgo(7) } });
      await ctx.data.insert("weeks", { done: week });
    },
  },
} satisfies Server;
```

```jsonc
// lineform.json additions
"schedules": { "weekly-tally": { "cron": "0 9 * * 1", "timezone": "America/New_York" } }, // a plain "0 9 * * 1" is UTC
"secrets": ["dishwasher_key"]                     // values set on the app page, never in code
```

From the app:
```ts
const res = await lineform.server.fetch("/tally");
```

## What `ctx` has
- `ctx.user`: `{ id, name, role }` for requests from the app (verified from the app token); `null` for hooks and
  schedules.
- `ctx.data`: the document API acting as the app. It sees what's shared. In `private` and `sent` collections (and
  `shared` ones in "connections" apps) it reads only what the caller can see, unless the collection has `"serverReads": true` (ADR-053).
  `insert`/`set` take `{ as: userId }` to write on someone's behalf (so it shows as theirs and they can edit it);
  otherwise the document belongs to the app's owner (every document needs an account; a separate "app" owner would
  need a schema change). Also `{ on: id }` and `{ to: [ids] }`, as in the SDK. Plus, only for servers:
  - `aggregate(collection, { where?, groupBy?, sum?, avg?, min?, max? })` → `[{ by, count, sum, … }]`, biggest count first. Over 1,000
    groups is an error, never a part of the answer.
  - `batch([...writes])`: all succeed or none do. Up to 50, each item once.
- `increment`, and `ifUnchanged`/`ifMissing` on `set` and `update`, work as in the SDK. A condition that isn't met throws `Conflict`; uncaught in
  a request, the app gets a 409.
- `ctx.data.as(personId)`: `get`, `query` and `count` through one person's eyes, by the same rules as the app itself.
  Use it for anything sent back to someone (ADR-034, built).
- `ctx.members(groupId?)`: the people in the caller's group ("groups" apps), else in the app: `[{ id, name, role }]`.
- `ctx.group`: `{ id }` in "groups" apps; `ctx.data` reads and writes only inside it. (`ctx.space` and `ctx.spaces` are
  the old names.)
- Sharing toolkit (ADR-034, built): the same building blocks Lineform's own screens use, so an app with its own rules
  doesn't build a sharing system. People only ever join through invites they accept; these can move people who are
  already in the app, never add strangers.
  - `ctx.groups.list(personId?)`, `create(name, ownerId?)`, `add(groupId, personId, role?)`, `remove(groupId, personId)`,
    `rename(groupId, name)`.
  - `ctx.invites.create({ groupId?, role?, expiresInDays?, maxUses?, code?, needsApproval?, connectUs?, from? })` →
    `{ id, url, code?, expiresAt, needsApproval }`. `code` adds a short code people type on their People page;
    `needsApproval` turns joining into a request. `groupId: null` in a "groups" app shares the app with a group of
    their own. `connectUs: false` stops a "connections" app's invite from connecting the two. From the caller, else the app's owner.
  - `ctx.invites.requests(groupId?)`, `approve(id)`, `decline(id)`.
  - `ctx.people.connect(a, b)`: two people in the app become connections (unless either removed or blocked the other). Lineform tells
    them both.
  - `ctx.people.connections(id)`: who someone is connected with in this app, for an app with its own rules about who sees
    what.
  - `ctx.people.blocked(id)`: the ids of people with a block between them and this person, whoever made it. `ctx.data.as()`
    already leaves them out; an app with its own rules should too. Don't tell people who blocked them.
- Guests (ADR-047): `guests: { enter({ link, answers }, ctx), requests }` in the server. `enter` answers `{ error }`, or `{ id?, name?, info?, hours? }` to
  let them in. Their requests go to `guests.requests` with `ctx.guest` (`{ id, name, info, link }`) and no `ctx.user`, never to `requests`.
  `ctx.data.as(ctx.guest.id)` and `{ as: ctx.guest.id }` work. `ctx.guests.signOut(id)` ends someone's visit on every device.
- `ctx.secret(name)`: a value from the app page, for keys the server uses itself (the `services` proxy still works
  too, and keeps keys out of code entirely).
- `fetch`: works for hosts in `connects`, and for a declared service's URL, which gets the owner's key added (query or
  header, as the app-side proxy does). Everything else is refused.
- `ctx.env`: `"prod"` or `"preview"`. Drafts' servers run against test data.
- `ctx.inGroup(groupId)`: the same `ctx` inside a group. Webhooks and jobs start outside every group.
- `console.log`: shows in the app page's Log, the preview's console and `lineform.mjs logs`; uncaught errors also become the app's recorded problems.

## How it runs
```
app ──lineform.server.fetch──▶ API Worker /v1/server/:appId/*   (checks app token → ctx.user)
other service ──────────────▶ API Worker /hooks/:appId/*        (public)
cron trigger (every minute) ▶ API Worker: which schedules are due?
                                  │
                                  ▼  Worker Loader: get("<deploymentId>", () => server bundle)
                          the app's isolate  (no bindings except a scoped Lineform object;
                                              all outbound fetch goes back through the API)
```
- The isolate is keyed by deployment id, so a new version gets a fresh isolate and old ones age out. Deployments are
  immutable, so a loaded isolate never goes stale.
- The scoped Lineform object is created for each call, and passed with it, with `app_id`, `env` and the caller fixed by the API, so
  server code can't reach another app's data even if it tries (same invariant as today: scope from the token, never
  from the request).
- Limits per call: CPU and wall time caps, request and response size caps, and per-app request and schedule rate
  limits, so one app can't use up the account.
- Building: the builder bundles `server/` separately (no DOM, Workers runtime only) into `server.js`, listed in
  `files.json` like other files. Allowed imports start small: `@lineform/server`, `zod`, `date-fns`.

## Data ownership (same ADR)
| Who | Can download |
|---|---|
| Owner, admin | what they can see in the app, plus the code (ADR-053, built) |
| Member | only documents they wrote (`ownerId` = them), in collections they can read. Never other people's. Built: `/my-data` |
| App-owned documents (written by the server without `as`) | owners and admins only |

Leaving an app deletes your `private` and `collect` documents in it. Deleting your account deletes every document you
wrote, in every app.

## Build order (once approved)
| # | Ticket | Acceptance |
|---|---|---|
| B0 | Switch the account to Workers Paid; Worker Loader binding in wrangler config; spike: load a bundle, call it, block outbound fetch | A hello-world server bundle answers through the API, and a fetch to an undeclared host is refused |
| B1 | Builder: `server/` → `server.js`; `@lineform/server` types; template and CLAUDE.md gain an example | The template's server builds on CLI, web and desktop |
| B2 | Requests: `/v1/server/:appId/*`, `lineform.server.fetch`, scoped data object, logs and errors | The template app shows a value computed by its server, on web and iPhone |
| B3 | Webhooks and secrets (app page UI) | A test webhook writes a document |
| B4 | Schedules (cron trigger fan-out) | A schedule runs on time against prod, and against test data for drafts |
| B5 | `aggregate` and `batch` (server first, maybe the app later) | Turns' monthly tally with `aggregate` |
| B6 | Data ownership: member self-export, delete on leave, account deletion | Each rule has a test |

## Open
- Whether apps (not just servers) get `aggregate`. Probably yes later, since it respects the same access rules.
- Speed: documents are already stored in SQL (SQLite in D1). When a collection gets big, add indexes on the data
  fields it's queried by (SQLite expression indexes on `json_extract`), declared in lineform.json or added
  automatically from slow queries. No change for apps.
- Raw SQL, if people want it: give a server its own SQLite database (a Durable Object's built-in SQLite, on the paid
  plan) as an extra beside documents, for tables, joins and migrations. An escape hatch, not a replacement: documents
  keep the access rules, cards and exports.
- Local, on-device data (roadmap "Later").
