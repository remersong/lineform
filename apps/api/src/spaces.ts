// Groups, called spaces in the database and here (ADR-034): separate groups inside one app ("sharing": "groups"), each with its own people and
// data. Everyone in the app has at least one space: a personal one is made the first time they open it. App tokens
// carry the space, so data, live updates and server code all stay inside it.
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { requireAccount } from "./auth";
import { appForMember } from "./apps";
import { appSharing } from "./connections";
import { notifyPeople } from "./live";
import { requireAppToken, type DataEnv } from "./data";
import type { AppEnv, Role } from "./env";
import { forbidden, notFound, parseJson } from "./errors";
import { NAME, SHARES_NAME } from "./person";
import { hasBadWords } from "./words";

export type Space = { id: string; name: string; role: Role };

const Name = z.string().trim().min(1).max(60).refine((n) => !hasBadWords(n), "That name has a word that isn't allowed");

export async function spaceRole(db: D1Database, spaceId: string, accountId: string) {
  const r = await db.prepare("select role from space_members where space_id = ? and account_id = ?").bind(spaceId, accountId).first<{ role: Role }>();
  return r?.role ?? null;
}

/** A space of this app that the person is in, or a 404 that doesn't say whether it exists. */
export async function requireSpace(db: D1Database, appId: string, spaceId: string, accountId: string): Promise<Space> {
  const r = await db
    .prepare("select s.id, s.name, m.role from spaces s join space_members m on m.space_id = s.id and m.account_id = ? where s.id = ? and s.app_id = ?")
    .bind(accountId, spaceId, appId)
    .first<Space>();
  if (!r) throw notFound("No such group");
  return r;
}

export async function createSpace(db: D1Database, appId: string, ownerId: string, name: string): Promise<Space> {
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare("insert into spaces (id, app_id, name, created_by) values (?, ?, ?, ?)").bind(id, appId, name, ownerId),
    db.prepare("insert into space_members (space_id, account_id, role, opened_at) values (?, ?, 'owner', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))").bind(id, ownerId),
  ]);
  return { id, name, role: "owner" };
}

/** Adds someone to a space (and to the app, as a member, if they aren't in it). Never lowers a role. */
export async function addToSpace(db: D1Database, appId: string, spaceId: string, accountId: string, role: Role = "member") {
  await db.batch([
    db.prepare("insert or ignore into app_members (app_id, account_id, role) values (?, ?, 'member')").bind(appId, accountId),
    db.prepare("insert or ignore into space_members (space_id, account_id, role) values (?, ?, ?)").bind(spaceId, accountId, role),
  ]);
}

export async function spacesOf(db: D1Database, appId: string, accountId: string) {
  const { results } = await db
    .prepare(
      `select s.id, s.name, m.role, (select count(*) from space_members x where x.space_id = s.id) as people
       from spaces s join space_members m on m.space_id = s.id and m.account_id = ?
       where s.app_id = ? order by coalesce(m.opened_at, m.added_at) desc`,
    )
    .bind(accountId, appId)
    .all<Space & { people: number }>();
  return results;
}

const UNNAMED = "My group";
/** The app sees group names, so it's only named after the person if they share their name with it. */
async function ownSpaceName(db: D1Database, appId: string, accountId: string) {
  const me = await db.prepare(`select ${NAME("a")} as name, ${SHARES_NAME("?2", "?1")} as shares from accounts a where a.id = ?1`).bind(accountId, appId).first<{ name: string; shares: number }>();
  const first = me?.shares && me.name.split(/\s+/)[0];
  return first ? `${first}'s` : UNNAMED;
}
/** Once they've said yes, the group made for them when they opened the app gets their name, unless it's been renamed. */
export async function nameOwnSpace(db: D1Database, appId: string, accountId: string) {
  const name = await ownSpaceName(db, appId, accountId);
  if (name !== UNNAMED) await db.prepare("update spaces set name = ? where app_id = ? and created_by = ? and name = ?").bind(name, appId, accountId, UNNAMED).run();
}

/**
 * The space a session opens in, for "spaces" apps (null for others): the one asked for if the person is in it, else the
 * one they opened last, else a new personal space.
 */
export async function sessionSpace(db: D1Database, appId: string, accountId: string, requested?: string): Promise<Space | null> {
  if ((await appSharing(db, appId)).groups !== "spaces") return null;
  let space = requested ? await requireSpace(db, appId, requested, accountId) : (await spacesOf(db, appId, accountId))[0];
  if (!space) {
    space = await createSpace(db, appId, accountId, await ownSpaceName(db, appId, accountId));
  }
  await db.prepare("update space_members set opened_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where space_id = ? and account_id = ?").bind(space.id, accountId).run();
  return { id: space.id, name: space.name, role: space.role };
}

// --- For the shells (account auth, mounted at /v1/apps) ---

export const spaceRoutes = new Hono<AppEnv>();
spaceRoutes.use("/:appId/spaces", requireAccount);
spaceRoutes.use("/:appId/spaces/*", requireAccount);

spaceRoutes.get("/:appId/spaces", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  return c.json({ spaces: await spacesOf(c.env.DB, app.id, c.get("account").id) });
});

spaceRoutes.post("/:appId/spaces", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  if ((await appSharing(c.env.DB, app.id)).groups !== "spaces") throw forbidden('This app has one group. More need "sharing": "groups" in lineform.json');
  const { name } = await parseJson(c.req.raw, z.object({ name: Name }));
  return c.json(await createSpace(c.env.DB, app.id, me, name), 201);
});

spaceRoutes.patch("/:appId/spaces/:spaceId", async (c) => {
  const me = c.get("account").id;
  const space = await requireSpace(c.env.DB, c.req.param("appId"), c.req.param("spaceId"), me);
  if (space.role === "member") throw forbidden("Only the group's owner and admins can rename it");
  const { name } = await parseJson(c.req.raw, z.object({ name: Name }));
  await c.env.DB.prepare("update spaces set name = ? where id = ?").bind(name, space.id).run();
  return c.json({ ...space, name });
});

/** Takes someone out of a group. The last person out deletes it and its data; if nobody owns it any more, someone does. */
export async function leaveSpace(db: D1Database, appId: string, spaceId: string, accountId: string) {
  await db.prepare("delete from space_members where space_id = ? and account_id = ?").bind(spaceId, accountId).run();
  const left = await db.prepare("select account_id, role from space_members where space_id = ? order by added_at").bind(spaceId).all<{ account_id: string; role: Role }>();
  if (!left.results.length) {
    await db.batch([
      db.prepare("delete from documents where app_id = ? and space_id = ?").bind(appId, spaceId),
      db.prepare("delete from spaces where id = ?").bind(spaceId),
    ]);
  } else if (!left.results.some((m) => m.role === "owner")) {
    // The longest-standing person left.
    await db.prepare("update space_members set role = 'owner' where space_id = ? and account_id = ?").bind(spaceId, left.results[0]!.account_id).run();
  }
}

/** Leaving (yourself), or removing someone (space owners and admins). The last person leaving deletes the space's data. */
spaceRoutes.delete("/:appId/spaces/:spaceId/members/:accountId", async (c) => {
  const me = c.get("account").id;
  const appId = c.req.param("appId");
  const space = await requireSpace(c.env.DB, appId, c.req.param("spaceId"), me);
  const target = c.req.param("accountId") === "me" ? me : c.req.param("accountId");
  if (target !== me && space.role === "member") throw forbidden("Only the group's owner and admins can remove people");
  const role = await spaceRole(c.env.DB, space.id, target);
  if (!role) throw notFound("Not in this group");
  if (role === "owner" && target !== me) throw forbidden("The group's owner can't be removed");
  await leaveSpace(c.env.DB, appId, space.id, target);
  c.executionCtx.waitUntil(notifyPeople(c.env, appId, space.id));
  return c.body(null, 204);
});

// --- For apps (app token, mounted at /v1/spaces): the SDK's lineform.spaces ---

export const appSpaceRoutes = new Hono<DataEnv>();
appSpaceRoutes.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type"], allowMethods: ["GET", "POST"], maxAge: 86400 }));
appSpaceRoutes.use("*", requireAppToken);

appSpaceRoutes.get("/", async (c) => {
  const claims = c.get("claims");
  const spaces = await spacesOf(c.env.DB, claims.app, claims.sub);
  return c.json({ spaces: spaces.map((s) => ({ ...s, current: s.id === claims.space })) });
});

appSpaceRoutes.post("/", async (c) => {
  const claims = c.get("claims");
  if (!claims.space) throw forbidden('This app has one group. More need "sharing": "groups" in lineform.json');
  const { name } = await parseJson(c.req.raw, z.object({ name: Name }));
  return c.json(await createSpace(c.env.DB, claims.app, claims.sub, name), 201);
});
