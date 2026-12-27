// Friends (ADR-036): two people who both agreed, for all of Lineform, with or without an app in common. Friends see each
// other's profiles and can share apps with each other in a tap. Being friends never opens anyone's data in an app: that's
// a connection in the app (connections.ts), which they still ask for there.
import { sharingOf } from "@lineform/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { requireAccount } from "./auth";
import { isBlocked } from "./blocks";
import { connectOnJoin, liveManifest, requestConnection } from "./connections";
import type { AppEnv, Role } from "./env";
import { ApiError, forbidden, invalid, notFound, parseJson } from "./errors";
import { notifyPeople } from "./live";
import { requireCanInvite } from "./members";
import { NAME, ON_PROFILE, pictureUrl } from "./person";
import { NO_PROFILE, standing } from "./profiles";
import { hashToken, randomToken } from "./tokens";

const LINK_PREFIX = "lf_fr_";
const LINK_DAYS = 7;
const MAX_REQUESTS = 100;
const pair = (x: string, y: string) => (x < y ? [x, y] : [y, x]);

export type FriendStatus = "you" | "friends" | "requested" | "incoming" | "none";

export async function areFriends(db: D1Database, x: string, y: string) {
  const [a, b] = pair(x, y);
  return !!(await db.prepare("select 1 from connections where a = ? and b = ? and state = 'friends'").bind(a, b).first());
}

export async function friendStatus(db: D1Database, me: string, other: string): Promise<FriendStatus> {
  if (await areFriends(db, me, other)) return "friends";
  const asked = await db.prepare("select from_id from friend_requests where (from_id = ? and to_id = ?) or (from_id = ? and to_id = ?)").bind(me, other, other, me).first<{ from_id: string }>();
  return !asked ? "none" : asked.from_id === me ? "requested" : "incoming";
}

/** Both agreed. `tell` is whoever hasn't seen it happen. */
async function makeFriends(db: D1Database, x: string, y: string, tell: string) {
  const [a, b] = pair(x, y);
  await db.batch([
    db
      .prepare(
        `insert into connections (a, b, state, new_for) values (?, ?, 'friends', ?)
         on conflict (a, b) do update set state = 'friends', new_for = excluded.new_for, created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where state != 'friends'`,
      )
      .bind(a, b, tell),
    db.prepare("delete from friend_requests where (from_id = ? and to_id = ?) or (from_id = ? and to_id = ?)").bind(x, y, y, x),
    db.prepare("delete from connection_removals where (account_id = ? and other_id = ?) or (account_id = ? and other_id = ?)").bind(x, y, y, x),
  ]);
}

type PersonRow = { id: string; name: string; picture: string | null; at: string };

export const friendRoutes = new Hono<AppEnv>();
friendRoutes.use("*", requireAccount);

/** Everything on the People page about friends: yours, requests, who's asking you for an app, and people you may know. */
friendRoutes.get("/", async (c) => {
  const me = c.get("account").id;
  const db = c.env.DB;
  const other = "case when c.a = ?1 then c.b else c.a end";
  const [friends, requests, asks, known, apps] = await Promise.all([
    db
      .prepare(
        `select p.id, ${NAME("p")} as name, p.picture, c.created_at as at, c.new_for = ?1 as is_new from connections c join accounts p on p.id = ${other}
         where (c.a = ?1 or c.b = ?1) and c.state = 'friends' order by is_new desc, name collate nocase`,
      )
      .bind(me)
      .all<PersonRow & { is_new: number | null }>(),
    db
      .prepare(
        `select p.id, ${NAME("p")} as name, p.picture, r.created_at as at, r.from_id = ?1 as mine from friend_requests r
         join accounts p on p.id = case when r.from_id = ?1 then r.to_id else r.from_id end where r.from_id = ?1 or r.to_id = ?1 order by r.created_at desc`,
      )
      .bind(me)
      .all<PersonRow & { mine: number }>(),
    db
      .prepare(
        `select q.id as ask, q.created_at as at, p.id, ${NAME("p")} as name, p.picture, a.id as app_id, a.name as app_name from app_asks q
         join accounts p on p.id = q.from_id join apps a on a.id = q.app_id join app_members m on m.app_id = a.id and m.account_id = q.to_id
         where q.to_id = ? and not exists (select 1 from app_members x where x.app_id = q.app_id and x.account_id = q.from_id) order by q.created_at desc`,
      )
      .bind(me)
      .all<PersonRow & { ask: string; app_id: string; app_name: string }>(),
    db
      .prepare(
        `select p.id, ${NAME("p")} as name, p.picture, c.created_at as at, a.name as via from connections c join accounts p on p.id = ${other} left join apps a on a.id = c.app_id
         where (c.a = ?1 or c.b = ?1) and c.state = 'known' and p.friend_requests = 1
           and not exists (select 1 from friend_requests r where (r.from_id = ?1 and r.to_id = p.id) or (r.from_id = p.id and r.to_id = ?1))
         order by c.created_at desc limit 12`,
      )
      .bind(me)
      .all<PersonRow & { via: string | null }>(),
    // Apps you both have, as far as their profile says.
    db
      .prepare(
        `select o.account_id as person, a.id, a.name, a.icon, a.color, a.icon_design from connections c join app_members o on o.account_id = ${other}
         join app_members mine on mine.app_id = o.app_id and mine.account_id = ?1 join apps a on a.id = o.app_id join accounts acc on acc.id = o.account_id
         where (c.a = ?1 or c.b = ?1) and c.state = 'friends' and ${ON_PROFILE("a", "o", "acc")}`,
      )
      .bind(me)
      .all<{ person: string; id: string; name: string; icon: string | null; color: string | null; icon_design: string | null }>(),
  ]);
  const person = (r: PersonRow) => ({ id: r.id, name: r.name, picture: pictureUrl(c.req.url, r.picture), at: r.at });
  return c.json({
    friends: friends.results.map((r) => ({
      ...person(r),
      isNew: !!r.is_new,
      apps: apps.results.filter((a) => a.person === r.id).map((a) => ({ id: a.id, name: a.name, icon: a.icon, color: a.color, iconDesign: a.icon_design ? JSON.parse(a.icon_design) : null })),
    })),
    incoming: requests.results.filter((r) => !r.mine).map(person),
    outgoing: requests.results.filter((r) => r.mine).map(person),
    asks: asks.results.map((r) => ({ askId: r.ask, ...person(r), app: { id: r.app_id, name: r.app_name } })),
    suggestions: known.results.map((r) => ({ ...person(r), via: r.via })),
  });
});

/** You've seen who your new friends are. */
friendRoutes.post("/seen", async (c) => {
  await c.env.DB.prepare("update connections set new_for = null where new_for = ?").bind(c.get("account").id).run();
  return c.body(null, 204);
});

/** Asks someone whose profile you can see. If they'd already asked you, you're friends. */
friendRoutes.post("/requests", async (c) => {
  const me = c.get("account").id;
  const db = c.env.DB;
  const { to } = await parseJson(c.req.raw, z.object({ to: z.string().min(1).max(64) }));
  if (to === me) throw invalid("That's you");
  const status = await standing(db, me, to);
  if (!status) throw notFound(NO_PROFILE);
  if (status === "friends" || status === "requested") return c.json({ status });
  if (status === "incoming") {
    await makeFriends(db, me, to, to);
    return c.json({ status: "friends" });
  }
  if (!(await db.prepare("select 1 from accounts where id = ? and friend_requests = 1").bind(to).first())) throw forbidden("They only add friends with a link");
  const sent = await db.prepare("select count(*) as n from friend_requests where from_id = ?").bind(me).first<{ n: number }>();
  if (sent!.n >= MAX_REQUESTS) throw new ApiError(429, "quota_exceeded", "You have a lot of requests waiting already");
  await db.prepare("insert or ignore into friend_requests (from_id, to_id) values (?, ?)").bind(me, to).run();
  return c.json({ status: "requested" });
});

friendRoutes.post("/requests/:from/accept", async (c) => {
  const me = c.get("account").id;
  const from = c.req.param("from");
  if ((await friendStatus(c.env.DB, me, from)) !== "incoming") throw notFound("No request from them");
  await makeFriends(c.env.DB, me, from, from);
  return c.json({ status: "friends" });
});

/** Declines a request to you, or cancels one you sent. They aren't told. */
friendRoutes.delete("/requests/:other", async (c) => {
  const me = c.get("account").id;
  const other = c.req.param("other");
  const res = await c.env.DB.prepare("delete from friend_requests where (from_id = ? and to_id = ?) or (from_id = ? and to_id = ?)").bind(me, other, other, me).run();
  if (!res.meta.changes) throw notFound("No request between you");
  return c.body(null, 204);
});

// --- Your link (also a QR code): whoever opens it can become your friend. You shared it, so that's your yes. ---

friendRoutes.post("/link", async (c) => {
  const me = c.get("account").id;
  const token = randomToken(LINK_PREFIX);
  const expiresAt = new Date(Date.now() + LINK_DAYS * 86400_000).toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare("delete from friend_links where account_id = ? and expires_at < ?").bind(me, new Date().toISOString()),
    c.env.DB.prepare("insert into friend_links (token_hash, account_id, expires_at) values (?, ?, ?)").bind(await hashToken(token), me, expiresAt),
  ]);
  return c.json({ url: `${new URL(c.req.url).origin}/friend/${token}`, expiresAt }, 201);
});

/** Turns off every link you've shared. */
friendRoutes.delete("/links", async (c) => {
  await c.env.DB.prepare("delete from friend_links where account_id = ?").bind(c.get("account").id).run();
  return c.body(null, 204);
});

async function linkOwner(db: D1Database, token: string, me: string) {
  const row = await db
    .prepare(`select p.id, ${NAME("p")} as name, p.picture from friend_links l join accounts p on p.id = l.account_id where l.token_hash = ? and l.expires_at > ?`)
    .bind(await hashToken(token), new Date().toISOString())
    .first<{ id: string; name: string; picture: string | null }>();
  if (!row || (await isBlocked(db, me, row.id))) throw notFound("That link has expired or was turned off. Ask for a new one");
  return row;
}

friendRoutes.get("/link/:token", async (c) => {
  const me = c.get("account").id;
  const p = await linkOwner(c.env.DB, c.req.param("token"), me);
  return c.json({ id: p.id, name: p.name, picture: pictureUrl(c.req.url, p.picture), friend: p.id === me ? "you" : await friendStatus(c.env.DB, me, p.id) });
});

friendRoutes.post("/link/:token", async (c) => {
  const me = c.get("account").id;
  const p = await linkOwner(c.env.DB, c.req.param("token"), me);
  if (p.id === me) throw invalid("That's your own link");
  await makeFriends(c.env.DB, me, p.id, p.id);
  return c.json({ id: p.id, status: "friends" });
});

// --- Asking a friend for an app on their profile ---

friendRoutes.post("/asks", async (c) => {
  const me = c.get("account").id;
  const db = c.env.DB;
  const { personId, appId } = await parseJson(c.req.raw, z.object({ personId: z.string().min(1).max(64), appId: z.string().min(1).max(64) }));
  if (!(await areFriends(db, me, personId))) throw notFound(NO_PROFILE);
  const app = await db
    .prepare(`select a.id, m.role from apps a join app_members m on m.app_id = a.id and m.account_id = ? join accounts acc on acc.id = m.account_id where a.id = ? and ${ON_PROFILE("a", "m", "acc")}`)
    .bind(personId, appId)
    .first<{ id: string; role: Role }>();
  if (!app) throw notFound("That app isn't on their profile");
  if (await db.prepare("select 1 from app_members where app_id = ? and account_id = ?").bind(appId, me).first()) throw new ApiError(409, "conflict", "You already have it");
  await requireCanInvite(db, app, "member"); // asking someone who can't share it would go nowhere
  await db.prepare("insert or ignore into app_asks (id, app_id, from_id, to_id) values (?, ?, ?, ?)").bind(crypto.randomUUID(), appId, me, personId).run();
  return c.json({ status: "asked" }, 201);
});

friendRoutes.post("/asks/:id", async (c) => {
  const me = c.get("account").id;
  const db = c.env.DB;
  const { share } = await parseJson(c.req.raw, z.object({ share: z.boolean() }));
  const ask = await db.prepare("select id, app_id, from_id from app_asks where id = ? and to_id = ?").bind(c.req.param("id"), me).first<{ id: string; app_id: string; from_id: string }>();
  if (!ask) throw notFound("No such request");
  if (share) {
    const app = await db.prepare("select app_id as id, role from app_members where app_id = ? and account_id = ?").bind(ask.app_id, me).first<{ id: string; role: Role }>();
    if (!app) throw notFound("You don't have that app any more");
    await requireCanInvite(db, app, "member");
    if (await db.prepare("select 1 from app_bans where app_id = ? and account_id = ?").bind(app.id, ask.from_id).first()) throw forbidden("They were removed from this app. Its owner can add them back");
    // In a "groups" app they start with a group of their own; joining yours takes an invite.
    const added = await db.prepare("insert or ignore into app_members (app_id, account_id, role) values (?, ?, 'member')").bind(app.id, ask.from_id).run();
    if (added.meta.changes) {
      await connectOnJoin(db, app.id, ask.from_id, null);
      // Sharing the app isn't sharing your data in it: in a "connections" app they get a request to connect.
      if (sharingOf(await liveManifest(db, app.id)).see === "connections") await requestConnection(db, me, ask.from_id, app.id);
      c.executionCtx.waitUntil(notifyPeople(c.env, app.id));
    }
  }
  await db.prepare("delete from app_asks where id = ?").bind(ask.id).run();
  return c.json({ shared: share });
});

/** Not someone you want suggested. */
friendRoutes.delete("/suggestions/:id", async (c) => {
  const [a, b] = pair(c.get("account").id, c.req.param("id"));
  await c.env.DB.prepare("update connections set state = 'hidden' where a = ? and b = ? and state = 'known'").bind(a, b).run();
  return c.body(null, 204);
});

/** Stops being friends, for both. What you share inside apps stays as it is; blocking ends that too. They aren't told. */
friendRoutes.delete("/:id", async (c) => {
  const me = c.get("account").id;
  const [a, b] = pair(me, c.req.param("id"));
  const res = await c.env.DB.prepare("update connections set state = 'hidden', new_for = null where a = ? and b = ? and state = 'friends'").bind(a, b).run();
  if (!res.meta.changes) throw notFound("Not one of your friends");
  await c.env.DB.prepare("delete from app_asks where (from_id = ? and to_id = ?) or (from_id = ? and to_id = ?)").bind(a, b, b, a).run();
  return c.body(null, 204);
});
