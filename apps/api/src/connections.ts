// Connections (ADR-033, docs/people.md): the people you know on Lineform, remembered across apps. They form when people
// join an app, by the app's sharing mode; each person can see and remove theirs. Apps never list them.
import { sharingOf, type Manifest } from "@euclid/contracts";
import { Hono } from "hono";
import { requireAccount } from "./auth";
import type { AppEnv } from "./env";
import { forbidden, notFound } from "./errors";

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
async function connect(db: D1Database, x: string, y: string, appId: string) {
  if (x === y) return;
  const [a, b] = pair(x, y);
  await db
    .prepare(
      `insert or ignore into connections (a, b, app_id)
       select ?, ?, ? where not exists (select 1 from connection_removals where (account_id = ? and other_id = ?) or (account_id = ? and other_id = ?))`,
    )
    .bind(a, b, appId, x, y, y, x)
    .run();
}

/** After someone joins an app: connect them by the app's mode (everyone in it, only whoever shared it, or nobody). */
export async function connectOnJoin(db: D1Database, appId: string, joinerId: string, sharerId: string | null) {
  const rules = await appSharing(db, appId);
  if (rules.connect === "none") return;
  if (rules.connect === "sharer") {
    if (sharerId) await connect(db, joinerId, sharerId, appId);
    return;
  }
  const { results } = await db.prepare("select account_id from app_members where app_id = ? and account_id != ?").bind(appId, joinerId).all<{ account_id: string }>();
  for (const m of results) await connect(db, joinerId, m.account_id, appId);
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
  await c.env.DB.prepare("insert or ignore into connection_removals (account_id, other_id) values (?, ?)").bind(me, other).run();
  return c.body(null, 204);
});
