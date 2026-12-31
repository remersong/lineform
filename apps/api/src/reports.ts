// Reports (ADR-035): about someone in an app, and optionally one item of theirs. They go to the app's owner and admins,
// who can remove the item or the person, and always to Lineform's moderators. One about the people who run the app goes
// to the moderators only. The app's makers aren't told who reported.
import { capabilitiesOf, sharingOf } from "@lineform/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { appForMember } from "./apps";
import { contentOf, ratingOf, type Said } from "./ages";
import { requireAccount } from "./auth";
import { itemForReport, removeReportedItem } from "./data";
import type { Account, AppEnv, Env, Role } from "./env";
import { ApiError, forbidden, invalid, notFound, parseJson } from "./errors";
import { leaveApp } from "./invitations";
import { NAME, NAMELESS, pictureUrl, removePicture, SHARES_NAME } from "./person";
import { NO_PROFILE, standing } from "./profiles";
import { requireSpace, sessionSpace } from "./spaces";
import { liveManifest } from "./connections";

const MAX_OPEN_PER_PERSON = 50;
const Reason = z.enum(["harassment", "inappropriate", "spam", "age", "other"]) /* age: an app's rating is too low */;
const Details = z.string().trim().max(1000).optional();

async function assertNotFlooding(db: D1Database, me: string) {
  const open = await db.prepare("select count(*) as n from reports where reporter_id = ? and platform_open = 1").bind(me).first<{ n: number }>();
  if (open!.n >= MAX_OPEN_PER_PERSON) throw new ApiError(429, "quota_exceeded", "You've sent a lot of reports. They'll be looked at first");
}

/** Reporting a profile (ADR-036): no app is involved, so only Lineform's moderators see it. */
export const profileReportRoutes = new Hono<AppEnv>();
profileReportRoutes.post("/:id/reports", requireAccount, async (c) => {
  const me = c.get("account").id;
  const db = c.env.DB;
  const id = c.req.param("id");
  const body = await parseJson(c.req.raw, z.object({ reason: Reason, details: Details }));
  if (id === me) throw invalid("That's you");
  if (!(await standing(db, me, id))) throw notFound(NO_PROFILE);
  await assertNotFlooding(db, me);
  const p = (await db.prepare(`select ${NAME("accounts")} as name, about, picture from accounts where id = ?`).bind(id).first<{ name: string; about: string | null; picture: string | null }>())!;
  const copy = JSON.stringify({ name: p.name, ...(p.about && { about: p.about }), ...(p.picture && { picture: pictureUrl(c.req.url, p.picture) }) });
  await db
    .prepare("insert into reports (id, reporter_id, person_id, reason, details, collection, item, about_makers) values (?, ?, ?, ?, ?, 'profile', ?, 1)")
    .bind(crypto.randomUUID(), me, id, body.reason, body.details || null, copy)
    .run();
  return c.json({ reported: true }, 201);
});

/** Lineform's moderators: account emails in the MODERATORS secret, separated by commas. */
export const isModerator = (env: Env, account: Account) =>
  (env.MODERATORS ?? "").split(",").some((e) => e.trim() && e.trim().toLowerCase() === account.email.toLowerCase());

/** A report about an app itself. Only Lineform sees it. `from`: nobody, when it's a guest (ADR-047). */
async function reportApp(db: D1Database, appId: string, from: string | null, body: { reason: z.infer<typeof Reason>; details?: string }) {
  const app = (await db
    .prepare("select a.name, a.min_age, a.maker_contains, d.number, m.account_id as maker from apps a join app_members m on m.app_id = a.id and m.role = 'owner' left join deployments d on d.id = a.live_deployment_id where a.id = ?")
    .bind(appId)
    .first<Said & { name: string; number: number | null; maker: string }>())!;
  // What the moderators judge it by, as it was: they can't open other people's apps.
  const manifest = await liveManifest(db, appId);
  const { connects, services } = capabilitiesOf(manifest);
  const rating = ratingOf(manifest, app);
  const { contains = [] } = contentOf(manifest, app);
  const copy = JSON.stringify({ name: app.name, version: app.number, ageRating: rating ? `${rating}+${contains.length ? ` (${contains.join(", ")})` : ""}` : "not rated", ...(connects.length && { connectsTo: connects.join(", ") }), ...(services.length && { services: services.join(", ") }) });
  await db
    .prepare("insert into reports (id, app_id, reporter_id, person_id, reason, details, collection, item, about_makers, about_app) values (?, ?, ?, ?, ?, ?, 'app', ?, 1, 1)")
    .bind(crypto.randomUUID(), appId, from, app.maker, body.reason, body.details || null, copy)
    .run();
}
export const ReportBody = z.object({ reason: Reason, details: Details });
export async function reportAppAsGuest(db: D1Database, appId: string, body: z.infer<typeof ReportBody>) {
  const open = await db.prepare("select count(*) as n from reports where app_id = ? and reporter_id is null and platform_open = 1").bind(appId).first<{ n: number }>();
  if (open!.n < MAX_OPEN_PER_PERSON) await reportApp(db, appId, null, body); // plenty to go on by then
}

export const appReportRoutes = new Hono<AppEnv>();
appReportRoutes.use("/:appId/reports", requireAccount);

appReportRoutes.post("/:appId/reports", async (c) => {
  const me = c.get("account").id;
  const db = c.env.DB;
  const app = await appForMember(db, c.req.param("appId"), me);
  const body = await parseJson(
    c.req.raw,
    // About the app itself (only Lineform sees it), or about someone in it.
    z.union([z.object({ app: z.literal(true), reason: Reason, details: Details }), z.object({
      personId: z.string().min(1).max(64),
      reason: Reason,
      details: Details,
      item: z.object({ collection: z.string().max(40), id: z.string().max(64) }).optional(),
      spaceId: z.string().max(64).optional(),
    })]),
  );
  if ("app" in body) {
    // Your own copy of someone's app: it's theirs that's reported.
    const about = app.role === "owner" ? app.copied_from : app.id;
    if (!about) throw invalid("That's your app");
    await assertNotFlooding(db, me);
    await reportApp(db, about, me, body);
    return c.json({ reported: true }, 201);
  }
  if (body.personId === me) throw invalid("That's you");
  const person = await db.prepare("select role from app_members where app_id = ? and account_id = ?").bind(app.id, body.personId).first<{ role: Role }>();
  if (!person && !body.item) throw notFound("They're not in this app");
  await assertNotFlooding(db, me);

  let item: { data: string } | null = null;
  let space: { id: string; role: Role } | null = null;
  if (body.item) {
    const manifest = await liveManifest(db, app.id);
    if (sharingOf(manifest).groups === "spaces") space = body.spaceId ? await requireSpace(db, app.id, body.spaceId, me) : await sessionSpace(db, app.id, me);
    item = await itemForReport(db, { app: app.id, env: "prod", sub: me, role: space?.role ?? app.role, space: space?.id }, manifest, body.item.collection, body.item.id, body.personId);
  }
  await db
    .prepare("insert into reports (id, app_id, space_id, reporter_id, person_id, reason, details, collection, doc_id, item, about_makers) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), app.id, space?.id ?? "", me, body.personId, body.reason, body.details || null, body.item?.collection ?? null, body.item?.id ?? null, item?.data ?? null, person && person.role !== "member" ? 1 : 0)
    .run();
  return c.json({ reported: true }, 201);
});

type Row = {
  id: string; app_id: string | null; app_name: string | null; space_id: string; person_id: string; person_name: string; person_known: number; reporter_name: string | null; reason: string; details: string | null;
  collection: string | null; doc_id: string | null; item: string | null; about_makers: number; about_app: number; mine: number; status: string; platform_open: number; created_at: string;
};
/** Reports someone may handle, for apps they run. Bind their id twice. */
const MINE = `(r.about_makers = 0 and r.person_id != ? and exists (select 1 from app_members m where m.app_id = r.app_id and m.account_id = ? and m.role in ('owner', 'admin')))`;
const SELECT = `select r.*, ${MINE} as mine, a.name as app_name, ${NAME("p")} as person_name, ${SHARES_NAME("r.app_id", "r.person_id")} as person_known, ${NAME("q")} as reporter_name
  from reports r left join apps a on a.id = r.app_id join accounts p on p.id = r.person_id left join accounts q on q.id = r.reporter_id`;

export const reportRoutes = new Hono<AppEnv>();
reportRoutes.use("*", requireAccount);

/** Open reports: from the apps you run, or for a moderator everything Lineform hasn't dealt with. */
reportRoutes.get("/", async (c) => {
  const account = c.get("account");
  const moderator = isModerator(c.env, account);
  const { results } = await (moderator
    ? c.env.DB.prepare(`${SELECT} where r.platform_open = 1 or (r.status = 'open' and ${MINE}) order by r.created_at desc limit 200`)
    : c.env.DB.prepare(`${SELECT} where r.status = 'open' and ${MINE} order by r.created_at desc limit 200`)
  )
    .bind(account.id, account.id, account.id, account.id)
    .all<Row>();
  return c.json({
    moderator,
    reports: results.map((r) => ({
      id: r.id,
      app: r.app_id ? { id: r.app_id, name: r.app_name } : null, // null: their profile
      person: { id: r.person_id, name: moderator || r.person_known ? r.person_name : NAMELESS },
      reason: r.reason,
      details: r.details,
      item: r.item && r.collection ? { collection: r.collection, id: r.doc_id, data: JSON.parse(r.item) } : null,
      aboutMakers: !!r.about_makers,
      aboutApp: !!r.about_app,
      status: r.status,
      at: r.created_at,
      ...(moderator && { reportedBy: r.reporter_name }),
    })),
  });
});

/** Deals with a report: removes the item, removes the person from the app (links won't let them back in), or dismisses it. */
reportRoutes.post("/:id", async (c) => {
  const account = c.get("account");
  const db = c.env.DB;
  const { action } = await parseJson(c.req.raw, z.object({ action: z.enum(["remove_item", "remove_person", "dismiss", "rate_16", "rate_18", "take_down_app", "close_account"]) }));
  const moderator = isModerator(c.env, account);
  const r = await db.prepare(`${SELECT} where r.id = ? and (? = 1 or ${MINE})`).bind(account.id, account.id, c.req.param("id"), moderator ? 1 : 0, account.id, account.id).first<Row>();
  if (!r) throw notFound("No such report");
  if (action === "rate_16" || action === "rate_18") {
    if (!moderator) throw forbidden("Only Lineform's moderators can do that");
    if (!r.app_id) throw invalid("This report isn't about an app");
    await db.prepare("update apps set min_age = ? where id = ?").bind(action === "rate_16" ? 16 : 18, r.app_id).run();
  }
  if (action === "take_down_app" || action === "close_account") {
    if (!moderator) throw forbidden("Only Lineform's moderators can do that");
    if (action === "close_account") await closeAccount(c.env, r.person_id);
    else if (!r.app_id) throw invalid("This report isn't about an app");
    else await takeDown(db, r.app_id);
  }
  if (r.about_app && (action === "remove_item" || action === "remove_person")) throw invalid("This report is about the app itself");
  if (action === "remove_item") {
    if (!r.app_id) await db.batch([...removePicture(db, r.person_id), db.prepare("update accounts set about = null where id = ?").bind(r.person_id)]);
    else if (!r.collection || !r.doc_id) throw invalid("This report isn't about an item");
    else await removeReportedItem(c.env, c.executionCtx, { app: r.app_id, env: "prod", space: r.space_id || undefined }, r.collection, r.doc_id, r.person_id);
  }
  if (action === "remove_person") {
    if (!r.app_id) throw invalid("This report isn't about an app");
    const role = (await db.prepare("select role from app_members where app_id = ? and account_id = ?").bind(r.app_id, r.person_id).first<{ role: Role }>())?.role;
    if (role === "owner") throw forbidden("They own the app, so they can't be removed from it");
    await db.prepare("insert or ignore into app_bans (app_id, account_id) values (?, ?)").bind(r.app_id, r.person_id).run();
    await leaveApp(c.env, c.executionCtx, r.app_id, r.person_id);
  }
  const status = { remove_item: "item_removed", remove_person: "person_removed", dismiss: "dismissed", take_down_app: "app_taken_down", close_account: "account_closed", rate_16: "rated", rate_18: "rated" }[action];
  // An app's own answer leaves it on Lineform's list. A moderator closes it there, and dismissing it there leaves it to the app.
  await db
    .prepare("update reports set status = ?, platform_open = ? where id = ?")
    .bind(r.mine || action !== "dismiss" ? status : r.status, moderator ? 0 : r.platform_open, r.id)
    .run();
  return c.json({ status });
});

// --- Taking down apps and closing accounts (ADR-046) ---

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/** Nobody can open it, its server and jobs stop, and its invites and profile entries go. The owner can still get a copy or delete it. */
async function takeDown(db: D1Database, appId: string) {
  await db.batch([
    // With people's own copies that still run its code (ADR-053).
    db.prepare(`update apps set taken_down = 'app', taken_down_at = ${NOW} where id = ?1 or (copied_from = ?1 and taken_down is null and live_deployment_id in (select id from deployments where files_of is not null))`).bind(appId),
    db.prepare("update reports set platform_open = 0, status = 'app_taken_down' where app_id = ? and about_app = 1 and platform_open = 1").bind(appId),
  ]);
}

/** Signs them out everywhere, for good unless it's undone, and takes down the apps they own. */
export async function closeAccount(env: Env, id: string, why: "age" | null = null) {
  const db = env.DB;
  const them = await db.prepare("select email from accounts where id = ?").bind(id).first<{ email: string }>();
  if (them && isModerator(env, { email: them.email } as Account)) throw forbidden("They're one of Lineform's moderators");
  await db.batch([
    db.prepare(`update accounts set closed_at = ${NOW}, closed_for = ? where id = ?`).bind(why, id),
    db.prepare("delete from sessions where account_id = ?").bind(id),
    db.prepare(`update access_tokens set revoked_at = ${NOW} where account_id = ? and revoked_at is null`).bind(id),
    db.prepare(`update apps set taken_down = 'account', taken_down_at = ${NOW} where owner_type = 'account' and owner_id = ? and taken_down is null`).bind(id),
  ]);
}

export const moderationRoutes = new Hono<AppEnv>();
moderationRoutes.use("*", requireAccount, async (c, next) => {
  if (!isModerator(c.env, c.get("account"))) throw notFound();
  await next();
});

/** What's been taken down or closed, so it can be undone. */
moderationRoutes.get("/", async (c) => {
  const [apps, accounts, rated] = await Promise.all([
    c.env.DB.prepare(`select a.id, a.name, a.taken_down_at as at, ${NAME("o")} as owner from apps a join accounts o on o.id = a.owner_id where a.taken_down = 'app' order by a.taken_down_at desc limit 200`).all(),
    c.env.DB.prepare(`select a.id, ${NAME("a")} as name, a.closed_at as at, a.closed_for as why from accounts a where a.closed_at is not null order by a.closed_at desc limit 200`).all(),
    c.env.DB.prepare(`select a.id, a.name, a.min_age as age, ${NAME("o")} as owner from apps a join accounts o on o.id = a.owner_id where a.min_age is not null order by a.name limit 200`).all(),
  ]);
  return c.json({ apps: apps.results, accounts: accounts.results, rated: rated.results });
});

/** Undoes a takedown or a closed account. The person signs in again; connected tools have to be connected again. */
moderationRoutes.post("/restore", async (c) => {
  const body = await parseJson(c.req.raw, z.union([z.object({ ratedAppId: z.string() }), z.object({ appId: z.string() }), z.object({ accountId: z.string() })]));
  const db = c.env.DB;
  if ("ratedAppId" in body) {
    await db.prepare("update apps set min_age = null where id = ?").bind(body.ratedAppId).run(); // back to what its maker says
  } else if ("appId" in body) {
    // Still down if its owner's account is closed.
    await db.prepare("update apps set taken_down = iif((select closed_at from accounts where id = owner_id) is null, null, 'account') where (id = ?1 or copied_from = ?1) and taken_down = 'app'").bind(body.appId).run();
  } else {
    await db.batch([
      db.prepare("update accounts set closed_at = null, closed_for = null where id = ?").bind(body.accountId),
      db.prepare("update apps set taken_down = null, taken_down_at = null where owner_type = 'account' and owner_id = ? and taken_down = 'account'").bind(body.accountId),
    ]);
  }
  return c.json({ restored: true });
});

/** Someone wrote to say they gave the wrong birth month: they're asked again the next time they open Lineform (ADR-052). */
moderationRoutes.post("/age", async (c) => {
  const { email } = await parseJson(c.req.raw, z.object({ email: z.email() }));
  const r = await c.env.DB.prepare("update accounts set born = null where lower(email) = ?").bind(email.toLowerCase()).run();
  if (!r.meta.changes) throw notFound("No account with that email");
  return c.json({ asked: true });
});
