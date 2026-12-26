// Connections (ADR-033, docs/people.md): the people you know on Lineform, remembered across apps. They form when people
// join an app, by the app's sharing mode; each person can see and remove theirs. Apps never list them.
import { sharingOf, type Manifest } from "@euclid/contracts";
import { Hono } from "hono";
import { requireAccount } from "./auth";
import type { AppEnv } from "./env";
import { forbidden, notFound } from "./errors";
import { notifyPeople } from "./live";

const pair = (x: string, y: string) => (x < y ? [x, y] : [y, x]);

/** The sharing rules of an app's live version (no live version yet: the default, "together"). */
export async function appSharing(db: D1Database, appId: string) {
  const row = await db
    .prepare("select d.manifest from apps a join deployments d on d.id = a.live_deployment_id where a.id = ?")
    .bind(appId)
    .first<{ manifest: string | null }>();
  return sharingOf(row?.manifest ? (JSON.parse(row.manifest) as Manifest) : null);
}

/** Solo apps don't share with members (owners can still add admins who help build). */
export async function assertCanShare(db: D1Database, appId: string, role: string) {
  if (role === "member" && (await appSharing(db, appId)).groups === "none") throw forbidden('This app is personal (sharing: "solo"), so it can\'t be shared');
}

/** Connects two people unless either removed the other before. */
export async function connect(db: D1Database, x: string, y: string, appId: string) {
  if (x === y) return;
  const [a, b] = pair(x, y);
  await db
    .prepare(
      `insert or ignore into connections (a, b, app_id)
       select ?, ?, ? where not exists (select 1 from connection_removals where (account_id = ? and other_id = ?) or (account_id = ? and other_id = ?))`,
    )
    .bind(a, b, appId, x, y, y, x)
    .run();
  // Connected in this app too (circles apps show you the data of people you're connected with there).
  await db
    .prepare("insert or ignore into app_connections (app_id, a, b) select ?, ?, ? where exists (select 1 from connections where a = ? and b = ?)")
    .bind(appId, a, b, a, b)
    .run();
}

/** Connected in this app (what circles apps go by). */
export async function areConnectedIn(db: D1Database, appId: string, x: string, y: string) {
  const [a, b] = pair(x, y);
  return !!(await db.prepare("select 1 from app_connections where app_id = ? and a = ? and b = ?").bind(appId, a, b).first());
}

/** Stops sharing circles data in one app; the Lineform connection stays. */
export async function disconnectIn(db: D1Database, appId: string, x: string, y: string) {
  const [a, b] = pair(x, y);
  const res = await db.prepare("delete from app_connections where app_id = ? and a = ? and b = ?").bind(appId, a, b).run();
  return res.meta.changes > 0;
}

/**
 * After someone joins an app: connect them by the app's mode (everyone in it, only whoever shared it, or nobody). In
 * "spaces" apps, "everyone" means everyone in the space they joined.
 */
export async function connectOnJoin(db: D1Database, appId: string, joinerId: string, sharerId: string | null, spaceId?: string, choice: JoinChoice = {}) {
  const rules = await appSharing(db, appId);
  if (rules.connect === "none") return;
  if (sharerId) await connect(db, joinerId, sharerId, appId);
  // With "choose", the sharer can narrow it to just them, and the joiner picks from whoever is left.
  const mode = (rules.choose.includes("sharer") && choice.connect) || rules.connect;
  if (mode !== "everyone") return;
  const others = (await groupMembers(db, appId, spaceId)).filter((id) => id !== joinerId && id !== sharerId);
  const chosen = rules.choose.includes("joiner") && choice.with ? others.filter((id) => choice.with!.includes(id)) : others;
  for (const id of chosen) await connect(db, joinerId, id, appId);
}

/** What the person sharing (connect) and the person joining (with: account ids) chose, for apps with "choose". */
export type JoinChoice = { connect?: "everyone" | "sharer" | null; with?: string[] };

/** Everyone in the app, or in one space of a "spaces" app. */
export async function groupMembers(db: D1Database, appId: string, spaceId?: string | null) {
  const { results } = spaceId
    ? await db.prepare("select account_id from space_members where space_id = ?").bind(spaceId).all<{ account_id: string }>()
    : await db.prepare("select account_id from app_members where app_id = ?").bind(appId).all<{ account_id: string }>();
  return results.map((r) => r.account_id);
}

export async function areConnected(db: D1Database, x: string, y: string) {
  const [a, b] = pair(x, y);
  return !!(await db.prepare("select 1 from connections where a = ? and b = ?").bind(a, b).first());
}

export const connectionRoutes = new Hono<AppEnv>();
connectionRoutes.use("*", requireAccount);

/** Your connections, with the apps you share, newest first. Names only: no email addresses. */
connectionRoutes.get("/", async (c) => {
  const me = c.get("account").id;
  const { results } = await c.env.DB.prepare(
    `select case when c.a = ? then c.b else c.a end as id, acc.display_name, acc.email, c.created_at, c.app_id, fa.name as from_app
     from connections c
     join accounts acc on acc.id = case when c.a = ? then c.b else c.a end
     left join apps fa on fa.id = c.app_id
     where c.a = ? or c.b = ?
     order by c.created_at desc`,
  )
    .bind(me, me, me, me)
    .all<{ id: string; display_name: string | null; email: string; created_at: string; app_id: string | null; from_app: string | null }>();
  const { results: shared } = await c.env.DB.prepare(
    `select theirs.account_id as person, a.id, a.name, a.icon, a.color
     from app_members mine join app_members theirs on theirs.app_id = mine.app_id and theirs.account_id != mine.account_id
     join apps a on a.id = mine.app_id
     where mine.account_id = ?`,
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

// --- Asking to connect (apps that don't connect everyone, ADR-033) ---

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
  const { results: reqs } = await db.prepare("select from_id, to_id from connection_requests where from_id = ? or to_id = ?").bind(me, me).all<{ from_id: string; to_id: string }>();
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

/** Accepting is a deliberate choice, so it overrides an earlier removal. */
async function acceptRequest(db: D1Database, me: string, from: string, appId: string | null) {
  const [a, b] = pair(me, from);
  await db.batch([
    db.prepare("insert or ignore into connections (a, b, app_id) values (?, ?, ?)").bind(a, b, appId),
    ...(appId ? [db.prepare("insert or ignore into app_connections (app_id, a, b) values (?, ?, ?)").bind(appId, a, b)] : []),
    db.prepare("delete from connection_requests where (from_id = ? and to_id = ?) or (from_id = ? and to_id = ?)").bind(from, me, me, from),
    db.prepare("delete from connection_removals where (account_id = ? and other_id = ?) or (account_id = ? and other_id = ?)").bind(me, from, from, me),
  ]);
}

/** Asks `to` to connect, from an app you both use. If they'd already asked you, you're connected. */
export async function requestConnection(db: D1Database, me: string, to: string, appId: string): Promise<"connected" | "requested"> {
  if (me === to) throw forbidden("That's you");
  if (!(await sharesApp(db, me, to, appId))) throw notFound("You don't share that app with them");
  if (await areConnectedIn(db, appId, me, to)) return "connected";
  const theirs = await db.prepare("select app_id from connection_requests where from_id = ? and to_id = ?").bind(to, me).first<{ app_id: string | null }>();
  if (theirs) {
    await acceptRequest(db, me, to, theirs.app_id ?? appId);
    return "connected";
  }
  await db.prepare("insert or ignore into connection_requests (from_id, to_id, app_id) values (?, ?, ?)").bind(me, to, appId).run();
  return "requested";
}

/** Requests waiting on you, and the ones you sent. */
connectionRoutes.get("/requests", async (c) => {
  const me = c.get("account").id;
  const { results } = await c.env.DB.prepare(
    `select r.from_id, r.to_id, r.created_at, a.name as app_name,
       coalesce(nullif(trim(acc.display_name), ''), substr(acc.email, 1, instr(acc.email, '@') - 1)) as name
     from connection_requests r
     left join apps a on a.id = r.app_id
     join accounts acc on acc.id = case when r.from_id = ? then r.to_id else r.from_id end
     where r.from_id = ? or r.to_id = ?
     order by r.created_at desc`,
  )
    .bind(me, me, me)
    .all<{ from_id: string; to_id: string; created_at: string; app_name: string | null; name: string }>();
  const shape = (r: (typeof results)[number], id: string) => ({ id, name: r.name, app: r.app_name, at: r.created_at });
  return c.json({
    incoming: results.filter((r) => r.to_id === me).map((r) => shape(r, r.from_id)),
    outgoing: results.filter((r) => r.from_id === me).map((r) => shape(r, r.to_id)),
  });
});

connectionRoutes.post("/requests", async (c) => {
  const me = c.get("account").id;
  const body = (await c.req.json().catch(() => ({}))) as { to?: unknown; appId?: unknown };
  if (typeof body.to !== "string" || typeof body.appId !== "string") throw notFound("Who, from which app?");
  const status = await requestConnection(c.env.DB, me, body.to, body.appId);
  c.executionCtx.waitUntil(notifyPeople(c.env, body.appId));
  return c.json({ status });
});

connectionRoutes.post("/requests/:from/accept", async (c) => {
  const me = c.get("account").id;
  const from = c.req.param("from");
  const req = await c.env.DB.prepare("select app_id from connection_requests where from_id = ? and to_id = ?").bind(from, me).first<{ app_id: string | null }>();
  if (!req) throw notFound("No request from them");
  await acceptRequest(c.env.DB, me, from, req.app_id);
  if (req.app_id) c.executionCtx.waitUntil(notifyPeople(c.env, req.app_id));
  return c.json({ status: "connected" });
});

/** Declines a request to you, or cancels one you sent. */
/** Stops being connected in one app (circles data stops being shared there); the Lineform connection stays. */
connectionRoutes.delete("/:id/apps/:appId", async (c) => {
  const me = c.get("account").id;
  if (!(await disconnectIn(c.env.DB, c.req.param("appId"), me, c.req.param("id")))) throw notFound("You're not connected in that app");
  c.executionCtx.waitUntil(notifyPeople(c.env, c.req.param("appId")));
  return c.body(null, 204);
});

connectionRoutes.delete("/requests/:other", async (c) => {
  const me = c.get("account").id;
  const other = c.req.param("other");
  const res = await c.env.DB.prepare("delete from connection_requests where (from_id = ? and to_id = ?) or (from_id = ? and to_id = ?)").bind(me, other, other, me).run();
  if (!res.meta.changes) throw notFound("No request between you");
  return c.body(null, 204);
});
