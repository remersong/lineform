// Blocking (ADR-035): one block covers all of Lineform. The data API leaves out what blocked people added (data.ts,
// `visible`), member lists leave them out, and nothing can connect the two. The blocked person isn't told.
import { Hono } from "hono";
import { z } from "zod";
import { requireAccount } from "./auth";
import type { AppEnv } from "./env";
import { invalid, notFound, parseJson } from "./errors";
import { notifyPeople } from "./live";

/** Everyone with a block between them and one person, whichever of them made it. Bind the person's id twice. */
export const BLOCKED_WITH = "select blocked_id from blocks where blocker_id = ? union all select blocker_id from blocks where blocked_id = ?";

export async function blockedWith(db: D1Database, person: string) {
  const { results } = await db.prepare(BLOCKED_WITH).bind(person, person).all<{ blocked_id: string }>();
  return new Set(results.map((r) => r.blocked_id));
}

export async function isBlocked(db: D1Database, x: string, y: string) {
  return !!(await db.prepare("select 1 from blocks where (blocker_id = ? and blocked_id = ?) or (blocker_id = ? and blocked_id = ?)").bind(x, y, y, x).first());
}

/** Tells the apps both people are in to refetch, group by group. */
async function refreshSharedApps(env: AppEnv["Bindings"], x: string, y: string) {
  const { results } = await env.DB.prepare(
    `select m.app_id, null as space_id from app_members m join app_members o on o.app_id = m.app_id and o.account_id = ? where m.account_id = ?
     union select s.app_id, s.id from spaces s join space_members m on m.space_id = s.id and m.account_id = ? join space_members o on o.space_id = s.id and o.account_id = ?`,
  )
    .bind(y, x, x, y)
    .all<{ app_id: string; space_id: string | null }>();
  await Promise.all(results.map((r) => notifyPeople(env, r.app_id, r.space_id)));
}

export const blockRoutes = new Hono<AppEnv>();
blockRoutes.use("*", requireAccount);

blockRoutes.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(
    `select b.blocked_id as id, coalesce(nullif(trim(a.display_name), ''), substr(a.email, 1, instr(a.email, '@') - 1)) as name, b.created_at as at
     from blocks b join accounts a on a.id = b.blocked_id where b.blocker_id = ? order by b.created_at desc`,
  )
    .bind(c.get("account").id)
    .all<{ id: string; name: string; at: string }>();
  return c.json({ blocked: results });
});

/** Blocks someone you share an app with, know on Lineform or were asked by: ends every connection and request between you. */
blockRoutes.post("/", async (c) => {
  const me = c.get("account").id;
  const { personId } = await parseJson(c.req.raw, z.object({ personId: z.string().min(1).max(64) }));
  if (personId === me) throw invalid("That's you");
  const db = c.env.DB;
  const [a, b] = me < personId ? [me, personId] : [personId, me];
  const known = await db
    .prepare(
      `select 1 where exists (select 1 from app_members m join app_members o on o.app_id = m.app_id where m.account_id = ? and o.account_id = ?)
         or exists (select 1 from connections where a = ? and b = ?)
         or exists (select 1 from friend_requests where from_id = ? and to_id = ?)
         or exists (select 1 from app_invitations where from_id = ? and to_id = ?)
         or exists (select 1 from connection_requests where (from_id = ? and to_id = ?) or (from_id = ? and to_id = ?))`,
    )
    .bind(me, personId, a, b, personId, me, personId, me, me, personId, personId, me)
    .first();
  if (!known) throw notFound("Nobody you know here");
  await db.batch([
    db.prepare("insert or ignore into blocks (blocker_id, blocked_id) values (?, ?)").bind(me, personId),
    db.prepare("delete from connections where a = ? and b = ?").bind(a, b),
    db.prepare("delete from app_connections where a = ? and b = ?").bind(a, b),
    db.prepare("delete from connection_requests where (from_id = ? and to_id = ?) or (from_id = ? and to_id = ?)").bind(me, personId, personId, me),
    db.prepare("delete from friend_requests where (from_id = ? and to_id = ?) or (from_id = ? and to_id = ?)").bind(me, personId, personId, me),
    db.prepare("delete from app_asks where (from_id = ? and to_id = ?) or (from_id = ? and to_id = ?)").bind(me, personId, personId, me),
    db.prepare("delete from app_invitations where (from_id = ? and to_id = ?) or (from_id = ? and to_id = ?)").bind(me, personId, personId, me),
    db.prepare("delete from introductions where (account_id = ? and other_id = ?) or (account_id = ? and other_id = ?)").bind(me, personId, personId, me),
    // Unblocking doesn't bring the connection back, and sharing an app later won't either: one of you has to ask.
    db.prepare("insert or ignore into connection_removals (account_id, other_id) values (?, ?)").bind(me, personId),
  ]);
  c.executionCtx.waitUntil(refreshSharedApps(c.env, me, personId));
  return c.json({ blocked: true }, 201);
});

blockRoutes.delete("/:id", async (c) => {
  const me = c.get("account").id;
  const res = await c.env.DB.prepare("delete from blocks where blocker_id = ? and blocked_id = ?").bind(me, c.req.param("id")).run();
  if (!res.meta.changes) throw notFound("You haven't blocked them");
  c.executionCtx.waitUntil(refreshSharedApps(c.env, me, c.req.param("id")));
  return c.body(null, 204);
});
