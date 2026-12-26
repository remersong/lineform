// Sharing (G2/G3): who's in an app, and invite links. Roles: owner (one, can't be removed), admin (manages the app and
// can change anything), member (uses the app; access modes decide what they see). docs/api.md
import { Hono } from "hono";
import { z } from "zod";
import { appSharing, areConnected, assertCanShare, connectionStatuses, connectOnJoin } from "./connections";
import { notifyPeople } from "./live";
import { addToSpace, requireSpace, sessionSpace, spaceRole, type Space } from "./spaces";
import { appForMember, requireAdmin } from "./apps";
import { requireAccount } from "./auth";
import { requireAppToken, type DataEnv } from "./data";
import { cors } from "hono/cors";
import type { AppEnv } from "./env";
import { ApiError, forbidden, invalid, notFound, parseJson } from "./errors";
import { hashToken, randomToken } from "./tokens";

const INVITE_PREFIX = "eu_inv_";
const Role = z.enum(["admin", "member"]);

export const memberRoutes = new Hono<AppEnv>();
memberRoutes.use("/:appId/members", requireAccount);
memberRoutes.use("/:appId/members/*", requireAccount);
memberRoutes.use("/:appId/invites", requireAccount);
memberRoutes.use("/:appId/invites/*", requireAccount);

type MemberRow = { account_id: string; email: string; display_name: string | null; role: string; added_at: string };
const toMember = (r: MemberRow) => ({ accountId: r.account_id, email: r.email, displayName: r.display_name, role: r.role, addedAt: r.added_at });

async function listMembers(db: D1Database, appId: string) {
  const { results } = await db
    .prepare(
      `select m.account_id, a.email, a.display_name, m.role, m.added_at from app_members m join accounts a on a.id = m.account_id
       where m.app_id = ? order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, m.added_at`,
    )
    .bind(appId)
    .all<MemberRow>();
  return results.map(toMember);
}

memberRoutes.get("/:appId/members", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  return c.json({ members: await listMembers(c.env.DB, app.id) });
});

// Adding someone who already has an account. Otherwise, send them an invite link.
memberRoutes.post("/:appId/members", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  const me = c.get("account").id;
  // By email, or by one of your connections (sharing with someone you know is one tap).
  const body = await parseJson(
    c.req.raw,
    z.union([
      z.object({ email: z.email().transform((e) => e.toLowerCase()), role: Role, spaceId: z.string().max(64).optional() }),
      z.object({ accountId: z.string().min(1), role: Role, spaceId: z.string().max(64).optional() }),
    ]),
  );
  const role = body.role;
  const space = (await appSharing(c.env.DB, app.id)).groups === "spaces" ? await spaceForRequest(c.env.DB, app.id, me, body.spaceId) : null;
  await requireCanInvite(c.env.DB, app, role, space);
  let account: { id: string } | null;
  if ("accountId" in body) {
    if (!(await areConnected(c.env.DB, me, body.accountId))) throw notFound("Not one of your connections");
    account = { id: body.accountId };
  } else {
    account = await c.env.DB.prepare("select id from accounts where lower(email) = ?").bind(body.email).first<{ id: string }>();
    if (!account) throw notFound("No account with that email yet. Send them an invite link instead.");
  }
  if (space) {
    if (await spaceRole(c.env.DB, space.id, account.id)) throw new ApiError(409, "conflict", `They're already in ${space.name}`);
    await addToSpace(c.env.DB, app.id, space.id, account.id, role);
    await connectOnJoin(c.env.DB, app.id, account.id, me, space.id);
    c.executionCtx.waitUntil(notifyPeople(c.env, app.id, space.id));
    return c.json({ members: await listMembers(c.env.DB, app.id) }, 201);
  }
  const existing = await c.env.DB.prepare("select role from app_members where app_id = ? and account_id = ?").bind(app.id, account.id).first<{ role: string }>();
  if (existing) throw new ApiError(409, "conflict", `They're already in this app (${existing.role})`);
  await c.env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, ?)").bind(app.id, account.id, role).run();
  await connectOnJoin(c.env.DB, app.id, account.id, me);
  c.executionCtx.waitUntil(notifyPeople(c.env, app.id));
  return c.json({ members: await listMembers(c.env.DB, app.id) }, 201);
});

memberRoutes.patch("/:appId/members/:accountId", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const { role } = await parseJson(c.req.raw, z.object({ role: Role }));
  const target = await c.env.DB.prepare("select role from app_members where app_id = ? and account_id = ?").bind(app.id, c.req.param("accountId")).first<{ role: string }>();
  if (!target) throw notFound("Not in this app");
  if (target.role === "owner") throw forbidden("The owner's role can't change");
  await c.env.DB.prepare("update app_members set role = ? where app_id = ? and account_id = ?").bind(role, app.id, c.req.param("accountId")).run();
  return c.json({ members: await listMembers(c.env.DB, app.id) });
});

// Admins remove people; anyone can remove themselves (leave). The owner can't be removed.
memberRoutes.delete("/:appId/members/:accountId", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  const targetId = c.req.param("accountId");
  if (targetId !== me) requireAdmin(app);
  const target = await c.env.DB.prepare("select role from app_members where app_id = ? and account_id = ?").bind(app.id, targetId).first<{ role: string }>();
  if (!target) throw notFound("Not in this app");
  if (target.role === "owner") throw forbidden("The owner can't leave or be removed. Delete the app instead.");
  await c.env.DB.prepare("delete from app_members where app_id = ? and account_id = ?").bind(app.id, targetId).run();
  c.executionCtx.waitUntil(notifyPeople(c.env, app.id));
  return c.body(null, 204);
});

/**
 * Bringing people in: owners and admins can add anyone in any role; other members can add members when the app lets
 * everyone invite ("sharing" → invite, the default). Solo apps can't be shared with members at all.
 */
async function requireCanInvite(db: D1Database, app: { id: string; role: string }, role: "admin" | "member", space?: Space | null) {
  await assertCanShare(db, app.id, role);
  const mine = space ? space.role : app.role;
  if (mine === "owner" || mine === "admin") return;
  if (role !== "member" || (await appSharing(db, app.id)).invite !== "everyone") throw forbidden("Only the app's owners and admins can add people");
}

/** Everyone in the app, or in one space of a "spaces" app. */
async function peopleIn(db: D1Database, appId: string, me: string, spaceId?: string) {
  const { results } = await db
    .prepare(
      spaceId
        ? `select m.account_id, a.display_name, a.email, m.role from space_members m join accounts a on a.id = m.account_id
           where m.space_id = ? order by m.added_at`
        : `select m.account_id, a.display_name, a.email, m.role from app_members m join accounts a on a.id = m.account_id
           where m.app_id = ? order by m.added_at`,
    )
    .bind(spaceId ?? appId)
    .all<{ account_id: string; display_name: string | null; email: string; role: string }>();
  const status = await connectionStatuses(db, me, results.map((r) => r.account_id));
  return results.map((r) => ({
    id: r.account_id,
    name: r.display_name?.trim() || r.email.split("@")[0]!,
    role: r.role,
    isYou: r.account_id === me,
    connection: status[r.account_id]!,
  }));
}

/** Everyone in the app, with how you stand with each (for any member: no emails). Used by the shell's people screens. */
memberRoutes.get("/:appId/people", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  const rules = await appSharing(c.env.DB, app.id);
  // "spaces" apps: the space asked for (?space=), else the one the person is in now.
  const space = rules.groups === "spaces" ? await spaceForRequest(c.env.DB, app.id, me, c.req.query("space")) : null;
  const role = space ? space.role : app.role;
  return c.json({
    people: await peopleIn(c.env.DB, app.id, me, space?.id),
    canInvite: rules.groups !== "none" && (role === "owner" || role === "admin" || rules.invite === "everyone"),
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

appMemberRoutes.get("/", async (c) => {
  const claims = c.get("claims");
  // connection: how the person using the app stands with each member ("connected", "requested", …).
  return c.json({ members: await peopleIn(c.env.DB, claims.app, claims.sub, claims.space) });
});

// --- Invite links ---

memberRoutes.post("/:appId/invites", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  const body = await parseJson(
    c.req.raw,
    z.object({ role: Role, expiresInDays: z.number().int().min(1).max(30).default(7), maxUses: z.number().int().min(1).max(100).optional(), spaceId: z.string().max(64).optional(), ownSpace: z.boolean().optional() }),
  );
  // In "spaces" apps a link brings people into one space (the one asked for, else the inviter's current one), or, with
  // ownSpace, gives them the app with a space of their own (sharing the app, not your data).
  const spaces = (await appSharing(c.env.DB, app.id)).groups === "spaces";
  const space = spaces && !body.ownSpace ? await spaceForRequest(c.env.DB, app.id, account.id, body.spaceId) : null;
  await requireCanInvite(c.env.DB, app, body.role, space);
  const token = randomToken(INVITE_PREFIX);
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + body.expiresInDays * 86400_000).toISOString();
  await c.env.DB.prepare("insert into invites (id, app_id, role, token_hash, created_by, expires_at, max_uses, space_id) values (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, app.id, body.role, await hashToken(token), account.id, expiresAt, body.maxUses ?? null, space?.id ?? null)
    .run();
  // The link is shown once; only its hash is stored.
  return c.json({ id, role: body.role, expiresAt, maxUses: body.maxUses ?? null, ...(space && { space: { id: space.id, name: space.name } }), url: `${new URL(c.req.url).origin}/invite/${token}` }, 201);
});

memberRoutes.get("/:appId/invites", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const { results } = await c.env.DB.prepare(
    "select id, role, expires_at, max_uses, uses from invites where app_id = ? and expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') and (max_uses is null or uses < max_uses) order by expires_at",
  )
    .bind(app.id)
    .all<{ id: string; role: string; expires_at: string; max_uses: number | null; uses: number }>();
  return c.json({ invites: results.map((r) => ({ id: r.id, role: r.role, expiresAt: r.expires_at, maxUses: r.max_uses, uses: r.uses })) });
});

memberRoutes.delete("/:appId/invites/:inviteId", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  await c.env.DB.prepare("delete from invites where id = ? and app_id = ?").bind(c.req.param("inviteId"), app.id).run();
  return c.body(null, 204);
});

// Accepting (mounted at /v1/invites). Signed in, because the invite becomes your membership.
export const inviteRoutes = new Hono<AppEnv>();
inviteRoutes.use("*", requireAccount);

async function findInvite(db: D1Database, token: string) {
  if (!token.startsWith(INVITE_PREFIX)) throw notFound("That invite link isn't valid");
  const invite = await db
    .prepare(
      `select i.id, i.app_id, i.role, i.created_by, i.expires_at, i.max_uses, i.uses, i.space_id, s.name as space_name, a.name, a.icon, a.color, o.display_name as owner_name, o.email as owner_email
       from invites i join apps a on a.id = i.app_id left join spaces s on s.id = i.space_id
       join app_members m on m.app_id = a.id and m.role = 'owner' join accounts o on o.id = m.account_id
       where i.token_hash = ?`,
    )
    .bind(await hashToken(token))
    .first<{ id: string; app_id: string; role: string; created_by: string; space_id: string | null; space_name: string | null; expires_at: string; max_uses: number | null; uses: number; name: string; icon: string | null; color: string | null; owner_name: string | null; owner_email: string }>();
  if (!invite) throw notFound("That invite link isn't valid, or it was revoked");
  const expired = invite.expires_at < new Date().toISOString();
  const used = invite.max_uses !== null && invite.uses >= invite.max_uses;
  return { invite, usable: !expired && !used, why: expired ? "This invite link has expired" : used ? "This invite link has been used up" : null };
}

inviteRoutes.get("/:token", async (c) => {
  const { invite, usable, why } = await findInvite(c.env.DB, c.req.param("token"));
  const member = await c.env.DB.prepare("select role from app_members where app_id = ? and account_id = ?").bind(invite.app_id, c.get("account").id).first<{ role: string }>();
  return c.json({
    app: { id: invite.app_id, name: invite.name, icon: invite.icon, color: invite.color },
    ...(invite.space_name && { space: invite.space_name }),
    invitedBy: invite.owner_name ?? invite.owner_email,
    role: invite.role,
    usable,
    reason: why,
    alreadyIn: member?.role ?? null,
  });
});

inviteRoutes.post("/:token/accept", async (c) => {
  const accountId = c.get("account").id;
  const { invite, usable, why } = await findInvite(c.env.DB, c.req.param("token"));
  if (invite.space_id) {
    // Into one space of a "spaces" app (and the app, if they aren't in it yet).
    const inSpace = await spaceRole(c.env.DB, invite.space_id, accountId);
    if (inSpace) return c.json({ appId: invite.app_id, spaceId: invite.space_id, role: inSpace, alreadyIn: true });
    if (!usable) throw invalid(why!);
    await addToSpace(c.env.DB, invite.app_id, invite.space_id, accountId, invite.role as "admin" | "member");
    await c.env.DB.prepare("update invites set uses = uses + 1 where id = ?").bind(invite.id).run();
    await connectOnJoin(c.env.DB, invite.app_id, accountId, invite.created_by, invite.space_id);
    c.executionCtx.waitUntil(notifyPeople(c.env, invite.app_id, invite.space_id));
    return c.json({ appId: invite.app_id, spaceId: invite.space_id, role: invite.role, alreadyIn: false }, 201);
  }
  const member = await c.env.DB.prepare("select role from app_members where app_id = ? and account_id = ?").bind(invite.app_id, accountId).first<{ role: string }>();
  if (member) return c.json({ appId: invite.app_id, role: member.role, alreadyIn: true }); // never lowers a role
  if (!usable) throw invalid(why!);
  await assertCanShare(c.env.DB, invite.app_id, invite.role);
  await c.env.DB.batch([
    c.env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, ?)").bind(invite.app_id, accountId, invite.role),
    c.env.DB.prepare("update invites set uses = uses + 1 where id = ?").bind(invite.id),
  ]);
  await connectOnJoin(c.env.DB, invite.app_id, accountId, invite.created_by);
  c.executionCtx.waitUntil(notifyPeople(c.env, invite.app_id));
  return c.json({ appId: invite.app_id, role: invite.role, alreadyIn: false }, 201);
});

