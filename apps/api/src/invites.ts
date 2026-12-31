// Invites (ADR-033): how people join an app or a space. A link (a secret token), optionally also a short code to type
// in, optionally needing approval ("ask to join"). Used by the shells' routes (members.ts) and by app servers
// (server-runtime.ts, ctx.invites), so both follow the same rules.
import { ratedFor } from "./ages";
import { appSharing, areConnectedIn, assertCanShare, connect, connectOnJoin, groupMembers, wasRemoved, type JoinChoice } from "./connections";
import type { Env, Role } from "./env";
import { forbidden, invalid, notFound } from "./errors";
import { NAMELESS } from "./person";
import { privacyIn } from "./privacy";
import { notifyPeople } from "./live";
import { addToSpace, spaceRole } from "./spaces";
import { hashToken, INVITE_PREFIX, randomToken, tokenKind } from "./tokens";

// No 0/O, 1/I/L: codes are read aloud and typed on phones.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

type Waiter = { waitUntil(p: Promise<unknown>): void };

export type InviteOptions = {
  appId: string;
  createdBy: string;
  role: "admin" | "member";
  spaceId?: string | null;
  expiresInDays?: number;
  maxUses?: number | null;
  /** "connections" apps: whether using this invite connects them with whoever made it (default: yes). */
  connectUs?: boolean;
  /** What joining does to connections, when the app lets the sharer choose (ADR-033's "choose"). */
  connect?: "everyone" | "sharer" | null;
  /** Also make a short code people can type in instead of opening the link. */
  code?: boolean;
  /** Joining makes a request that someone in the app approves. */
  needsApproval?: boolean;
};

/** Codes are stored as hashes, like links, and compared without the dash or case. */
export const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const raw = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export async function createInvite(db: D1Database, origin: string, o: InviteOptions) {
  const token = randomToken(INVITE_PREFIX);
  const code = o.code ? newCode() : null;
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + (o.expiresInDays ?? 7) * 86400_000).toISOString();
  await db
    .prepare(
      `insert into invites (id, app_id, role, token_hash, created_by, expires_at, max_uses, space_id, connect, code_hash, needs_approval, connect_us)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, o.appId, o.role, await hashToken(token), o.createdBy, expiresAt, o.maxUses ?? null, o.spaceId ?? null, o.connect ?? null, code ? await hashToken(normalizeCode(code)) : null, o.needsApproval ? 1 : 0, o.connectUs === false ? 0 : 1)
    .run();
  // The link and code are shown once; only their hashes are stored.
  return { id, role: o.role, expiresAt, maxUses: o.maxUses ?? null, url: `${origin}/invite/${token}`, ...(code && { code }), needsApproval: !!o.needsApproval };
}

export type InviteRow = {
  id: string;
  app_id: string;
  role: "admin" | "member";
  created_by: string;
  space_id: string | null;
  space_name: string | null;
  expires_at: string;
  max_uses: number | null;
  uses: number;
  connect: "everyone" | "sharer" | null;
  connect_us: number;
  needs_approval: number;
  name: string;
  icon: string | null;
  color: string | null;
  owner_name: string | null;
  owner_email: string;
};

/** By link token, or by typed code. */
export async function findInvite(db: D1Database, by: { token: string } | { code: string }) {
  let hash: string;
  if ("token" in by) {
    if (tokenKind(by.token) !== "inv") throw notFound("That invite link isn't valid");
    hash = await hashToken(by.token);
  } else {
    const code = normalizeCode(by.code);
    if (code.length !== 8) throw notFound("That code isn't valid");
    hash = await hashToken(code);
  }
  const invite = await db
    .prepare(
      `select i.id, i.app_id, i.role, i.created_by, i.expires_at, i.max_uses, i.uses, i.space_id, i.connect, i.connect_us, i.needs_approval, s.name as space_name,
         a.name, a.icon, a.color, o.display_name as owner_name, o.email as owner_email
       from invites i join apps a on a.id = i.app_id left join spaces s on s.id = i.space_id
       join app_members m on m.app_id = a.id and m.role = 'owner' join accounts o on o.id = m.account_id
       where ${"token" in by ? "i.token_hash" : "i.code_hash"} = ? and a.taken_down is null`,
    )
    .bind(hash)
    .first<InviteRow>();
  if (!invite) throw notFound("token" in by ? "That invite link isn't valid, or it was revoked" : "That code isn't valid, or it was revoked");
  const expired = invite.expires_at < new Date().toISOString();
  const used = invite.max_uses !== null && invite.uses >= invite.max_uses;
  return { invite, usable: !expired && !used, why: expired ? "This invite has expired" : used ? "This invite has been used up" : null };
}

const nameOf = (r: { display_name: string | null; email: string }) => r.display_name?.trim() || r.email.split("@")[0]!;

/** Whether an invite would connect this person with whoever made it: only in "connections" apps, if the maker left that on. */
async function offersConnection(db: D1Database, invite: Pick<InviteRow, "app_id" | "created_by" | "connect_us">, accountId: string) {
  if (!invite.connect_us || invite.created_by === accountId || (await appSharing(db, invite.app_id)).see !== "connections") return false;
  return !(await areConnectedIn(db, invite.app_id, invite.created_by, accountId)) && !(await wasRemoved(db, invite.created_by, accountId));
}

/** What the invite page shows before joining, including who the joiner could connect with when the app lets them choose. */
export async function inviteView(db: D1Database, found: Awaited<ReturnType<typeof findInvite>>, accountId: string) {
  const { invite, usable, why } = found;
  const member = invite.space_id
    ? await spaceRole(db, invite.space_id, accountId)
    : (await db.prepare("select role from app_members where app_id = ? and account_id = ?").bind(invite.app_id, accountId).first<{ role: Role }>())?.role;
  const rules = await appSharing(db, invite.app_id);
  let others: { id: string; name: string }[] | null = null;
  if (rules.choose.includes("joiner") && ((rules.choose.includes("sharer") && invite.connect) || rules.connect) === "everyone") {
    const ids = (await groupMembers(db, invite.app_id, invite.space_id)).filter((id) => id !== invite.created_by && id !== accountId);
    if (ids.length) {
      const { results } = await db
        .prepare(`select id, display_name, email from accounts where id in (${ids.map(() => "?").join(",")})`)
        .bind(...ids)
        .all<{ id: string; display_name: string | null; email: string }>();
      others = results.map((r) => ({ id: r.id, name: nameOf(r) }));
    }
  }
  const sharer = await db.prepare("select display_name, email from accounts where id = ?").bind(invite.created_by).first<{ display_name: string | null; email: string }>();
  const { ageRating, contains, blocked } = await ratedFor(db, invite.app_id, accountId);
  return {
    app: { id: invite.app_id, name: invite.name, icon: invite.icon, color: invite.color },
    ageRating,
    contains,
    blocked,
    privacy: await privacyIn(db, invite.app_id),
    ...(invite.space_name && { space: invite.space_name }),
    invitedBy: sharer ? nameOf(sharer) : (invite.owner_name ?? NAMELESS),
    role: invite.role,
    usable,
    reason: why,
    alreadyIn: member ?? null,
    needsApproval: !!invite.needs_approval,
    /** "connections" apps: whether using it connects you with invitedBy, unless you turn it off (connectUs on accept). */
    connectUs: await offersConnection(db, invite, accountId),
    /** The joiner may choose which of these to connect with (connectWith on accept). Null when it isn't theirs to choose. */
    connectChoices: others,
  };
}

/** What the person accepting chose: whether to connect with the sharer, and (ADR-033's "choose") who else with. */
export type Accepting = { connectUs?: boolean; connectWith?: string[] };

/** Makes someone a member (of the app, or a space and the app), connecting them as the app and choices say. */
async function admit(env: Env, ctx: Waiter, invite: Pick<InviteRow, "id" | "app_id" | "role" | "created_by" | "space_id" | "connect" | "connect_us">, accountId: string, choice: Accepting) {
  const db = env.DB;
  if (invite.space_id) await addToSpace(db, invite.app_id, invite.space_id, accountId, invite.role);
  else await db.prepare("insert or ignore into app_members (app_id, account_id, role) values (?, ?, ?)").bind(invite.app_id, accountId, invite.role).run();
  await db.prepare("update invites set uses = uses + 1 where id = ?").bind(invite.id).run();
  const join: JoinChoice = { connectUs: !!invite.connect_us && choice.connectUs !== false, connect: invite.connect, ...(choice.connectWith && { with: choice.connectWith }) };
  await connectOnJoin(db, invite.app_id, accountId, invite.created_by, invite.space_id ?? undefined, join);
  ctx.waitUntil(notifyPeople(env, invite.app_id, invite.space_id));
}

export type JoinResult =
  | { status: "joined"; appId: string; spaceId?: string; role: Role }
  | { status: "already"; appId: string; spaceId?: string; role: Role; connected?: boolean }
  | { status: "pending"; appId: string; requestId: string };

/** Accepting an invite (link or code): joins, or asks to join when the invite needs approval. */
export async function joinWithInvite(env: Env, ctx: Waiter, found: Awaited<ReturnType<typeof findInvite>>, accountId: string, choice: Accepting = {}): Promise<JoinResult> {
  const { invite, usable, why } = found;
  const db = env.DB;
  const space = invite.space_id ?? undefined;
  const current = invite.space_id
    ? await spaceRole(db, invite.space_id, accountId)
    : (await db.prepare("select role from app_members where app_id = ? and account_id = ?").bind(invite.app_id, accountId).first<{ role: Role }>())?.role;
  if (current && usable && choice.connectUs !== false && (await offersConnection(db, invite, accountId))) {
    // They already have the app, so the link (or QR code) is for connecting: both agreed, one by sharing it.
    await connect(db, accountId, invite.created_by, invite.app_id);
    await db.prepare("update invites set uses = uses + 1 where id = ?").bind(invite.id).run();
    ctx.waitUntil(notifyPeople(env, invite.app_id));
    return { status: "already", appId: invite.app_id, role: current, connected: true };
  }
  if (current) return { status: "already", appId: invite.app_id, ...(space && { spaceId: space }), role: current }; // never lowers a role
  if (!usable) throw invalid(why!);
  (await ratedFor(db, invite.app_id, accountId)).assert();
  await assertCanShare(db, invite.app_id, invite.role);
  if (await db.prepare("select 1 from app_bans where app_id = ? and account_id = ?").bind(invite.app_id, accountId).first()) throw forbidden("You were removed from this app, so a link can't let you back in");
  if (invite.needs_approval) {
    const id = crypto.randomUUID();
    await db
      .prepare("insert into join_requests (id, invite_id, app_id, space_id, account_id, connect_with, connect_us) values (?, ?, ?, ?, ?, ?, ?) on conflict (invite_id, account_id) do nothing")
      .bind(id, invite.id, invite.app_id, invite.space_id, accountId, choice.connectWith ? JSON.stringify(choice.connectWith) : null, choice.connectUs === false ? 0 : 1)
      .run();
    const row = await db.prepare("select id from join_requests where invite_id = ? and account_id = ?").bind(invite.id, accountId).first<{ id: string }>();
    ctx.waitUntil(notifyPeople(env, invite.app_id, invite.space_id));
    return { status: "pending", appId: invite.app_id, requestId: row!.id };
  }
  await admit(env, ctx, invite, accountId, choice);
  return { status: "joined", appId: invite.app_id, ...(space && { spaceId: space }), role: invite.role };
}

// --- Requests to join (invites with approval) ---

export async function joinRequests(db: D1Database, appId: string, spaceId?: string | null) {
  const { results } = await db
    .prepare(
      `select r.id, r.account_id, r.space_id, r.created_at, a.display_name, a.email from join_requests r join accounts a on a.id = r.account_id
       where r.app_id = ? ${spaceId === undefined ? "" : "and r.space_id is ?"} order by r.created_at`,
    )
    .bind(...(spaceId === undefined ? [appId] : [appId, spaceId]))
    .all<{ id: string; account_id: string; space_id: string | null; created_at: string; display_name: string | null; email: string }>();
  return results.map((r) => ({ id: r.id, person: { id: r.account_id, name: nameOf(r) }, spaceId: r.space_id, at: r.created_at }));
}

/** Approves (joins them) or declines a request to join this app. */
export async function answerJoinRequest(env: Env, ctx: Waiter, appId: string, requestId: string, approve: boolean) {
  const db = env.DB;
  const r = await db
    .prepare(
      `select r.id, r.account_id, r.connect_with, r.connect_us as joiner_us, i.id as invite_id, i.app_id, i.role, i.created_by, i.space_id, i.connect, i.connect_us
       from join_requests r join invites i on i.id = r.invite_id where r.id = ? and r.app_id = ?`,
    )
    .bind(requestId, appId)
    .first<{ id: string; account_id: string; connect_with: string | null; invite_id: string; app_id: string; role: "admin" | "member"; created_by: string; space_id: string | null; connect: "everyone" | "sharer" | null; connect_us: number; joiner_us: number }>();
  if (!r) throw notFound("No such request");
  await db.prepare("delete from join_requests where id = ?").bind(r.id).run();
  if (approve) {
    await admit(env, ctx, { id: r.invite_id, app_id: r.app_id, role: r.role, created_by: r.created_by, space_id: r.space_id, connect: r.connect, connect_us: r.connect_us }, r.account_id, {
      connectUs: !!r.joiner_us,
      ...(r.connect_with && { connectWith: JSON.parse(r.connect_with) as string[] }),
    });
  } else {
    ctx.waitUntil(notifyPeople(env, appId, r.space_id));
  }
  return { id: r.id, person: r.account_id, approved: approve };
}
