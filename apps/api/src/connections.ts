// Connections (ADR-034, docs/people.md), in two layers. In an app (app_connections): two people agreed to share
// there; "connections" apps show "shared" data by them. On Lineform (connections): people you've met through apps, who are
// suggested as friends, and your friends (friends.ts). Neither gives access to anything in an app.
import { sharingOf, type Manifest } from "@lineform/contracts";
import { Hono } from "hono";
import { appForMember } from "./apps";
import { requireAccount } from "./auth";
import { isBlocked } from "./blocks";
import type { AppEnv } from "./env";
import { forbidden, notFound } from "./errors";
import { notifyPeople } from "./live";
import { peopleFor } from "./people";
import { ON_PROFILE } from "./person";

const pair = (x: string, y: string) => (x < y ? [x, y] : [y, x]);

/** The lineform.json of an app's live version, or null if it has none yet. */
export async function liveManifest(db: D1Database, appId: string) {
  const row = await db
    .prepare("select d.manifest from apps a join deployments d on d.id = a.live_deployment_id where a.id = ?")
    .bind(appId)
    .first<{ manifest: string | null }>();
  return row?.manifest ? (JSON.parse(row.manifest) as Manifest) : null;
}

/** The sharing rules of an app's live version (no live version yet: the default, "everyone"). */
export const appSharing = async (db: D1Database, appId: string) => sharingOf(await liveManifest(db, appId));

/** Solo apps don't share with members (owners can still add admins who help build). */
export async function assertCanShare(db: D1Database, appId: string, role: string) {
  if (role === "member" && (await appSharing(db, appId)).groups === "none") throw forbidden('This app is personal (sharing: "solo"), so it can\'t be shared');
}

/** Makes two people known to each other on Lineform, and with `inApp` connected in the app, unless either removed or blocked the other before. → whether they're newly connected in the app. */
export async function connect(db: D1Database, x: string, y: string, appId: string, inApp = true) {
  if (x === y || (await isBlocked(db, x, y))) return false;
  const [a, b] = pair(x, y);
  await db
    .prepare(
      `insert or ignore into connections (a, b, app_id)
       select ?, ?, ? where not exists (select 1 from connection_removals where (account_id = ? and other_id = ?) or (account_id = ? and other_id = ?))`,
    )
    .bind(a, b, appId, x, y, y, x)
    .run();
  if (!inApp) return false;
  const made = await db
    .prepare("insert or ignore into app_connections (app_id, a, b) select ?, ?, ? where exists (select 1 from connections where a = ? and b = ?)")
    .bind(appId, a, b, a, b)
    .run();
  return made.meta.changes > 0;
}

/** Connected in this app (what connections apps go by). */
export async function areConnectedIn(db: D1Database, appId: string, x: string, y: string) {
  const [a, b] = pair(x, y);
  return !!(await db.prepare("select 1 from app_connections where app_id = ? and a = ? and b = ?").bind(appId, a, b).first());
}

/** Stops being connected in one app; the Lineform connection stays. */
export async function disconnectIn(db: D1Database, appId: string, x: string, y: string) {
  const [a, b] = pair(x, y);
  const res = await db.prepare("delete from app_connections where app_id = ? and a = ? and b = ?").bind(appId, a, b).run();
  await db.prepare("delete from introductions where app_id = ? and account_id in (?, ?) and other_id in (?, ?)").bind(appId, x, y, x, y).run();
  return res.meta.changes > 0;
}

/** Whether either person removed the other, which only a new request undoes. */
export async function wasRemoved(db: D1Database, x: string, y: string) {
  return !!(await db.prepare("select 1 from connection_removals where (account_id = ? and other_id = ?) or (account_id = ? and other_id = ?)").bind(x, y, y, x).first());
}

/**
 * After someone joins an app, by its sharing: "connections" connects them with whoever shared it, unless either turned
 * that off. Others only make people known to each other on Lineform: the sharer, or everyone in the group.
 */
export async function connectOnJoin(db: D1Database, appId: string, joinerId: string, sharerId: string | null, spaceId?: string, choice: JoinChoice = {}) {
  const rules = await appSharing(db, appId);
  if (rules.connect === "none" || (rules.see === "connections" && choice.connectUs === false)) return;
  if (sharerId) await connect(db, joinerId, sharerId, appId, rules.inApp);
  // With "choose", the sharer can narrow it to just them, and the joiner picks from whoever is left.
  const mode = (rules.choose.includes("sharer") && choice.connect) || rules.connect;
  if (mode !== "everyone") return;
  const others = (await groupMembers(db, appId, spaceId)).filter((id) => id !== joinerId && id !== sharerId);
  const chosen = rules.choose.includes("joiner") && choice.with ? others.filter((id) => choice.with!.includes(id)) : others;
  for (const id of chosen) await connect(db, joinerId, id, appId, rules.inApp);
}

/** What the person sharing (connect) and the person joining (with: account ids) chose, for apps with "choose". */
export type JoinChoice = {
  /** "connections" apps: false if the sharer or the joiner turned that off. */
  connectUs?: boolean;
  connect?: "everyone" | "sharer" | null;
  with?: string[];
};

/** Everyone in the app, or in one of its groups. */
export async function groupMembers(db: D1Database, appId: string, spaceId?: string | null) {
  const { results } = spaceId
    ? await db.prepare("select account_id from space_members where space_id = ?").bind(spaceId).all<{ account_id: string }>()
    : await db.prepare("select account_id from app_members where app_id = ?").bind(appId).all<{ account_id: string }>();
  return results.map((r) => r.account_id);
}

export const connectionRoutes = new Hono<AppEnv>();
connectionRoutes.use("*", requireAccount);

/** Your friends, with the apps you share, newest first: the shape hubs from before friends had profiles expect (now GET /v1/friends). */
connectionRoutes.get("/", async (c) => {
  const me = c.get("account").id;
  const { results } = await c.env.DB.prepare(
    `select case when c.a = ? then c.b else c.a end as id, acc.display_name, acc.email, c.created_at, c.app_id, fa.name as from_app
     from connections c
     join accounts acc on acc.id = case when c.a = ? then c.b else c.a end
     left join apps fa on fa.id = c.app_id
     where (c.a = ? or c.b = ?) and c.state = 'friends'
     order by c.created_at desc`,
  )
    .bind(me, me, me, me)
    .all<{ id: string; display_name: string | null; email: string; created_at: string; app_id: string | null; from_app: string | null }>();
  const { results: shared } = await c.env.DB.prepare(
    `select theirs.account_id as person, a.id, a.name, a.icon, a.color
     from app_members mine join app_members theirs on theirs.app_id = mine.app_id and theirs.account_id != mine.account_id
     join apps a on a.id = mine.app_id join accounts acc on acc.id = theirs.account_id
     where mine.account_id = ? and ${ON_PROFILE("a", "theirs", "acc")}`,
  )
    .bind(me)
    .all<{ person: string; id: string; name: string; icon: string | null; color: string | null }>();
  return c.json({
    connections: results.map((r) => ({
      id: r.id,
      name: r.display_name?.trim() || r.email.split("@")[0],
      since: r.created_at,
      via: r.from_app,
      apps: shared.filter((s) => s.person === r.id).map(({ id, name, icon, color }) => ({ id, name, icon, color })),
    })),
  });
});

/** Removes a connection (both sides). Nobody leaves any app; sharing later won't reconnect you automatically. */
connectionRoutes.delete("/:id", async (c) => {
  const me = c.get("account").id;
  const other = c.req.param("id");
  const [a, b] = pair(me, other);
  const res = await c.env.DB.prepare("delete from connections where a = ? and b = ?").bind(a, b).run();
  if (!res.meta.changes) throw notFound("Not one of your connections");
  await c.env.DB.prepare("delete from app_connections where a = ? and b = ?").bind(a, b).run(); // and in every app
  await c.env.DB.prepare("insert or ignore into connection_removals (account_id, other_id) values (?, ?)").bind(me, other).run();
  return c.body(null, 204);
});

// --- Asking to connect, in one app ---

export type ConnectionStatus = "you" | "connected" | "requested" | "incoming" | "none";

/** How `me` stands with each of `others` in an app, for member lists ("Connect" buttons). */
export async function connectionStatuses(db: D1Database, me: string, others: string[], appId: string): Promise<Record<string, ConnectionStatus>> {
  const out: Record<string, ConnectionStatus> = {};
  for (const id of others) out[id] = id === me ? "you" : "none";
  const { results: conns } = await db.prepare("select a, b from app_connections where app_id = ? and (a = ? or b = ?)").bind(appId, me, me).all<{ a: string; b: string }>();
  for (const c of conns) {
    const other = c.a === me ? c.b : c.a;
    if (other in out) out[other] = "connected";
  }
  const { results: reqs } = await db.prepare("select from_id, to_id from connection_requests where app_id = ? and (from_id = ? or to_id = ?)").bind(appId, me, me).all<{ from_id: string; to_id: string }>();
  for (const r of reqs) {
    const other = r.from_id === me ? r.to_id : r.from_id;
    if (out[other] === "none") out[other] = r.from_id === me ? "requested" : "incoming";
  }
  return out;
}

async function sharesApp(db: D1Database, x: string, y: string, appId: string) {
  const { results } = await db.prepare("select account_id from app_members where app_id = ? and account_id in (?, ?)").bind(appId, x, y).all();
  return results.length === 2;
}

/** Connects two people who both just chose to, whatever happened between them before. */
export const connectBoth = (db: D1Database, me: string, other: string, appId: string) => acceptRequest(db, me, other, appId);

/** Accepting is a deliberate choice, so it overrides an earlier removal. */
async function acceptRequest(db: D1Database, me: string, from: string, appId: string | null) {
  const [a, b] = pair(me, from);
  await db.batch([
    db.prepare("insert or ignore into connections (a, b, app_id) values (?, ?, ?)").bind(a, b, appId),
    ...(appId ? [db.prepare("insert or ignore into app_connections (app_id, a, b) values (?, ?, ?)").bind(appId, a, b)] : []),
    db.prepare("delete from connection_requests where app_id is ? and ((from_id = ? and to_id = ?) or (from_id = ? and to_id = ?))").bind(appId, from, me, me, from),
    db.prepare("delete from connection_removals where (account_id = ? and other_id = ?) or (account_id = ? and other_id = ?)").bind(me, from, from, me),
  ]);
}

/** The same whether they aren't there, can't be found or there's a block, so asking doesn't tell which. */
const CANT_FIND = "You can't find them in that app";

/** Asks `to` to connect, from an app you both use. If they'd already asked you, you're connected. */
export async function requestConnection(db: D1Database, me: string, to: string, appId: string): Promise<"connected" | "requested"> {
  if (me === to) throw forbidden("That's you");
  if (!(await sharesApp(db, me, to, appId)) || (await isBlocked(db, me, to))) throw notFound(CANT_FIND);
  if (await areConnectedIn(db, appId, me, to)) return "connected";
  const theirs = await db.prepare("select 1 from connection_requests where from_id = ? and to_id = ? and app_id = ?").bind(to, me, appId).first();
  if (theirs) {
    await acceptRequest(db, me, to, appId);
    return "connected";
  }
  await db.prepare("insert or ignore into connection_requests (from_id, to_id, app_id) values (?, ?, ?)").bind(me, to, appId).run();
  return "requested";
}

/** Requests waiting on you, and the ones you sent. */
connectionRoutes.get("/requests", async (c) => {
  const me = c.get("account").id;
  const { results } = await c.env.DB.prepare(
    `select r.from_id, r.to_id, r.created_at, r.app_id, a.name as app_name,
       coalesce(nullif(trim(acc.display_name), ''), substr(acc.email, 1, instr(acc.email, '@') - 1)) as name
     from connection_requests r
     left join apps a on a.id = r.app_id
     join accounts acc on acc.id = case when r.from_id = ? then r.to_id else r.from_id end
     where r.from_id = ? or r.to_id = ?
     order by r.created_at desc`,
  )
    .bind(me, me, me)
    .all<{ from_id: string; to_id: string; created_at: string; app_id: string | null; app_name: string | null; name: string }>();
  const shape = (r: (typeof results)[number], id: string) => ({ id, name: r.name, appId: r.app_id, app: r.app_name, at: r.created_at });
  return c.json({
    incoming: results.filter((r) => r.to_id === me).map((r) => shape(r, r.from_id)),
    outgoing: results.filter((r) => r.from_id === me).map((r) => shape(r, r.to_id)),
  });
});

connectionRoutes.post("/requests", async (c) => {
  const me = c.get("account").id;
  const body = (await c.req.json().catch(() => ({}))) as { to?: unknown; appId?: unknown };
  if (typeof body.to !== "string" || typeof body.appId !== "string") throw notFound("Who, from which app?");
  // Only people you can find there (ADR-035): knowing someone's id isn't enough.
  const app = await appForMember(c.env.DB, body.appId, me);
  const manifest = await liveManifest(c.env.DB, app.id);
  const rules = sharingOf(manifest);
  if (rules.groups !== "spaces" && !(await peopleFor(c.env.DB, { app: app.id, env: "prod", sub: me, role: app.role }, rules, manifest, { friends: true })).some((p) => p.id === body.to)) throw notFound(CANT_FIND);
  const status = await requestConnection(c.env.DB, me, body.to, body.appId);
  c.executionCtx.waitUntil(notifyPeople(c.env, body.appId));
  return c.json({ status });
});

/** Accepts a request, in the app named by ?app= (without it, their latest: shells from before requests were per app). */
connectionRoutes.post("/requests/:from/accept", async (c) => {
  const me = c.get("account").id;
  const from = c.req.param("from");
  const app = c.req.query("app") ?? null;
  const req = await c.env.DB.prepare("select app_id from connection_requests where from_id = ? and to_id = ? and (? is null or app_id = ?) order by created_at desc")
    .bind(from, me, app, app)
    .first<{ app_id: string | null }>();
  if (!req) throw notFound("No request from them");
  await acceptRequest(c.env.DB, me, from, req.app_id);
  if (req.app_id) c.executionCtx.waitUntil(notifyPeople(c.env, req.app_id));
  return c.json({ status: "connected" });
});

// --- Connected by an app's server (ctx.people.connect): both people are told ---

/** Marks both people to be told. They see it over the app if it's open, else the next time, and on their People page. */
export async function introduce(db: D1Database, appId: string, x: string, y: string) {
  const row = (me: string, other: string) => db.prepare("insert or ignore into introductions (app_id, account_id, other_id) values (?, ?, ?)").bind(appId, me, other);
  await db.batch([row(x, y), row(y, x)]);
}

connectionRoutes.get("/introductions", async (c) => {
  const { results } = await c.env.DB.prepare(
    `select i.app_id, a.name as app_name, i.other_id, i.created_at, coalesce(nullif(trim(acc.display_name), ''), substr(acc.email, 1, instr(acc.email, '@') - 1)) as name
     from introductions i join apps a on a.id = i.app_id join accounts acc on acc.id = i.other_id where i.account_id = ? order by i.created_at desc limit 50`,
  )
    .bind(c.get("account").id)
    .all<{ app_id: string; app_name: string; other_id: string; created_at: string; name: string }>();
  return c.json({ introductions: results.map((r) => ({ appId: r.app_id, app: r.app_name, id: r.other_id, name: r.name, at: r.created_at })) });
});

/** Seen it. */
connectionRoutes.delete("/introductions/:appId/:id", async (c) => {
  await c.env.DB.prepare("delete from introductions where app_id = ? and account_id = ? and other_id = ?").bind(c.req.param("appId"), c.get("account").id, c.req.param("id")).run();
  return c.body(null, 204);
});

/** Stops being connected in one app: connections apps stop showing you each other's things. The Lineform connection stays. */
connectionRoutes.delete("/:id/apps/:appId", async (c) => {
  const me = c.get("account").id;
  if (!(await disconnectIn(c.env.DB, c.req.param("appId"), me, c.req.param("id")))) throw notFound("You aren't sharing with them in that app");
  c.executionCtx.waitUntil(notifyPeople(c.env, c.req.param("appId")));
  return c.body(null, 204);
});

/** Declines a request to you, or cancels one you sent: in the app named by ?app=, else in every app. */
connectionRoutes.delete("/requests/:other", async (c) => {
  const me = c.get("account").id;
  const other = c.req.param("other");
  const app = c.req.query("app") ?? null;
  const res = await c.env.DB.prepare("delete from connection_requests where ((from_id = ? and to_id = ?) or (from_id = ? and to_id = ?)) and (? is null or app_id = ?)")
    .bind(me, other, other, me, app, app)
    .run();
  if (!res.meta.changes) throw notFound("No request between you");
  if (app) c.executionCtx.waitUntil(notifyPeople(c.env, app));
  return c.body(null, 204);
});
