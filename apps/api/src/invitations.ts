// Inviting someone who has an account, by email or as a friend (ADR-037). They see it on Home and People, and are in
// the app once they accept. Links and codes are in invites.ts. Leaving an app is here too: it undoes everything
// accepting did, so the person can be invited again.
import { sharingOf } from "@lineform/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { ratedFor } from "./ages";
import { requireAccount } from "./auth";
import { isBlocked } from "./blocks";
import { areConnectedIn, connectBoth, connectOnJoin, liveManifest } from "./connections";
import type { AppEnv, Env, Role } from "./env";
import { ApiError, forbidden, notFound, parseJson } from "./errors";
import { notifyPeople } from "./live";
import { requireCanInvite } from "./members";
import { NAME, pictureUrl } from "./person";
import { privacyIn } from "./privacy";
import { addToSpace, leaveSpace, spaceRole } from "./spaces";

type Waiter = { waitUntil(p: Promise<unknown>): void };
const MAX_WAITING = 100;

/** Inviting again replaces the earlier invitation (say, with another role). */
export async function sendInvitation(db: D1Database, i: { appId: string; spaceId?: string; from: string; to: string; role: "admin" | "member"; connectUs: boolean }) {
  const waiting = await db.prepare("select count(*) as n from app_invitations where from_id = ?").bind(i.from).first<{ n: number }>();
  if (waiting!.n >= MAX_WAITING) throw new ApiError(429, "quota_exceeded", "You have a lot of invitations waiting already");
  await db
    .prepare(
      `insert into app_invitations (id, app_id, space_id, from_id, to_id, role, connect_us) values (?, ?, ?, ?, ?, ?, ?)
       on conflict (app_id, space_id, from_id, to_id) do update set role = excluded.role, connect_us = excluded.connect_us, created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    )
    .bind(crypto.randomUUID(), i.appId, i.spaceId ?? "", i.from, i.to, i.role, i.connectUs ? 1 : 0)
    .run();
}

type Row = {
  id: string; app_id: string; space_id: string; from_id: string; to_id: string; role: "admin" | "member"; connect_us: number; created_at: string;
  app_name: string; icon: string | null; color: string | null; icon_design: string | null; space_name: string | null; name: string; picture: string | null;
};
/** With the other person's name: whoever sent it, or for `side` "to" whoever it's for. Void once the sender has left. */
const SELECT = (side: "from" | "to") => `select i.*, a.name as app_name, a.icon, a.color, a.icon_design, s.name as space_name, ${NAME("p")} as name, p.picture
  from app_invitations i join apps a on a.id = i.app_id join accounts p on p.id = i.${side}_id left join spaces s on s.id = i.space_id
  join app_members sender on sender.app_id = i.app_id and sender.account_id = i.from_id
  where a.taken_down is null and (i.space_id = '' or s.id is not null)`;

/** What accepting would do for this person, or null if there's nothing left to accept. */
async function offer(db: D1Database, i: Row) {
  const inApp = !!(await db.prepare("select 1 from app_members where app_id = ? and account_id = ?").bind(i.app_id, i.to_id).first());
  const alreadyIn = i.space_id ? inApp && !!(await spaceRole(db, i.space_id, i.to_id)) : inApp;
  const connectUs = !!i.connect_us && sharingOf(await liveManifest(db, i.app_id)).see === "connections" && !(await areConnectedIn(db, i.app_id, i.from_id, i.to_id));
  return alreadyIn && !connectUs ? null : { alreadyIn, connectUs, ageRating: (await ratedFor(db, i.app_id, i.to_id)).ageRating, privacy: await privacyIn(db, i.app_id) };
}

const appOf = (r: Row) => ({ id: r.app_id, name: r.app_name, icon: r.icon, color: r.color, iconDesign: r.icon_design ? JSON.parse(r.icon_design) : null });

/** Waiting for an answer in one app, for its owner and admins. */
export async function appInvitations(db: D1Database, appId: string) {
  const { results } = await db.prepare(`${SELECT("to")} and i.app_id = ? order by i.created_at desc`).bind(appId).all<Row>();
  const seen = await Promise.all(results.map(async (r) => ((await offer(db, r)) ? r : null)));
  return seen.filter((r) => r !== null).map((r) => ({ id: r.id, name: r.name, role: r.role, space: r.space_name, at: r.created_at }));
}

export const invitationRoutes = new Hono<AppEnv>();
invitationRoutes.use("*", requireAccount);

invitationRoutes.get("/", async (c) => {
  const db = c.env.DB;
  const me = c.get("account").id;
  const [incoming, outgoing] = await Promise.all([
    db.prepare(`${SELECT("from")} and i.to_id = ? order by i.created_at desc limit 50`).bind(me).all<Row>(),
    db.prepare(`${SELECT("to")} and i.from_id = ? order by i.created_at desc`).bind(me).all<Row>(),
  ]);
  const offers = await Promise.all(incoming.results.map((r) => offer(db, r)));
  const person = (id: string, r: Row) => ({ id, name: r.name, picture: pictureUrl(c.req.url, r.picture) });
  return c.json({
    incoming: incoming.results.flatMap((r, n) => (offers[n] ? [{ id: r.id, app: appOf(r), space: r.space_name, role: r.role, from: person(r.from_id, r), at: r.created_at, ...offers[n] }] : [])),
    outgoing: outgoing.results.map((r) => ({ id: r.id, app: appOf(r), space: r.space_name, to: person(r.to_id, r), at: r.created_at })),
  });
});

/** The answer. `connectUs: false` takes the app without connecting ("connections" apps). Declining isn't announced. */
invitationRoutes.post("/:id", async (c) => {
  const db = c.env.DB;
  const me = c.get("account").id;
  const { accept, connectUs } = await parseJson(c.req.raw, z.object({ accept: z.boolean(), connectUs: z.boolean().default(true) }));
  const i = await db.prepare(`${SELECT("from")} and i.id = ? and i.to_id = ?`).bind(c.req.param("id"), me).first<Row>();
  if (!i) throw notFound("That invitation isn't there any more");
  const drop = () => db.prepare("delete from app_invitations where id = ?").bind(i.id).run();
  if (!accept) {
    await drop();
    return c.json({ joined: false });
  }
  if (await isBlocked(db, me, i.from_id)) throw notFound("That invitation isn't there any more");
  const what = await offer(db, i);
  if (what && !what.alreadyIn) (await ratedFor(db, i.app_id, me)).assert();
  if (what && !what.alreadyIn) {
    // Whoever sent it must still be able to: they may have been made a member, or the app changed how it's shared.
    const role = (await db.prepare("select role from app_members where app_id = ? and account_id = ?").bind(i.app_id, i.from_id).first<{ role: Role }>())!.role;
    const inSpace = i.space_id ? await spaceRole(db, i.space_id, i.from_id) : null;
    if (i.space_id && !inSpace && role === "member") throw forbidden(`${i.name} can't add people to ${i.space_name} any more`);
    await requireCanInvite(db, { id: i.app_id, role }, i.role, inSpace ? { id: i.space_id, name: i.space_name!, role: inSpace } : null);
    const banned = await db.prepare("select 1 from app_bans where app_id = ? and account_id = ?").bind(i.app_id, me).first();
    // Someone removed over a report comes back only if the app's owner or an admin invited them.
    if (banned && role === "member") throw forbidden("You were removed from this app. Its owner can invite you back");
    if (banned) await db.prepare("delete from app_bans where app_id = ? and account_id = ?").bind(i.app_id, me).run();
    if (i.space_id) await addToSpace(db, i.app_id, i.space_id, me, i.role);
    else await db.prepare("insert or ignore into app_members (app_id, account_id, role) values (?, ?, ?)").bind(i.app_id, me, i.role).run();
    await connectOnJoin(db, i.app_id, me, i.from_id, i.space_id || undefined, { connectUs: !!i.connect_us && connectUs });
  }
  await db.prepare("delete from app_asks where app_id = ? and from_id = ?").bind(i.app_id, me).run(); // had they asked a friend for it
  // Both chose it, so it counts even if one had disconnected from the other before.
  if (what?.connectUs && connectUs) await connectBoth(db, me, i.from_id, i.app_id);
  await drop();
  c.executionCtx.waitUntil(notifyPeople(c.env, i.app_id, i.space_id || null));
  return c.json({ joined: true, appId: i.app_id, ...(i.space_id && { spaceId: i.space_id }) });
});

/** Takes one back: whoever sent it, or the app's owner and admins. */
invitationRoutes.delete("/:id", async (c) => {
  const me = c.get("account").id;
  const res = await c.env.DB.prepare(
    `delete from app_invitations where id = ? and (from_id = ? or exists (select 1 from app_members m where m.app_id = app_invitations.app_id and m.account_id = ? and m.role in ('owner', 'admin')))`,
  )
    .bind(c.req.param("id"), me, me)
    .run();
  if (!res.meta.changes) throw notFound("No such invitation");
  return c.body(null, 204);
});

/**
 * Takes someone out of an app: its groups, connections and anything waiting there go too. What they added stays, and so
 * do groups with only them in, in case they come back.
 */
export async function leaveApp(env: Env, ctx: Waiter, appId: string, accountId: string) {
  const db = env.DB;
  const { results: groups } = await db
    .prepare("select s.id, (select count(*) from space_members o where o.space_id = s.id) as people from spaces s join space_members m on m.space_id = s.id and m.account_id = ? where s.app_id = ?")
    .bind(accountId, appId)
    .all<{ id: string; people: number }>();
  await db.batch([
    db.prepare("delete from app_members where app_id = ? and account_id = ?").bind(appId, accountId),
    db.prepare("delete from app_connections where app_id = ? and (a = ? or b = ?)").bind(appId, accountId, accountId),
    db.prepare("delete from connection_requests where app_id = ? and (from_id = ? or to_id = ?)").bind(appId, accountId, accountId),
    db.prepare("delete from introductions where app_id = ? and (account_id = ? or other_id = ?)").bind(appId, accountId, accountId),
    db.prepare("delete from app_invitations where app_id = ? and from_id = ?").bind(appId, accountId),
    db.prepare("delete from app_asks where app_id = ? and to_id = ?").bind(appId, accountId),
    db.prepare("delete from app_permissions where app_id = ? and account_id = ?").bind(appId, accountId),
  ]);
  const shared = groups.filter((g) => g.people > 1);
  for (const g of shared) await leaveSpace(db, appId, g.id, accountId);
  for (const space of [null, ...shared.map((g) => g.id)]) ctx.waitUntil(notifyPeople(env, appId, space));
}
