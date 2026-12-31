// Sharing (G2/G3): who's in an app, and invite links. Roles: owner (one, can't be removed), admin (manages the app and
// can change anything), member (uses the app; access modes decide what they see). docs/api.md
import { Hono, type Context } from "hono";
import { z } from "zod";
import { sharingOf } from "@lineform/contracts";
import { isBlocked } from "./blocks";
import { appSharing, assertCanShare, liveManifest } from "./connections";
import { appInvitations, leaveApp, sendInvitation } from "./invitations";
import { peopleFor } from "./people";
import { areFriends } from "./friends";
import { answerJoinRequest, createInvite, findInvite, inviteView, joinRequests, joinWithInvite, type JoinResult } from "./invites";
import { requireSpace, sessionSpace, spaceRole, type Space } from "./spaces";
import { appForMember, requireAdmin } from "./apps";
import { requireAccount } from "./auth";
import { manifestFor, requireAppToken, type DataEnv } from "./data";
import { cors } from "hono/cors";
import type { AppEnv } from "./env";
import { ApiError, forbidden, invalid, notFound, parseJson } from "./errors";
import { NAME, NAMELESS, SHARES_NAME, SHOWS_NAME } from "./person";
import { noteActivity } from "./privacy";

const Role = z.enum(["admin", "member"]);

export const memberRoutes = new Hono<AppEnv>();
memberRoutes.use("/:appId/members", requireAccount);
memberRoutes.use("/:appId/members/*", requireAccount);
memberRoutes.use("/:appId/invites", requireAccount);
memberRoutes.use("/:appId/invites/*", requireAccount);

type MemberRow = { account_id: string; name: string; known: number; role: string; added_at: string };
// No emails, and names only of people who share theirs with the app or whom you know (ADR-053). Running an app doesn't say who uses it.
const toMember = (r: MemberRow) => ({ accountId: r.account_id, name: r.known ? r.name : NAMELESS, role: r.role, addedAt: r.added_at });

async function listMembers(db: D1Database, appId: string, me: string) {
  const { results } = await db
    .prepare(
      `select m.account_id, ${NAME("a")} as name, ${SHOWS_NAME("m.app_id", "m.account_id", "?2")} as known, m.role, m.added_at from app_members m join accounts a on a.id = m.account_id
       where m.app_id = ?1 order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, m.added_at`,
    )
    .bind(appId, me)
    .all<MemberRow>();
  return results.map(toMember);
}

memberRoutes.get("/:appId/members", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  return c.json({ members: await listMembers(c.env.DB, app.id, c.get("account").id) });
});

// Inviting someone who already has an account. Otherwise, send them an invite link.
memberRoutes.post("/:appId/members", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  const me = c.get("account").id;
  // By email, or one of your friends in a tap.
  const body = await parseJson(
    c.req.raw,
    z.union([
      z.object({ email: z.email().transform((e) => e.toLowerCase()), role: Role, spaceId: z.string().max(64).optional(), connectUs: z.boolean().optional() }),
      z.object({ accountId: z.string().min(1), role: Role, spaceId: z.string().max(64).optional(), connectUs: z.boolean().optional() }),
    ]),
  );
  const role = body.role;
  const rules = await appSharing(c.env.DB, app.id);
  const space = rules.groups === "spaces" ? await spaceForRequest(c.env.DB, app.id, me, body.spaceId) : null;
  await requireCanInvite(c.env.DB, app, role, space);
  let account: { id: string } | null;
  if ("accountId" in body) {
    if (!(await areFriends(c.env.DB, me, body.accountId))) throw notFound("Not one of your friends");
    account = { id: body.accountId };
  } else {
    account = await c.env.DB.prepare("select id from accounts where lower(email) = ?").bind(body.email).first<{ id: string }>();
    if (!account) throw notFound("No account with that email yet. Send them an invite link instead.");
  }
  if (await isBlocked(c.env.DB, me, account.id)) throw notFound("They can't be added directly. Send them an invite link instead.");
  // Someone removed over a report comes back only if the app's owner or an admin adds them.
  if (app.role === "member" && (await c.env.DB.prepare("select 1 from app_bans where app_id = ? and account_id = ?").bind(app.id, account.id).first())) throw forbidden("They were removed from this app");
  // They're in once they accept (invitations.ts). In a "connections" app a member can't see who else has it, so inviting
  // someone who does looks the same: it becomes an invitation to connect.
  if (space) {
    if (await spaceRole(c.env.DB, space.id, account.id)) throw new ApiError(409, "conflict", `They're already in ${space.name}`);
  } else if (rules.see !== "connections" || app.role !== "member" || account.id === me) {
    const existing = await c.env.DB.prepare("select role from app_members where app_id = ? and account_id = ?").bind(app.id, account.id).first<{ role: string }>();
    if (existing) throw new ApiError(409, "conflict", `They're already in this app (${existing.role})`);
  }
  await sendInvitation(c.env.DB, { appId: app.id, spaceId: space?.id, from: me, to: account.id, role, connectUs: body.connectUs !== false });
  return c.json({ invited: true, ...(app.role !== "member" && { members: await listMembers(c.env.DB, app.id, me) }) }, 201);
});

/** Invitations nobody has answered yet. */
memberRoutes.get("/:appId/invitations", requireAccount, async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  return c.json({ invitations: await appInvitations(c.env.DB, app.id) });
});

memberRoutes.patch("/:appId/members/:accountId", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const { role } = await parseJson(c.req.raw, z.object({ role: Role }));
  const target = await c.env.DB.prepare("select role from app_members where app_id = ? and account_id = ?").bind(app.id, c.req.param("accountId")).first<{ role: string }>();
  if (!target) throw notFound("Not in this app");
  if (target.role === "owner") throw forbidden("The owner's role can't change");
  await c.env.DB.prepare("update app_members set role = ? where app_id = ? and account_id = ?").bind(role, app.id, c.req.param("accountId")).run();
  if (role !== target.role) await c.env.DB.batch(noteActivity(c.env.DB, app.id, c.get("account").id, role === "admin" ? "admin" : "not_admin"));
  return c.json({ members: await listMembers(c.env.DB, app.id, c.get("account").id) });
});

// Admins remove people; anyone can remove themselves (leave). The owner can't be removed.
memberRoutes.delete("/:appId/members/:accountId", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  const targetId = c.req.param("accountId") === "me" ? me : c.req.param("accountId");
  if (targetId !== me) requireAdmin(app);
  const target = await c.env.DB.prepare("select role from app_members where app_id = ? and account_id = ?").bind(app.id, targetId).first<{ role: string }>();
  if (!target) throw notFound("Not in this app");
  if (target.role === "owner") throw forbidden("The owner can't leave or be removed. Delete the app instead.");
  await leaveApp(c.env, c.executionCtx, app.id, targetId);
  if (targetId !== me) await c.env.DB.batch(noteActivity(c.env.DB, app.id, me, "removed"));
  return c.body(null, 204);
});

/**
 * Bringing people in: owners and admins can add anyone in any role; other members can add members when the app lets
 * everyone invite ("sharing" → invite, the default). Solo apps can't be shared with members at all.
 */
export async function requireCanInvite(db: D1Database, app: { id: string; role: string }, role: "admin" | "member", space?: Space | null) {
  await assertCanShare(db, app.id, role);
  const mine = space ? space.role : app.role;
  if (mine === "owner" || mine === "admin") return;
  if (role !== "member" || (await appSharing(db, app.id)).invite !== "everyone") throw forbidden("Only the app's owners and admins can add people");
}

/** The people someone can see in the app (people.ts), with how they stand with each: no emails. Used by the shell's people screens. */
memberRoutes.get("/:appId/people", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  const manifest = await liveManifest(c.env.DB, app.id);
  const rules = sharingOf(manifest);
  // "spaces" apps: the space asked for (?space=), else the one the person is in now.
  const space = rules.groups === "spaces" ? await spaceForRequest(c.env.DB, app.id, me, c.req.query("space")) : null;
  const role = space ? space.role : app.role;
  return c.json({
    people: await peopleFor(c.env.DB, { app: app.id, env: "prod", sub: me, role, space: space?.id }, rules, manifest, { friends: true, requestUrl: c.req.url }),
    canInvite: rules.groups !== "none" && (role === "owner" || role === "admin" || rules.invite === "everyone"),
    /** Whether connecting means something in this app: its people screen offers it, and its invites have the switch. */
    connections: rules.inApp,
    connectUs: rules.see === "connections",
    /** With "choose": ["sharer"], invites can say whether joining connects with everyone or just the sharer. */
    sharerChooses: rules.choose.includes("sharer") && rules.connect !== "none",
    ...(space && { space: { id: space.id, name: space.name } }),
  });
});

async function spaceForRequest(db: D1Database, appId: string, me: string, requested: string | undefined) {
  if (requested) return requireSpace(db, appId, requested, me);
  return sessionSpace(db, appId, me);
}

// --- Who's in the app, for the app itself (app token; mounted at /v1/members) ---
// Every member can see the others' names and roles, so shared apps can show who wrote what. No email addresses.
export const appMemberRoutes = new Hono<DataEnv>();
appMemberRoutes.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type"], allowMethods: ["GET"], maxAge: 86400 }));
appMemberRoutes.use("*", requireAppToken);

/** Requests to connect involving the person using the app, made in this app (lineform.people.requests()). */
appMemberRoutes.get("/requests", async (c) => {
  const claims = c.get("claims");
  const { results } = await c.env.DB.prepare(
    `select r.from_id, r.to_id, r.created_at, a.display_name, a.email, ${SHARES_NAME("r.app_id", "a.id")} as shares from connection_requests r
     join accounts a on a.id = case when r.from_id = ? then r.to_id else r.from_id end
     where r.app_id = ? and (r.from_id = ? or r.to_id = ?) order by r.created_at desc`,
  )
    .bind(claims.sub, claims.app, claims.sub, claims.sub)
    .all<{ from_id: string; to_id: string; created_at: string; display_name: string | null; email: string; shares: number }>();
  const shape = (r: (typeof results)[number]) => ({ id: r.from_id === claims.sub ? r.to_id : r.from_id, name: r.shares ? r.display_name?.trim() || r.email.split("@")[0]! : NAMELESS, at: r.created_at });
  return c.json({ incoming: results.filter((r) => r.to_id === claims.sub).map(shape), outgoing: results.filter((r) => r.from_id === claims.sub).map(shape) });
});

appMemberRoutes.get("/", async (c) => {
  const claims = c.get("claims");
  // connection: how the person using the app stands with each member ("connected", "requested", …).
  const manifest = await manifestFor(c.env.DB, claims);
  return c.json({ members: await peopleFor(c.env.DB, claims, sharingOf(manifest), manifest, { requestUrl: c.req.url, forApp: true }) });
});

// --- Invite links (invites.ts) ---

memberRoutes.use("/:appId/join-requests", requireAccount);
memberRoutes.use("/:appId/join-requests/*", requireAccount);

memberRoutes.post("/:appId/invites", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  const body = await parseJson(
    c.req.raw,
    z.object({
      role: Role,
      expiresInDays: z.number().int().min(1).max(30).default(7),
      maxUses: z.number().int().min(1).max(100).optional(),
      spaceId: z.string().max(64).optional(),
      ownSpace: z.boolean().optional(),
      connect: z.enum(["everyone", "sharer"]).optional(),
      connectUs: z.boolean().optional(),
      code: z.boolean().optional(),
      needsApproval: z.boolean().optional(),
    }),
  );
  const rules = await appSharing(c.env.DB, app.id);
  if (body.connect && !rules.choose.includes("sharer")) throw invalid('This app decides connections itself (add "choose": ["sharer"] to its sharing to let people pick)');
  // In "spaces" apps a link brings people into one space (the one asked for, else the inviter's current one), or, with
  // ownSpace, gives them the app with a space of their own (sharing the app, not your data).
  const space = rules.groups === "spaces" && !body.ownSpace ? await spaceForRequest(c.env.DB, app.id, account.id, body.spaceId) : null;
  await requireCanInvite(c.env.DB, app, body.role, space);
  const invite = await createInvite(c.env.DB, new URL(c.req.url).origin, { ...body, appId: app.id, createdBy: account.id, spaceId: space?.id });
  return c.json({ ...invite, ...(space && { space: { id: space.id, name: space.name } }) }, 201);
});

memberRoutes.get("/:appId/invites", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const { results } = await c.env.DB.prepare(
    "select id, role, expires_at, max_uses, uses, needs_approval, code_hash is not null as has_code from invites where app_id = ? and expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') and (max_uses is null or uses < max_uses) order by expires_at",
  )
    .bind(app.id)
    .all<{ id: string; role: string; expires_at: string; max_uses: number | null; uses: number; needs_approval: number; has_code: number }>();
  return c.json({
    invites: results.map((r) => ({ id: r.id, role: r.role, expiresAt: r.expires_at, maxUses: r.max_uses, uses: r.uses, needsApproval: !!r.needs_approval, hasCode: !!r.has_code })),
  });
});

memberRoutes.delete("/:appId/invites/:inviteId", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  await c.env.DB.prepare("delete from invites where id = ? and app_id = ?").bind(c.req.param("inviteId"), app.id).run();
  return c.body(null, 204);
});

/** Who's asking to join (invites with approval): app owners and admins see all; in "spaces" apps, space owners and admins see their space's. */
async function requestScope(db: D1Database, app: Awaited<ReturnType<typeof appForMember>>, me: string, spaceId: string | undefined) {
  if (spaceId && (app.role === "owner" || app.role === "admin")) return spaceId; // app owners and admins can answer any
  if (spaceId) {
    const space = await requireSpace(db, app.id, spaceId, me);
    if (space.role === "member") throw forbidden("Only the group's owner and admins can let people in");
    return space.id;
  }
  requireAdmin(app);
  return undefined;
}

memberRoutes.get("/:appId/join-requests", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  const scope = await requestScope(c.env.DB, app, me, c.req.query("space"));
  return c.json({ requests: await joinRequests(c.env.DB, app.id, scope) });
});

memberRoutes.post("/:appId/join-requests/:requestId", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  const { approve } = await parseJson(c.req.raw, z.object({ approve: z.boolean() }));
  const req = await c.env.DB.prepare("select space_id from join_requests where id = ? and app_id = ?").bind(c.req.param("requestId"), app.id).first<{ space_id: string | null }>();
  if (!req) throw notFound("No such request");
  await requestScope(c.env.DB, app, me, req.space_id ?? undefined);
  return c.json(await answerJoinRequest(c.env, c.executionCtx, app.id, c.req.param("requestId"), approve));
});

// Accepting (mounted at /v1/invites), by link or by code. Signed in, because the invite becomes your membership.
export const inviteRoutes = new Hono<AppEnv>();
inviteRoutes.use("*", requireAccount);

const Accept = z.object({ connectUs: z.boolean().optional(), connectWith: z.array(z.string().max(64)).max(100).optional() });
/** The body is optional (older shells send none). */
async function joinBody(raw: Request): Promise<z.infer<typeof Accept>> {
  const text = await raw.text();
  if (!text.trim()) return {};
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw invalid("The body must be JSON");
  }
  const parsed = Accept.safeParse(json);
  if (!parsed.success) throw invalid("connectUs must be true or false, and connectWith a list of account ids");
  return parsed.data;
}

inviteRoutes.get("/code/:code", async (c) => c.json(await inviteView(c.env.DB, await findInvite(c.env.DB, { code: c.req.param("code") }), c.get("account").id)));
inviteRoutes.post("/code/:code/accept", async (c) => {
  const choice = await joinBody(c.req.raw);
  const r = await joinWithInvite(c.env, c.executionCtx, await findInvite(c.env.DB, { code: c.req.param("code") }), c.get("account").id, choice);
  return joined(c, r);
});

inviteRoutes.get("/:token", async (c) => c.json(await inviteView(c.env.DB, await findInvite(c.env.DB, { token: c.req.param("token") }), c.get("account").id)));
inviteRoutes.post("/:token/accept", async (c) => {
  const choice = await joinBody(c.req.raw);
  const r = await joinWithInvite(c.env, c.executionCtx, await findInvite(c.env.DB, { token: c.req.param("token") }), c.get("account").id, choice);
  return joined(c, r);
});

/** The old shape (appId, role, alreadyIn), plus spaceId and pending for invites that need approval. */
function joined(c: Context<AppEnv>, r: JoinResult) {
  if (r.status === "pending") return c.json({ appId: r.appId, pending: true, requestId: r.requestId }, 202);
  return c.json({ appId: r.appId, role: r.role, alreadyIn: r.status === "already", ...(r.spaceId && { spaceId: r.spaceId }), ...(r.status === "already" && r.connected && { connected: true }) }, r.status === "joined" ? 201 : 200);
}

/** Requests to join any app (or space) you can let people into, for the People pages (mounted at /v1/join-requests). */
export const myJoinRequestRoutes = new Hono<AppEnv>();
myJoinRequestRoutes.use("*", requireAccount);
myJoinRequestRoutes.get("/", async (c) => {
  const me = c.get("account").id;
  const { results } = await c.env.DB.prepare(
    `select r.id, r.app_id, r.space_id, r.created_at, a.name as app_name, s.name as space_name, p.display_name, p.email
     from join_requests r join apps a on a.id = r.app_id join accounts p on p.id = r.account_id left join spaces s on s.id = r.space_id
     where exists (select 1 from app_members m where m.app_id = r.app_id and m.account_id = ? and m.role in ('owner', 'admin'))
        or exists (select 1 from space_members sm where sm.space_id = r.space_id and sm.account_id = ? and sm.role in ('owner', 'admin'))
     order by r.created_at`,
  )
    .bind(me, me)
    .all<{ id: string; app_id: string; space_id: string | null; created_at: string; app_name: string; space_name: string | null; display_name: string | null; email: string }>();
  return c.json({
    requests: results.map((r) => ({
      id: r.id,
      appId: r.app_id,
      app: r.app_name,
      space: r.space_name,
      name: r.display_name?.trim() || r.email.split("@")[0]!,
      at: r.created_at,
    })),
  });
});

