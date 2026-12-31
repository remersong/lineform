// The data API, and the only module that touches the `documents` table (docs/security.md, invariant 3).
// Every query is scoped by app_id + env + space_id from the verified app token, never from the request. space_id is
// '' in apps with one group; in "groups" apps it's the group (space) the token was issued for (ADR-034).
import { fillCardQuery, privacyOf, rootCollection, seenBy, serverReads, sharingOf, withDependents, type AccessMode, type CardQuery, type Guests, type Manifest } from "@lineform/contracts";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { requireAccount } from "./auth";
import { BLOCKED_WITH } from "./blocks";
import type { AppEnv, Env, Role } from "./env";
import { ApiError, forbidden, invalid, notFound, parseJson, unauthorized } from "./errors";
import { guestIn, GUEST_ID } from "./guest-access";
import { rateLimited } from "./rate";
import { notifyChange } from "./live";
import { peopleFor } from "./people";
import { NAME, NAMELESS, SHARES_NAME } from "./person";
import { liveVersion, RULE_COLUMNS, versionRules, type RuleRow } from "./privacy";
import { DEV_DEPLOYMENT, looksLikeJwt, verifyAppToken, type AppTokenClaims } from "./tokens";

export type DataEnv = { Bindings: Env; Variables: { claims: AppTokenClaims } };

const MAX_DOC_BYTES = 64 * 1024;
const MAX_DOCS_PER_APP_ENV = 10_000;
/** What guests may fill of that, so a link that got around can't stop the app for everyone else. */
const MAX_GUEST_DOCS = 5_000;
const GUEST_WRITES_PER_MINUTE = 60;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const RESERVED = new Set(["id", "ownerId", "createdAt", "updatedAt"]);
const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const DOC_ID = /^[A-Za-z0-9_-]{1,64}$/;
const COLUMN_FIELDS: Record<string, string> = { createdAt: "created_at", updatedAt: "updated_at", ownerId: "owner_id", id: "id" };

const isAdmin = (role: Role | "guest") => role === "owner" || role === "admin";

// --- Access rules (docs/data-model.md) ---

// Who sees an item is decided in SQL, in one place (`visible`), so lists, single items, cards and an app server's
// per-person view can't disagree.

/** "connections" is how a "shared" collection behaves in a connections app: your own items and those of people you're connected with there. */
type Mode = AccessMode | "connections";

/** A collection's rules, worked out from the manifest. */
type Rule = {
  /** The mode that decides who sees the items: its own, or for "on" collections the first collection of the chain's. */
  mode: Mode;
  /** The collection its items belong to, and the first one of the chain. */
  on: string | null;
  root: string;
  /** How many collections it's on: 0 for one with "access", 1 for comments on photos, 2 for likes on those. */
  depth: number;
  /** Whether people who blocked each other are kept apart here. Not in what a group shares: leaving the group does that. */
  blocks: boolean;
  edit: boolean;
  /** Only the app's server writes here (ADR-045). */
  serverOnly: boolean;
  /** Whether the app's server may read items that aren't its caller's (ADR-053). */
  serverReads: boolean;
  /** What guests may do here (ADR-047). Null: nothing. */
  guests: Guests | null;
  /** Whether guests see every item of the chain's first collection, or only the ones they added. */
  guestsSeeRoot: boolean;
  /** This collection and those on it: what may look different after a change here. */
  dependents: string[];
};

function ruleFor(manifest: Pick<Manifest, "collections" | "sharing"> | null, collection: string): Rule {
  const collections = manifest?.collections ?? {};
  const root = rootCollection(collections, collection);
  if (!root) throw new ApiError(400, "unknown_collection", `Collection "${collection}" is not declared in lineform.json`);
  const c = collections[collection]!;
  const access = collections[root]!.access!;
  let depth = 0;
  for (let at = c; at.on; at = collections[at.on]!) depth++;
  return {
    depth,
    blocks: access === "sent" || sharingOf(manifest).groups !== "spaces",
    mode: seenBy(manifest, collection)!,
    on: c.on ?? null,
    root,
    edit: c.edit === "anyone",
    serverOnly: c.write === "server",
    serverReads: serverReads(manifest, collection),
    guests: c.guests ?? null,
    guestsSeeRoot: !!collections[root]!.guests?.see,
    dependents: withDependents(collections, collection),
  };
}

type Sql = { sql: string; params: (string | number | null)[] };
type Viewer = { sub: string; app: string; role: Role | "guest" };

/** Added by this person. A guest's items have the app's owner in owner_id, so both columns count. */
const by = (v: Viewer, t: string): Sql => (v.role === "guest" ? { sql: `${t}.guest_id = ?`, params: [v.sub] } : { sql: `(${t}.owner_id = ? and ${t}.guest_id is null)`, params: [v.sub] });

/** Which rows of `t` (a documents table or alias) this person sees under a mode. Null: all of them. */
function visibleIn(mode: Mode, v: Viewer, t: string): Sql | null {
  if (mode === "shared" || mode === "readonly" || (mode === "collect" && isAdmin(v.role))) return null;
  if (mode === "connections")
    return {
      sql: `(${t}.guest_id is null and (${t}.owner_id = ? or ${t}.owner_id in (select case when a = ? then b else a end from app_connections where app_id = ? and (a = ? or b = ?))))`,
      params: [v.sub, v.sub, v.app, v.sub, v.sub],
    };
  if (mode === "sent")
    return {
      sql: `(${t}.owner_id = ? or exists (select 1 from document_sent s where s.app_id = ${t}.app_id and s.env = ${t}.env and s.space_id = ${t}.space_id and s.collection = ${t}.collection and s.id = ${t}.id and s.account_id = ?))`,
      params: [v.sub, v.sub],
    };
  return by(v, t);
}

/** What an item keeps with it: who could see it when it was added (documents.seen_by, ADR-053). Test data follows today's rules only. */
const seenByNow = (rule: Rule, env: string) => (env === "prod" ? `${rule.mode}${rule.serverReads ? "+server" : ""}${rule.guestsSeeRoot ? "+guests" : ""}` : null);

/** Whether the rules an item was added under let this person see it. Today's rules have to as well, so an update never opens old items. */
function allowedThen(v: Viewer, t: string): Sql {
  const mine = by(v, t);
  if (v.role === "guest") return { sql: `(${t}.seen_by is null or ${mine.sql} or instr(${t}.seen_by, '+guests') > 0)`, params: mine.params };
  const then = `substr(${t}.seen_by, 1, instr(${t}.seen_by || '+', '+') - 1)`;
  const sent = visibleIn("sent", v, t)!;
  const connections = visibleIn("connections", v, t)!;
  return {
    sql: `(${t}.seen_by is null or ${mine.sql} or ${then} in ('shared', 'readonly'${isAdmin(v.role) ? ", 'collect'" : ""}) or (${then} = 'sent' and ${sent.sql}) or (${then} = 'connections' and ${connections.sql}))`,
    params: [...mine.params, ...sent.params, ...connections.params],
  };
}
/** The same for the app's server, acting for `caller`, or for nobody (webhooks and jobs). */
function serverAllowedThen(caller: string | undefined): Sql {
  const mine = caller === undefined ? null : by({ sub: caller, role: GUEST_ID.test(caller) ? "guest" : "member", app: "" }, "documents");
  return { sql: `(documents.seen_by is null or instr(documents.seen_by, '+server') > 0${mine ? ` or ${mine.sql}` : ""})`, params: mine?.params ?? [] };
}

const both = (...parts: (Sql | null)[]): Sql | null => {
  const some = parts.filter((p) => p !== null);
  return some.length ? { sql: some.map((p) => p.sql).join(" and "), params: some.flatMap((p) => p.params) } : null;
};

/** Leaves out what's by someone with a block between them and this person (ADR-035). */
const notBlocked = (v: Viewer, t: string): Sql => ({ sql: `(${t}.guest_id is not null or ${t}.owner_id not in (${BLOCKED_WITH}))`, params: [v.sub, v.sub] });

/** The items between this one and the first of its chain: a like on a blocked person's comment goes with the comment. */
function chainNotBlocked(v: Viewer, t: string, steps: number): Sql | null {
  if (steps < 1) return null;
  const p = `p${steps}`;
  const next = both(notBlocked(v, p), chainNotBlocked(v, p, steps - 1))!;
  return {
    sql: `exists (select 1 from documents ${p} where ${p}.app_id = ${t}.app_id and ${p}.env = ${t}.env and ${p}.space_id = ${t}.space_id and ${p}.collection = ${t}.on_collection and ${p}.id = ${t}.on_id and ${next.sql})`,
    params: next.params,
  };
}

/** Which of a collection's items this person sees. Items on another are seen by whoever sees the first of the chain. */
function visible(rule: Rule, v: Viewer): Sql | null {
  if (v.role === "guest") {
    if (!rule.guests) return { sql: "0", params: [] };
    const own = rule.guests.see ? null : by(v, "documents");
    return rule.on ? both(own, onVisible(rule, rule.guestsSeeRoot ? allowedThen(v, "r") : by(v, "r"))) : (own ?? allowedThen(v, "documents"));
  }
  // What an app's makers post ("readonly") and collect stays visible: blocking is between people sharing with each other.
  const between = rule.blocks && rule.mode !== "readonly" && rule.mode !== "collect" && rule.mode !== "private";
  const then = (t: string) => (rule.mode === "private" ? null : allowedThen(v, t)); // private is as narrow as it gets
  if (!rule.on) return both(visibleIn(rule.mode, v, "documents"), then("documents"), between ? notBlocked(v, "documents") : null);
  const root = both(visibleIn(rule.mode, v, "r"), then("r"), between ? notBlocked(v, "r") : null);
  return both(rule.blocks ? notBlocked(v, "documents") : null, rule.blocks ? chainNotBlocked(v, "documents", rule.depth - 1) : null, onVisible(rule, root));
}

function onVisible(rule: Rule, root: Sql | null): Sql {
  return {
    sql: `documents.root_collection = ? and exists (select 1 from documents r where r.app_id = documents.app_id and r.env = documents.env and r.space_id = documents.space_id
      and r.collection = documents.root_collection and r.id = documents.root_id${root ? ` and ${root.sql}` : ""})`,
    params: [rule.root, ...(root?.params ?? [])],
  };
}

const canCreate = (rule: Rule, role: Role | "guest") => (role === "guest" ? !!rule.guests?.add : !!rule.on || rule.mode !== "readonly" || isAdmin(role));

/** Whether someone who sees an item may change it. `fields`: which ones, or null to delete it. Guests may be limited to some. */
function canModify(rule: Rule, role: Role | "guest", isOwner: boolean, fields: string[] | null) {
  if (role === "guest") {
    if (isOwner && rule.guests?.add) return true;
    const change = rule.guests?.change;
    return fields !== null && !!change && (change === true || fields.every((f) => change.includes(f)));
  }
  if (rule.edit || (isOwner && (rule.on || rule.mode !== "readonly"))) return true;
  return !rule.on && (rule.mode === "shared" || rule.mode === "collect" || rule.mode === "readonly") && isAdmin(role);
}

// --- Auth: app tokens only ---

const stillIn = (db: D1Database, claims: AppTokenClaims) =>
  db
    .prepare(`select 1 from app_members m join apps a on a.id = m.app_id and a.taken_down is null where m.app_id = ?1 and m.account_id = ?2${claims.space ? " and exists (select 1 from space_members s where s.space_id = ?3 and s.account_id = ?2)" : ""}`)
    .bind(claims.app, claims.sub, ...(claims.space ? [claims.space] : []))
    .first();

const appToken = (guests: boolean): MiddlewareHandler<DataEnv> => async (c, next) => {
  const header = c.req.header("Authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) throw unauthorized("App token required");
  if (!looksLikeJwt(token)) throw forbidden("Data endpoints only accept app tokens from the Lineform shell");
  const claims = await verifyAppToken(token, c.env.APP_TOKEN_SECRET);
  if (!claims) throw unauthorized("App token expired or invalid");
  if (claims.role === "guest") {
    if (!guests) throw forbidden("Guests can't use this");
    if (!(await guestIn(c.env.DB, claims))) throw new ApiError(401, "guest_ended", "This link was turned off, or your visit ended");
  }
  // Tokens last a while, so being removed, or the app being taken down, counts from the next call. A new token then says why.
  if (claims.role !== "guest" && !(await stillIn(c.env.DB, claims))) throw unauthorized("You're no longer in this app");
  c.set("claims", claims);
  await next();
};
/** Anyone in the app, but not guests: what most of the API takes. */
export const requireAppToken = appToken(false);
/** Guests too (ADR-047). Whatever uses this must decide what a guest may do. */
export const requireAppTokenOrGuest = appToken(true);

/** The lineform.json that governs a token: the deployment's, or for live-preview sessions the person's working copy. */
export async function manifestFor(db: D1Database, claims: AppTokenClaims): Promise<Manifest | null> {
  return (await versionOf(db, claims)).manifest;
}
async function versionOf(db: D1Database, claims: AppTokenClaims) {
  const row =
    claims.dep === DEV_DEPLOYMENT
      ? await db.prepare("select manifest, 1 as asks, server is not null as has_server from dev_manifests where app_id = ? and account_id = ?").bind(claims.app, claims.sub).first<RuleRow>()
      : await db.prepare(`select ${RULE_COLUMNS("d")} from deployments d where d.id = ? and d.app_id = ?`).bind(claims.dep, claims.app).first<RuleRow>();
  return row ? versionRules(row) : { manifest: null, server: false };
}

async function ruleOf(db: D1Database, claims: AppTokenClaims, collection: string): Promise<Rule> {
  const rule = ruleFor(await manifestFor(db, claims), collection);
  if (claims.role === "guest" && !rule.guests) throw forbidden(`Guests can't use "${collection}" (add "guests" to it in lineform.json)`);
  return rule;
}

/** The same, for a write from the app itself. Nobody may, not even the owner, where only the app's server writes. */
async function ruleToWrite(db: D1Database, claims: AppTokenClaims, collection: string): Promise<Rule> {
  const rule = await ruleOf(db, claims, collection);
  if (rule.serverOnly) throw forbidden(`Only the app's server can change "${collection}" ("write": "server" in lineform.json)`);
  if (claims.role === "guest" && rateLimited(`guest:${claims.sub}`, GUEST_WRITES_PER_MINUTE)) throw new ApiError(429, "rate_limited", "That's a lot of changes at once. Wait a minute");
  return rule;
}

// --- Live data (ADR-032): tell everyone with the app open that a collection changed ---

/** "*" means everything (test data was reset). Runs after the response; never fails a write. */
function changed(c: { env: Env; executionCtx: { waitUntil(p: Promise<unknown>): void } }, claims: AppTokenClaims, ...collections: string[]) {
  for (const collection of collections) c.executionCtx.waitUntil(notifyChange(c.env, claims.app, claims.env, collection, claims.space));
}

// --- Documents ---

/** `owner_id`: whoever added it, a guest's id included. `last_guest`: the guest who changed it last, if it was one, as JSON. */
type DocRow = { id: string; owner_id: string; data: string; created_at: string; updated_at: string; on_id: string | null; sent_to: string | null; last_guest: string | null };
const DOC_COLUMNS = `documents.id, coalesce(documents.guest_id, documents.owner_id) as owner_id, documents.data, documents.created_at, documents.updated_at, documents.on_id,
  (select json_group_array(s.account_id) from document_sent s where s.app_id = documents.app_id and s.env = documents.env and s.space_id = documents.space_id
    and s.collection = documents.collection and s.id = documents.id) as sent_to,
  (select json_object('id', g.id, 'name', g.name, 'link', g.link_name) from app_guests g where g.id = documents.changed_by_guest) as last_guest`;
/** `sent`: whether it's a "sent" collection, whose items always say who they were sent to. */
const toDoc = (r: DocRow, sent = r.sent_to !== null && r.sent_to !== "[]", forGuest = false) => ({
  ...JSON.parse(r.data),
  ...(r.on_id !== null && { on: r.on_id }),
  ...(sent && { to: JSON.parse(r.sent_to ?? "[]") as string[] }),
  id: r.id,
  ownerId: r.owner_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  ...(r.last_guest !== null && { _guest: lastGuest(r.last_guest, forGuest) }),
});
/** What the owner called a link is for the people in the app, not for its guests. */
function lastGuest(json: string, forGuest: boolean) {
  const { link, ...guest } = JSON.parse(json) as { id: string; name: string | null; link: string };
  return forGuest ? guest : { ...guest, link };
}
/** Items of "sent" collections have `to`, those of "on" collections `on`; their own fields can't use those names. */
const docOf = (rule: Rule, r: DocRow, role?: Role | "guest") => toDoc(r, !rule.on && rule.mode === "sent", role === "guest");

const DocData = z.record(z.string(), z.unknown());

export const MAX_SENT_TO = 50;
const Placement = z.object({ _on: z.string().optional(), _to: z.array(z.string().min(1).max(64)).max(MAX_SENT_TO, `An item can be sent to at most ${MAX_SENT_TO} people`).optional() });
type Placement = { on?: string; to?: string[] };
/** When a write may go ahead (ADR-045): only if the item is still as the caller read it, or doesn't exist yet. */
const When = z.object({ _ifUnchanged: z.string().max(40).optional(), _ifMissing: z.boolean().optional() });
type When = { ifUnchanged?: string; ifMissing?: boolean };
/** Amounts to add to number fields. */
const Amounts = z
  .record(z.string(), z.number())
  .refine((a) => Object.keys(a).length >= 1 && Object.keys(a).length <= 20, "Add to between 1 and 20 fields")
  .refine((a) => Object.keys(a).every((k) => FIELD.test(k) && !RESERVED.has(k)), "Only an item's own fields can be added to");
type Amounts = z.infer<typeof Amounts>;

/**
 * A write's body: the item's own fields, plus `_on` (what it belongs to), `_to` (who it's sent to), `_ifUnchanged`, `_ifMissing` and
 * `_add`. `allow`: the ones this kind of write takes.
 */
function splitBody(body: Record<string, unknown>, allow: readonly string[] = ["_on", "_to"]): { data: Record<string, unknown>; place: Placement; when: When; add?: Amounts } {
  const { _on, _to, _ifUnchanged, _ifMissing, _add, ...data } = body;
  for (const [k, v] of Object.entries({ _on, _to, _ifUnchanged, _ifMissing, _add })) if (v !== undefined && !allow.includes(k)) throw invalid(`"${k}" can't be used here`);
  const parsed = Placement.extend(When.shape).extend({ _add: Amounts.optional() }).safeParse({ _on, _to, _ifUnchanged, _ifMissing, _add });
  if (!parsed.success) throw invalid(parsed.error.issues[0]!.message);
  const p = parsed.data;
  return { data, place: { on: p._on, to: p._to && [...new Set(p._to)] }, when: { ifUnchanged: p._ifUnchanged, ifMissing: p._ifMissing }, ...(p._add && { add: p._add }) };
}

/** Stops a write whose condition isn't met. Nothing is saved, and the caller can read the item again and decide. */
function checkWhen(row: DocRow | null, when: When) {
  if (when.ifMissing && row) throw new ApiError(409, "exists", "There's already an item with that id");
  if (when.ifUnchanged !== undefined && row?.updated_at !== when.ifUnchanged) throw new ApiError(409, "changed", "Someone changed this since you read it");
}

function checkPlacement(rule: Rule, collection: string, data: Record<string, unknown>, place: Placement) {
  if (place.on !== undefined && !rule.on) throw invalid(`"${collection}" items don't belong to another item (add "on" to it in lineform.json)`);
  if (place.to !== undefined && (rule.on || rule.mode !== "sent")) throw invalid(`"${collection}" items can't be sent to people ("access": "sent" in lineform.json does that)`);
  if (rule.on && "on" in data) throw invalid(`"on" is set with { on: id }, not as a field of "${collection}"`);
  if (!rule.on && rule.mode === "sent" && "to" in data) throw invalid(`"to" is set with { to: [ids] }, not as a field of "${collection}"`);
}

function checkData(data: Record<string, unknown>) {
  const reserved = Object.keys(data).filter((k) => RESERVED.has(k) || k.startsWith("_"));
  if (reserved.length) throw invalid(`Reserved field names: ${reserved.join(", ")} (id, ownerId, createdAt, updatedAt and _*)`);
  const text = JSON.stringify(data);
  if (new TextEncoder().encode(text).byteLength > MAX_DOC_BYTES) throw new ApiError(413, "doc_too_large", "Documents are limited to 64 KB");
  return text;
}

// Sortable, unique ids: 48-bit time + 80 random bits, Crockford base32 (ULID). Monotonic within an isolate: ids made
// in the same millisecond (common in Workers, where the clock only advances on I/O) count up, so "newest first"
// stays in creation order.
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
let lastTime = -1;
let lastRandom: number[] = [];
function ulid(now = Date.now()) {
  if (now <= lastTime) {
    now = lastTime;
    let i = lastRandom.length - 1;
    while (i >= 0 && lastRandom[i] === 31) lastRandom[i--] = 0;
    if (i < 0) throw new Error("ULID overflow");
    lastRandom[i]!++;
  } else {
    lastTime = now;
    lastRandom = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b % 32);
    lastRandom[0]! &= 15; // leave headroom so incrementing can't overflow in practice
  }
  let time = "";
  for (let t = now, i = 0; i < 10; i++, t = Math.floor(t / 32)) time = B32[t % 32] + time;
  return time + lastRandom.map((d) => B32[d]).join("");
}

function docId(raw: string) {
  if (!DOC_ID.test(raw)) throw invalid("Document ids are 1–64 letters, digits, _ or -");
  return raw;
}

function collectionName(raw: string) {
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(raw)) throw new ApiError(400, "unknown_collection", `Invalid collection name "${raw}"`);
  return raw;
}

/** One item, whoever may see it, or with `see` only if that rule lets it be seen. */
async function getRow(db: D1Database, claims: Scope, collection: string, id: string, see?: Sql | null) {
  return db
    .prepare(`select ${DOC_COLUMNS} from documents where app_id = ? and env = ? and space_id = ? and collection = ? and id = ?${see ? ` and ${see.sql}` : ""}`)
    .bind(claims.app, claims.env, claims.space ?? "", collection, id, ...(see?.params ?? []))
    .first<DocRow>();
}

/** An item the caller is allowed to see; others look like they don't exist. */
async function visibleRow(db: D1Database, claims: AppTokenClaims, rule: Rule, collection: string, id: string) {
  const row = await getRow(db, claims, collection, id, visible(rule, claims));
  if (!row) throw notFound("No such document");
  return row;
}

type Parent = { collection: string; id: string; rootCollection: string; rootId: string };

/** The item a new one belongs to. `see` limits it to what the author sees (apps' servers may use any). */
async function parentOf(db: D1Database, scope: Scope, rule: Rule, collection: string, on: string | undefined, see?: Sql | null): Promise<Parent | null> {
  if (!rule.on) return null;
  if (on === undefined) throw invalid(`Items in "${collection}" belong to one in "${rule.on}": pass its id as { on: id }`);
  const row = await db
    .prepare(`select id, root_collection, root_id from documents where app_id = ? and env = ? and space_id = ? and collection = ? and id = ?${see ? ` and ${see.sql}` : ""}`)
    .bind(scope.app, scope.env, scope.space ?? "", rule.on, docId(on), ...(see?.params ?? []))
    .first<{ id: string; root_collection: string | null; root_id: string | null }>();
  if (!row) throw notFound(`No such item in "${rule.on}"`);
  return { collection: rule.on, id: row.id, rootCollection: row.root_collection ?? rule.on, rootId: row.root_id ?? row.id };
}

/**
 * Checks who an item is being sent to: people the author already shares things with here (connections in a connections app,
 * else anyone in the app or group). Gives them back without the author.
 */
async function checkRecipients(db: D1Database, scope: Scope, manifest: Manifest | null, author: string, to: string[], viaServer = false) {
  const others = to.filter((id) => id !== author);
  if (!others.length) return [];
  const marks = others.map(() => "?").join(", ");
  const inHere = scope.space
    ? { sql: `select account_id as id from space_members where space_id = ? and account_id in (${marks})`, params: [scope.space, ...others] }
    : { sql: `select account_id as id from app_members where app_id = ? and account_id in (${marks})`, params: [scope.app, ...others] };
  const friendsOnly = !viaServer && sharingOf(manifest).see === "connections";
  const { results } = await db
    .prepare(`${inHere.sql}${viaServer ? "" : ` and account_id not in (${BLOCKED_WITH})`}${friendsOnly ? " and account_id in (select case when a = ? then b else a end from app_connections where app_id = ? and (a = ? or b = ?))" : ""}`)
    .bind(...inHere.params, ...(viaServer ? [] : [author, author]), ...(friendsOnly ? [author, scope.app, author, author] : []))
    .all<{ id: string }>();
  if (results.length !== others.length) throw forbidden(friendsOnly ? "You can only send things to people you're sharing with in this app" : `You can only send things to people in this ${scope.space ? "group" : "app"}`);
  return others;
}

const sentRow = (db: D1Database, scope: Scope, collection: string, id: string, person: string) =>
  db.prepare("insert or ignore into document_sent (app_id, env, space_id, collection, id, account_id) values (?, ?, ?, ?, ?, ?)").bind(scope.app, scope.env, scope.space ?? "", collection, id, person);

// --- Saving ---
// Every write reads first (who may change it, what's there now), then saves only if nothing changed in between; if something
// did, it starts over. So two people changing one item at the same moment both keep their change (ADR-045).

/** Something changed between reading and saving. Nothing was saved. */
class Raced extends Error {}

async function retrying<T>(attempt: () => Promise<T>): Promise<T> {
  for (let i = 1; i <= 15; i++) {
    try {
      return await attempt();
    } catch (e) {
      if (!(e instanceof Raced)) throw e;
    }
    await new Promise((r) => setTimeout(r, Math.random() * 10 * i));
  }
  throw new ApiError(409, "busy", "Too many changes to this at once. Try again");
}

/** Runs statements together: all of them count, or none. */
async function save(db: D1Database, statements: D1PreparedStatement[]) {
  try {
    await db.batch(statements);
  } catch (e) {
    if (/malformed JSON|UNIQUE constraint failed: documents/.test(String(e))) throw new Raced();
    throw e;
  }
}

/** Goes after an update: fails the whole batch if that update found nothing to change (json() of a word that isn't JSON). */
const mustChange = (db: D1Database) => db.prepare("select case when changes() = 0 then json('raced') end");

/** Always later than before, even twice in a millisecond, so an item's updatedAt tells its versions apart. */
const NEXT_UPDATED_AT = "max(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', updated_at, '+0.001 seconds'))";

/** Who a new item is from. For a guest, `account` is the app's owner, so it stays and goes with the app. */
type Author = { account: string; guest?: string };
const guestOf = (claims: AppTokenClaims) => (claims.role === "guest" ? claims.sub : undefined);

async function ownerOf(db: D1Database, appId: string) {
  const row = await db.prepare("select account_id from app_members where app_id = ? and role = 'owner'").bind(appId).first<{ account_id: string }>();
  if (!row) throw notFound("No such app");
  return row.account_id;
}
const authorFrom = async (db: D1Database, claims: AppTokenClaims): Promise<Author> => (claims.role === "guest" ? { account: await ownerOf(db, claims.app), guest: claims.sub } : { account: claims.sub });

async function checkRoom(db: D1Database, scope: Scope, adding: number, forGuest = false) {
  if (forGuest) {
    const guests = await db.prepare("select count(*) as n from documents where app_id = ? and env = ? and guest_id is not null").bind(scope.app, scope.env).first<{ n: number }>();
    if (guests!.n + adding > MAX_GUEST_DOCS) throw new ApiError(429, "quota_exceeded", "This app can't take any more from guests");
  }
  const count = await db.prepare("select count(*) as n from documents where app_id = ? and env = ?").bind(scope.app, scope.env).first<{ n: number }>();
  if (count!.n + adding > MAX_DOCS_PER_APP_ENV) throw new ApiError(429, "quota_exceeded", "This app has reached 10,000 documents");
}

const insertion = (db: D1Database, scope: Scope, author: Author, collection: string, rule: Rule, id: string, text: string, parent: Parent | null, to: string[]) => [
  db
    .prepare("insert into documents (app_id, env, space_id, collection, id, owner_id, data, on_collection, on_id, root_collection, root_id, guest_id, changed_by_guest, seen_by) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(scope.app, scope.env, scope.space ?? "", collection, id, author.account, text, parent?.collection ?? null, parent?.id ?? null, parent?.rootCollection ?? null, parent?.rootId ?? null, author.guest ?? null, author.guest ?? null, seenByNow(rule, scope.env)),
  ...to.map((person) => sentRow(db, scope, collection, id, person)),
];

/** Replaces the fields of an item as it was read (`row`), and with `to`, who it's sent to. `guest`: who's doing it, if it's a guest. */
const replacement = (db: D1Database, scope: Scope, collection: string, row: DocRow, text: string, to?: string[], guest?: string) => [
  db
    .prepare(`update documents set data = ?, changed_by_guest = ?, updated_at = ${NEXT_UPDATED_AT} where app_id = ? and env = ? and space_id = ? and collection = ? and id = ? and updated_at = ?`)
    .bind(text, guest ?? null, scope.app, scope.env, scope.space ?? "", collection, row.id, row.updated_at),
  mustChange(db),
  ...(to
    ? [
        db.prepare("delete from document_sent where app_id = ? and env = ? and space_id = ? and collection = ? and id = ?").bind(scope.app, scope.env, scope.space ?? "", collection, row.id),
        ...to.map((person) => sentRow(db, scope, collection, row.id, person)),
      ]
    : []),
];

/** Adds to number fields where the item is stored, so however many people do it at once, every one counts. */
function addition(db: D1Database, scope: Scope, collection: string, row: DocRow, amounts: Amounts, guest?: string) {
  const data = JSON.parse(row.data) as Record<string, unknown>;
  for (const f of Object.keys(amounts)) if (data[f] !== undefined && data[f] !== null && typeof data[f] !== "number") throw invalid(`"${f}" isn't a number, so it can't be added to`);
  checkData({ ...data, ...amounts });
  const fields = Object.keys(amounts); // checked against FIELD, so safe to inline
  return [
    db
      .prepare(
        `update documents set data = json_set(data, ${fields.map((f) => `'$.${f}', coalesce(json_extract(data, '$.${f}'), 0) + ?`).join(", ")}), changed_by_guest = ?, updated_at = ${NEXT_UPDATED_AT}
         where app_id = ? and env = ? and space_id = ? and collection = ? and id = ? ${fields.map((f) => `and coalesce(json_type(data, '$.${f}'), 'null') in ('null', 'integer', 'real')`).join(" ")}`,
      )
      .bind(...Object.values(amounts), guest ?? null, scope.app, scope.env, scope.space ?? "", collection, row.id),
    mustChange(db),
  ];
}

/** Deletes an item and everything on it. */
function removal(db: D1Database, scope: Scope, collection: string, id: string) {
  const space = scope.space ?? "";
  return db
    .prepare(
      `with recursive gone (collection, id) as (
         select ?, ?
         union
         select d.collection, d.id from documents d join gone g on d.on_collection = g.collection and d.on_id = g.id where d.app_id = ? and d.env = ? and d.space_id = ?
       )
       delete from documents where app_id = ? and env = ? and space_id = ? and (collection, id) in (select collection, id from gone)`,
    )
    .bind(collection, id, scope.app, scope.env, space, scope.app, scope.env, space);
}
const removeDoc = async (db: D1Database, scope: Scope, collection: string, id: string) => void (await removal(db, scope, collection, id).run());

/** An item just saved, or 404 if someone deleted it meanwhile. */
async function savedRow(db: D1Database, scope: Scope, collection: string, id: string) {
  const row = await getRow(db, scope, collection, id);
  if (!row) throw notFound("No such document");
  return row;
}

/** The new list for an item already sent: its author sets it; anyone else can only take themselves off. */
async function nextRecipients(db: D1Database, claims: AppTokenClaims, row: DocRow, to: string[]) {
  const now = JSON.parse(row.sent_to ?? "[]") as string[];
  if (row.owner_id !== claims.sub) {
    const without = now.filter((id) => id !== claims.sub);
    if (to.length !== without.length || !without.every((id) => to.includes(id))) throw forbidden("Only the person who sent this can change who it's sent to. You can take yourself off");
    return without;
  }
  // People it already went to can stay, even if you're no longer connected.
  await checkRecipients(db, claims, await manifestFor(db, claims), claims.sub, to.filter((id) => !now.includes(id)));
  return to.filter((id) => id !== claims.sub);
}

// --- Queries ---

const Scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const Condition = z.union([
  Scalar,
  z
    .object({ eq: Scalar, ne: Scalar, gt: Scalar, gte: Scalar, lt: Scalar, lte: Scalar, in: z.array(Scalar).max(50) })
    .partial()
    .strict(),
]);
const Query = z
  .object({
    where: z.record(z.string(), Condition).optional(),
    orderBy: z.string().optional(),
    limit: z.number().int().min(1).max(MAX_LIMIT).optional(),
    cursor: z.string().optional(),
  })
  .strict();

const bindable = (v: string | number | boolean | null) => (typeof v === "boolean" ? (v ? 1 : 0) : v);

/** SQL for a field: a column for built-ins, json_extract for data fields (name is validated, so safe to inline). */
function fieldSql(name: string, rule: Rule) {
  if (name === "ownerId") return "coalesce(documents.guest_id, documents.owner_id)";
  if (COLUMN_FIELDS[name]) return `documents.${COLUMN_FIELDS[name]}`;
  if (name === "on" && rule.on) return "documents.on_id";
  if (name === "to" && !rule.on && rule.mode === "sent") throw invalid('"to" can\'t be used in a query');
  if (!FIELD.test(name)) throw invalid(`Invalid field name "${name}"`);
  return `json_extract(documents.data, '$.${name}')`;
}

const OPS = { eq: "=", ne: "!=", gt: ">", gte: ">=", lt: "<", lte: "<=" } as const;

function buildWhere(where: z.infer<typeof Query>["where"] = {}, rule: Rule) {
  const clauses: string[] = [];
  const params: (string | number | null)[] = [];
  for (const [field, cond] of Object.entries(where)) {
    const sql = fieldSql(field, rule);
    const ops = cond !== null && typeof cond === "object" ? cond : { eq: cond };
    for (const [op, value] of Object.entries(ops) as [keyof typeof ops, unknown][]) {
      if (op === "in") {
        const values = value as (string | number | boolean | null)[];
        if (!values.length) clauses.push("0");
        else {
          clauses.push(`${sql} in (${values.map(() => "?").join(", ")})`);
          params.push(...values.map(bindable));
        }
      } else if (value === null && (op === "eq" || op === "ne")) {
        clauses.push(`${sql} is ${op === "eq" ? "" : "not "}null`);
      } else {
        clauses.push(`${sql} ${OPS[op as keyof typeof OPS]} ?`);
        params.push(bindable(value as string | number | boolean | null));
      }
    }
  }
  return { clauses, params };
}

// Cursors are offsets: simple and correct for unchanging data. Pages can shift if documents are added between
// requests, which is acceptable for personal apps (docs/sdk.md).
const encodeCursor = (offset: number) => btoa(JSON.stringify({ o: offset }));
function decodeCursor(cursor: string | undefined) {
  if (!cursor) return 0;
  try {
    const o = JSON.parse(atob(cursor)).o;
    if (Number.isInteger(o) && o >= 0) return o as number;
  } catch {}
  throw invalid("Invalid cursor");
}

type Scope = { app: string; env: string; space?: string };

/** One page of a collection. `see` limits it to what a person may see. */
async function runQuery(db: D1Database, scope: Scope, collection: string, rule: Rule, q: z.infer<typeof Query>, see?: Sql | null) {
  const { clauses, params } = buildWhere(q.where, rule);
  if (see) {
    clauses.push(see.sql);
    params.push(...see.params);
  }
  const orderBy = q.orderBy ?? "-createdAt";
  const desc = orderBy.startsWith("-");
  const sortSql = fieldSql(desc ? orderBy.slice(1) : orderBy, rule);
  const limit = q.limit ?? DEFAULT_LIMIT;
  const offset = decodeCursor(q.cursor);

  const { results } = await db
    .prepare(
      `select ${DOC_COLUMNS} from documents
       where app_id = ? and env = ? and space_id = ? and collection = ? ${clauses.map((cl) => `and ${cl}`).join(" ")}
       order by ${sortSql} ${desc ? "desc" : "asc"}, documents.id ${desc ? "desc" : "asc"}
       limit ? offset ?`,
    )
    .bind(scope.app, scope.env, scope.space ?? "", collection, ...params, limit + 1, offset)
    .all<DocRow>();
  const more = results.length > limit;
  return { items: results.slice(0, limit), ...(more && { nextCursor: encodeCursor(offset + limit) }) };
}

// --- Server code (ADR-031) ---
// An app's backend acts as the app: every document in its app and env, except that private, sent and connections items that aren't its
// caller's take "serverReads" in lineform.json (ADR-053). Scope (app, env, caller,
// manifest) is fixed by the API when it loads the isolate; collections must still be declared in lineform.json.

/** `space`: the caller's space in "groups" apps (server code acts within it), else ''. `caller`: who called, a guest too; nobody for webhooks and jobs. */
export type ServerDataScope = { app: string; env: "prod" | "preview"; space?: string; caller?: string; manifest: Manifest; owner: string; onChange?: (collection: string) => void };

/** Who a server write belongs to: someone in the app (`as`), else the app's owner. */
async function serverAuthor(db: D1Database, scope: ServerDataScope, as?: string | null): Promise<Author> {
  if (!as) return { account: scope.owner };
  if (GUEST_ID.test(as)) {
    await requireGuest(db, scope, as);
    return { account: scope.owner, guest: as };
  }
  const member = await db.prepare("select 1 from app_members where app_id = ? and account_id = ?").bind(scope.app, as).first();
  if (!member) throw invalid(`"as" must be someone in this app`);
  return { account: as };
}

async function requireGuest(db: D1Database, scope: Scope, id: string) {
  const guest = await db.prepare("select 1 from app_guests where id = ? and app_id = ? and env = ?").bind(id, scope.app, scope.env).first();
  if (!guest) throw invalid("That guest isn't in this app");
}

const ServerDoc = { data: DocData, as: z.string().nullish(), on: z.string().optional(), to: Placement.shape._to };
const Conditions = { ifUnchanged: When.shape._ifUnchanged, ifMissing: When.shape._ifMissing };
/** One write by an app's server. ctx.data.insert and the others are a batch of one. */
const ServerWrite = z.union([
  z.object({ insert: z.string(), ...ServerDoc }),
  z.object({ set: z.string(), id: z.string(), ...ServerDoc, ...Conditions }),
  z.object({ update: z.string(), id: z.string(), data: DocData, to: ServerDoc.to, ifUnchanged: Conditions.ifUnchanged }),
  z.object({ increment: z.string(), id: z.string(), by: Amounts }),
  z.object({ remove: z.string(), id: z.string() }),
]);
type ServerWrite = z.infer<typeof ServerWrite>;
const MAX_BATCH = 50;

const Fields = z.union([z.string(), z.array(z.string()).max(10)]).optional();
const Aggregate = z.object({ where: Query.shape.where, groupBy: Fields, sum: Fields, avg: Fields, min: Fields, max: Fields }).strict();
const MAX_GROUPS = 1000;

export function serverData(db: D1Database, scope: ServerDataScope) {
  const rules = (raw: string) => {
    const collection = collectionName(raw);
    return { collection, rule: ruleFor(scope.manifest, collection) };
  };
  /** What one person sees (ctx.data.as): their own access, by their role in the caller's group or the app. */
  const view = async (person: string): Promise<Viewer> => {
    if (GUEST_ID.test(person)) {
      await requireGuest(db, scope, person);
      return { sub: person, app: scope.app, role: "guest" };
    }
    const row = await (scope.space
      ? db.prepare("select role from space_members where space_id = ? and account_id = ?").bind(scope.space, person)
      : db.prepare("select role from app_members where app_id = ? and account_id = ?").bind(scope.app, person)
    ).first<{ role: Role }>();
    if (!row) throw invalid(`That person isn't in this ${scope.space ? "group" : "app"}`);
    return { sub: person, app: scope.app, role: row.role };
  };
  const refused = (rule: Rule) =>
    forbidden(`Only the person who added something to "${rule.root}" can have the server read it: use ctx.data.as(ctx.user.id). To read everyone's, add "serverReads": true to "${rule.root}" in lineform.json. People see that before they join`);
  /** What the server may read: everything, or what one person sees. */
  const seeAs = async (rule: Rule, person?: string) => {
    const caller = person !== undefined && person === scope.caller;
    const theirs = person === undefined ? null : visible(rule, await view(person));
    if (!caller && !rule.serverReads) throw refused(rule);
    return both(theirs, caller ? null : serverAllowedThen(scope.caller));
  };
  /** One item to read or change: anything the server may read, or the caller's own. */
  const itemRow = async (collection: string, rule: Rule, id: string) => {
    const mine = serverAllowedThen(scope.caller);
    const row = await getRow(db, scope, collection, id, rule.serverReads ? mine : scope.caller === undefined ? { sql: "0", params: [] } : by({ sub: scope.caller, app: scope.app, role: GUEST_ID.test(scope.caller) ? "guest" : "member" }, "documents"));
    if (!row && (await getRow(db, scope, collection, id))) throw rule.serverReads ? forbidden("This was added before the app's server could read it, so it still can't") : refused(rule);
    return row;
  };
  /** A collection's items that match, as SQL to go after "from". */
  const matching = async (collection: string, rule: Rule, where: z.infer<typeof Query>["where"], person?: string) => {
    const { clauses, params } = buildWhere(where, rule);
    const see = await seeAs(rule, person);
    if (see) {
      clauses.push(see.sql);
      params.push(...see.params);
    }
    return { sql: `documents where app_id = ? and env = ? and space_id = ? and collection = ? ${clauses.map((cl) => `and ${cl}`).join(" ")}`, params: [scope.app, scope.env, scope.space ?? "", collection, ...params] };
  };

  type Planned = { collection: string; rule: Rule; id: string; adds: boolean; statements: D1PreparedStatement[] };

  async function planCreate(collection: string, rule: Rule, id: string, w: { data: Record<string, unknown>; as?: string | null; on?: string; to?: string[] }): Promise<Planned> {
    const at = { on: w.on, to: w.to && [...new Set(w.to)] };
    checkPlacement(rule, collection, w.data, at);
    const text = checkData(w.data);
    const author = await serverAuthor(db, scope, w.as);
    const parent = await parentOf(db, scope, rule, collection, at.on);
    const to = await checkRecipients(db, scope, scope.manifest, author.account, at.to ?? [], true);
    return { collection, rule, id, adds: true, statements: insertion(db, scope, author, collection, rule, id, text, parent, to) };
  }

  async function plan(w: ServerWrite): Promise<Planned> {
    if ("insert" in w) {
      const { collection, rule } = rules(w.insert);
      return planCreate(collection, rule, ulid(), w);
    }
    const id = docId(w.id);
    const { collection, rule } = rules("set" in w ? w.set : "update" in w ? w.update : "increment" in w ? w.increment : w.remove);
    const done = (statements: D1PreparedStatement[]): Planned => ({ collection, rule, id, adds: false, statements });
    const row = await itemRow(collection, rule, id);
    if ("remove" in w) return done([removal(db, scope, collection, id)]);
    if ("set" in w) {
      checkWhen(row, w);
      if (!row) return planCreate(collection, rule, id, w);
    }
    if (!row) throw notFound("No such document");
    if ("increment" in w) return done(addition(db, scope, collection, row, w.by));
    checkWhen(row, w);
    const at: Placement = { on: "on" in w ? w.on : undefined, to: w.to && [...new Set(w.to)] };
    checkPlacement(rule, collection, w.data, at);
    if (at.on !== undefined && at.on !== row.on_id) throw invalid("What an item belongs to can't change");
    const to = at.to && (await checkRecipients(db, scope, scope.manifest, row.owner_id, at.to, true));
    return done(replacement(db, scope, collection, row, checkData("update" in w ? { ...JSON.parse(row.data), ...w.data } : w.data), to));
  }

  /** Saves all of these writes, or none. Returns the items, with null for removed ones. */
  async function write(raw: unknown[]) {
    const writes = raw.map((w) => {
      const parsed = ServerWrite.safeParse(w);
      if (!parsed.success) throw invalid(z.prettifyError(parsed.error));
      return parsed.data;
    });
    const planned = await retrying(async () => {
      const all: Planned[] = [];
      for (const w of writes) all.push(await plan(w));
      if (new Set(all.map((p) => `${p.collection}/${p.id}`)).size < all.length) throw invalid("A batch can change each item only once");
      const adding = all.filter((p) => p.adds).length;
      if (adding) await checkRoom(db, scope, adding);
      await save(db, all.flatMap((p) => p.statements));
      return all;
    });
    for (const c of new Set(planned.flatMap((p) => p.rule.dependents))) scope.onChange?.(c);
    return Promise.all(planned.map(async (p, i) => ("remove" in writes[i]! ? null : docOf(p.rule, await savedRow(db, scope, p.collection, p.id)))));
  }
  const one = async (w: Record<string, unknown>) => (await write([w]))[0];

  return {
    async get(raw: string, id: string, person?: string) {
      const { collection, rule } = rules(raw);
      const r = person === undefined ? await itemRow(collection, rule, docId(id)) : await getRow(db, scope, collection, docId(id), await seeAs(rule, person));
      return r ? docOf(rule, r) : null;
    },
    async query(raw: string, query: unknown = {}, person?: string) {
      const { collection, rule } = rules(raw);
      const page = await runQuery(db, scope, collection, rule, Query.parse(query), await seeAs(rule, person));
      return { ...page, items: page.items.map((r) => docOf(rule, r)) };
    },
    async count(raw: string, where: unknown = {}, person?: string) {
      const { collection, rule } = rules(raw);
      const from = await matching(collection, rule, Query.shape.where.parse(where), person);
      const r = await db.prepare(`select count(*) as n from ${from.sql}`).bind(...from.params).first<{ n: number }>();
      return r?.n ?? 0;
    },
    /** Totals over every matching item: a row for each group, biggest first, or one row without groupBy. */
    async aggregate(raw: string, options: unknown = {}, person?: string) {
      const { collection, rule } = rules(raw);
      const parsed = Aggregate.safeParse(options);
      if (!parsed.success) throw invalid(z.prettifyError(parsed.error));
      const { where, ...o } = parsed.data;
      const list = (f: string | string[] | undefined) => [...new Set(f === undefined ? [] : typeof f === "string" ? [f] : f)];
      const groups = list(o.groupBy);
      const own = (f: string) => !COLUMN_FIELDS[f] && !(f === "on" && rule.on);
      const select = ["count(*) as n"];
      // JSON's true and false come out of SQLite as 1 and 0, so whether a group is one of them is kept beside it.
      groups.forEach((f, i) => select.push(`${fieldSql(f, rule)} as g${i}`, `${own(f) ? `coalesce(json_type(documents.data, '$.${f}') in ('true', 'false'), 0)` : "0"} as b${i}`));
      const totals = (["sum", "avg", "min", "max"] as const).flatMap((op) => list(o[op]).map((field) => ({ op, field, as: `${op}_${field}` })));
      for (const t of totals) {
        const sql = fieldSql(t.field, rule);
        const numeric = t.op === "sum" || t.op === "avg";
        if (numeric && !own(t.field)) throw invalid(`"${t.field}" isn't a number`);
        select.push(`${t.op}(${numeric ? `case when json_type(documents.data, '$.${t.field}') in ('integer', 'real') then ${sql} end` : sql}) as ${t.as}`);
      }
      const from = await matching(collection, rule, where, person);
      const by = groups.map((_, i) => `g${i}, b${i}`).join(", ");
      const { results } = await db
        .prepare(`select ${select.join(", ")} from ${from.sql}${groups.length ? ` group by ${by} order by n desc, ${by} limit ${MAX_GROUPS + 1}` : ""}`)
        .bind(...from.params)
        .all<Record<string, string | number | null>>();
      // Never a part of the answer that looks like all of it.
      if (results.length > MAX_GROUPS) throw invalid(`More than ${MAX_GROUPS} groups. Narrow it down with where`);
      return results.map((r) => {
        const row: Record<string, unknown> = { by: Object.fromEntries(groups.map((f, i) => [f, r[`b${i}`] ? r[`g${i}`] === 1 : r[`g${i}`]])), count: r.n };
        for (const t of totals) ((row[t.op] ??= {}) as Record<string, unknown>)[t.field] = r[t.as] ?? (t.op === "sum" ? 0 : null);
        return row;
      });
    },
    insert: (collection: string, data: unknown, options: object = {}) => one({ ...options, insert: collection, data }),
    set: (collection: string, id: string, data: unknown, options: object = {}) => one({ ...options, set: collection, id, data }),
    update: (collection: string, id: string, patch: unknown, options: object = {}) => one({ ...options, update: collection, id, data: patch }),
    increment: (collection: string, id: string, by: unknown) => one({ increment: collection, id, by }),
    async remove(collection: string, id: string) {
      await write([{ remove: collection, id }]);
    },
    async batch(writes: unknown) {
      if (!Array.isArray(writes) || writes.length > MAX_BATCH) throw invalid(`batch takes a list of up to ${MAX_BATCH} writes`);
      return writes.length ? write(writes) : [];
    },
  };
}

// --- For people lists and reports (ADR-035) ---

/** Who is behind the things someone can see: whoever added them, and whoever else they were sent to. */
export async function peopleSeen(db: D1Database, v: Viewer & Scope, manifest: Manifest | null): Promise<Set<string>> {
  const out = new Set<string>();
  for (const collection of Object.keys(manifest?.collections ?? {})) {
    const rule = ruleFor(manifest, collection);
    if (rule.mode === "private") continue;
    const see = visible(rule, v);
    const where = `documents.app_id = ? and documents.env = ? and documents.space_id = ? and documents.collection = ?${see ? ` and ${see.sql}` : ""}`;
    const params = [v.app, v.env, v.space ?? "", collection, ...(see?.params ?? [])];
    const { results } = await db.prepare(`select distinct documents.owner_id as id from documents where ${where} and documents.guest_id is null`).bind(...params).all<{ id: string }>();
    for (const r of results) out.add(r.id);
    if (rule.on || rule.mode !== "sent") continue;
    const sent = await db
      .prepare(`select distinct s.account_id as id from documents join document_sent s on s.app_id = documents.app_id and s.env = documents.env and s.space_id = documents.space_id and s.collection = documents.collection and s.id = documents.id where ${where}`)
      .bind(...params)
      .all<{ id: string }>();
    for (const r of sent.results) out.add(r.id);
  }
  return out;
}

/** The item someone is reporting, if they can see it and the person they're reporting added it. */
export async function itemForReport(db: D1Database, v: Viewer & Scope, manifest: Manifest | null, collection: string, id: string, by: string) {
  const row = await getRow(db, v, collectionName(collection), docId(id), visible(ruleFor(manifest, collection), v));
  if (!row || row.owner_id !== by) throw notFound("No such item of theirs");
  return { data: row.data };
}

/** Removes a reported item and everything on it, if it's still there. */
export async function removeReportedItem(env: Env, ctx: { waitUntil(p: Promise<unknown>): void }, scope: Scope, collection: string, id: string, by: string) {
  const row = await getRow(env.DB, scope, collection, id);
  if (row?.owner_id !== by) return;
  await removeDoc(env.DB, scope, collection, id);
  ctx.waitUntil(notifyChange(env, scope.app, scope.env, "*", scope.space));
}

// --- Library cards (ADR-029) ---

/**
 * The data an app's card declared (lineform.json card.data), read as this person with the normal access rules, from
 * production. Id queries give a document or null; others up to 20 documents. A query that fails gives null.
 */
export async function readCardData(db: D1Database, claims: AppTokenClaims, manifest: Manifest, vars: { date: string }) {
  const out: Record<string, unknown> = {};
  for (const [name, raw] of Object.entries(manifest.card?.data ?? {})) {
    const q: CardQuery = fillCardQuery(raw, { date: vars.date, me: claims.sub });
    if ("members" in q) {
      out[name] = (await peopleFor(db, claims, sharingOf(manifest), manifest, { forApp: true })).map(({ id, name, isYou }) => ({ id, name, isYou }));
      continue;
    }
    try {
      const rule = ruleFor(manifest, q.collection);
      const see = visible(rule, claims);
      if ("id" in q) {
        const row = DOC_ID.test(q.id) ? await getRow(db, claims, q.collection, q.id, see) : null;
        out[name] = row && docOf(rule, row);
      } else {
        const page = await runQuery(db, claims, q.collection, rule, { where: q.where, orderBy: q.orderBy, limit: q.limit ?? 20 }, see);
        out[name] = page.items.map((r) => docOf(rule, r));
      }
    } catch {
      out[name] = null;
    }
  }
  return out;
}

// The card's data for a running app or a live preview (app token): the same queries the library runs, but in the
// token's env with the token's manifest, so editors can show a card against test data as you write it (ADR-029).
export const cardDataRoutes = new Hono<DataEnv>();
cardDataRoutes.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type"], allowMethods: ["POST"], maxAge: 86400 }));
cardDataRoutes.use("*", requireAppToken);
cardDataRoutes.post("/", async (c) => {
  const claims = c.get("claims");
  const { date } = await parseJson(c.req.raw, z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }));
  const manifest = await manifestFor(c.env.DB, claims);
  if (!manifest?.card) return c.json({ data: {}, declared: false });
  return c.json({ data: await readCardData(c.env.DB, claims, manifest, { date }), declared: true });
});

// --- Routes ---

export const dataRoutes = new Hono<DataEnv>();

// Apps call from lineform://<appId> (iOS) or an opaque origin (web), with bearer tokens and no cookies.
dataRoutes.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type"], allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"], maxAge: 86400 }));
dataRoutes.use("*", requireAppTokenOrGuest);

dataRoutes.post("/:collection/query", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const rule = await ruleOf(c.env.DB, claims, collection);
  const q = await parseJson(c.req.raw, Query);
  const page = await runQuery(c.env.DB, claims, collection, rule, q, visible(rule, claims));
  return c.json({ ...page, items: page.items.map((r) => docOf(rule, r, claims.role)) });
});

/** Adds an item as the caller: on something they can see, or sent to people they share things with. */
async function addDoc(db: D1Database, claims: AppTokenClaims, collection: string, rule: Rule, id: string, data: Record<string, unknown>, place: Placement) {
  if (!canCreate(rule, claims.role)) throw forbidden(claims.role === "guest" ? `Guests can't add to "${collection}"` : `Only admins can add to "${collection}"`);
  const text = checkData(data);
  // The parent collection has the same root, so the same rule decides whether the caller sees the parent.
  const manifest = await manifestFor(db, claims);
  const parent = await parentOf(db, claims, rule, collection, place.on, rule.on ? visible(ruleFor(manifest, rule.on), claims) : null);
  const to = await checkRecipients(db, claims, manifest, claims.sub, place.to ?? []);
  await checkRoom(db, claims, 1, claims.role === "guest");
  await save(db, insertion(db, claims, await authorFrom(db, claims), collection, rule, id, text, parent, to));
  return docOf(rule, await savedRow(db, claims, collection, id), claims.role);
}

dataRoutes.post("/:collection", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const rule = await ruleToWrite(c.env.DB, claims, collection);
  const { data, place } = splitBody(await parseJson(c.req.raw, DocData));
  checkPlacement(rule, collection, data, place);
  const doc = await addDoc(c.env.DB, claims, collection, rule, ulid(), data, place);
  changed(c, claims, collection);
  return c.json(doc, 201);
});

dataRoutes.get("/:collection/:id", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const rule = await ruleOf(c.env.DB, claims, collection);
  return c.json(docOf(rule, await visibleRow(c.env.DB, claims, rule, collection, docId(c.req.param("id"))), claims.role));
});

/** The fields a replacement would change, add or drop. */
const differing = (now: Record<string, unknown>, next: Record<string, unknown>) =>
  [...new Set([...Object.keys(now), ...Object.keys(next)])].filter((k) => JSON.stringify(now[k]) !== JSON.stringify(next[k]));

// Create-or-replace with a caller-chosen id (e.g. one dose per date).
dataRoutes.put("/:collection/:id", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const id = docId(c.req.param("id"));
  const rule = await ruleToWrite(c.env.DB, claims, collection);
  const { data, place, when } = splitBody(await parseJson(c.req.raw, DocData), ["_on", "_to", "_ifUnchanged", "_ifMissing"]);
  checkPlacement(rule, collection, data, place);
  const text = checkData(data);
  return retrying(async () => {
    if (!(await getRow(c.env.DB, claims, collection, id))) {
      checkWhen(null, when);
      const doc = await addDoc(c.env.DB, claims, collection, rule, id, data, place);
      changed(c, claims, collection);
      return c.json(doc, 201);
    }
    const existing = await getRow(c.env.DB, claims, collection, id, visible(rule, claims));
    if (!existing) throw forbidden("That id belongs to someone else's document");
    checkWhen(existing, when);
    if (!canModify(rule, claims.role, existing.owner_id === claims.sub, differing(JSON.parse(existing.data), data))) throw forbidden("You can't change this document");
    if (place.on !== undefined && place.on !== existing.on_id) throw invalid("What an item belongs to can't change");
    const to = place.to && (await nextRecipients(c.env.DB, claims, existing, place.to));
    await save(c.env.DB, replacement(c.env.DB, claims, collection, existing, text, to, guestOf(claims)));
    changed(c, claims, ...(to ? rule.dependents : [collection]));
    return c.json(docOf(rule, await savedRow(c.env.DB, claims, collection, id), claims.role));
  });
});

// Changes some fields, or with `_add`, adds to numbers.
dataRoutes.patch("/:collection/:id", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const id = docId(c.req.param("id"));
  const rule = await ruleToWrite(c.env.DB, claims, collection);
  const { data: patch, place, when, add } = splitBody(await parseJson(c.req.raw, DocData), ["_on", "_to", "_ifUnchanged", "_add"]);
  checkPlacement(rule, collection, patch, place);
  if (add && (Object.keys(patch).length || place.on !== undefined || place.to || when.ifUnchanged !== undefined)) throw invalid("Adding to a number is a write of its own");
  // Taking yourself off something sent to you isn't changing it, so it needs no right to.
  const onlyRecipients = !add && place.to !== undefined && !Object.keys(patch).length;
  return retrying(async () => {
    const row = await visibleRow(c.env.DB, claims, rule, collection, id);
    if (place.on !== undefined && place.on !== row.on_id) throw invalid("What an item belongs to can't change");
    if (!onlyRecipients && !canModify(rule, claims.role, row.owner_id === claims.sub, Object.keys(add ?? patch))) throw forbidden("You can't change this document");
    checkWhen(row, when);
    const to = place.to && (await nextRecipients(c.env.DB, claims, row, place.to));
    const text = add ? "" : checkData({ ...JSON.parse(row.data), ...patch });
    await save(c.env.DB, add ? addition(c.env.DB, claims, collection, row, add, guestOf(claims)) : replacement(c.env.DB, claims, collection, row, text, to, guestOf(claims)));
    changed(c, claims, ...(to ? rule.dependents : [collection]));
    return c.json(docOf(rule, await savedRow(c.env.DB, claims, collection, id), claims.role));
  });
});

dataRoutes.delete("/:collection/:id", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const rule = await ruleToWrite(c.env.DB, claims, collection);
  const row = await visibleRow(c.env.DB, claims, rule, collection, docId(c.req.param("id")));
  if (!canModify(rule, claims.role, row.owner_id === claims.sub, null)) {
    // Your photo, your comments section: whoever added an item can also delete what others put on it.
    const parent = rule.on && row.on_id ? await getRow(c.env.DB, claims, rule.on, row.on_id) : null;
    if (claims.role === "guest" || parent?.owner_id !== claims.sub) throw forbidden("You can't delete this document");
  }
  await removeDoc(c.env.DB, claims, collection, row.id);
  changed(c, claims, ...rule.dependents);
  return c.body(null, 204);
});

// --- Reading another app's exported collections (ADR-025) ---
// Allowed when: this app's lineform.json lists the other app in `reads`; the other app's live lineform.json exports the
// collection (only shared/readonly ones can be); and both apps have the same owner, or the other app's owner granted
// this app. Always the other app's production data, read-only, without who wrote each document.

/** Only what was shared with everyone when it was added. */
const SHARED_THEN: Sql = { sql: "(documents.seen_by is null or documents.seen_by like 'shared%' or documents.seen_by like 'readonly%')", params: [] };

export const exportRoutes = new Hono<DataEnv>();
exportRoutes.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type"], allowMethods: ["POST"], maxAge: 86400 }));
exportRoutes.use("*", requireAppToken);

exportRoutes.post("/:appId/:collection/query", async (c) => {
  const claims = c.get("claims");
  const providerId = c.req.param("appId");
  const collection = collectionName(c.req.param("collection"));
  const q = await parseJson(c.req.raw, Query);

  const own = await manifestFor(c.env.DB, claims);
  if (!own?.reads?.includes(providerId)) throw forbidden(`Add "${providerId}" to "reads" in lineform.json to read that app's data`);

  const provider = await c.env.DB.prepare(
    `select a.owner_id, d.manifest, (select owner_id from apps where id = ?) as consumer_owner,
       exists(select 1 from app_grants where provider_app_id = a.id and consumer_app_id = ?) as granted
     from apps a left join deployments d on d.id = a.live_deployment_id where a.id = ? and a.taken_down is null`,
  )
    .bind(claims.app, claims.app, providerId)
    .first<{ owner_id: string; manifest: string | null; consumer_owner: string; granted: number }>();
  if (!provider) throw notFound("No such app");
  const manifest = provider.manifest ? (JSON.parse(provider.manifest) as Manifest) : null;
  const access = manifest && Object.hasOwn(manifest.collections, collection) ? manifest.collections[collection]!.access : undefined;
  if (manifest?.exports?.[collection] !== "read" || (access !== "shared" && access !== "readonly")) {
    throw notFound(`That app doesn't export "${collection}"`);
  }
  if (provider.owner_id !== provider.consumer_owner && !provider.granted) {
    throw forbidden("That app's owner hasn't allowed this app to read its data yet");
  }

  const page = await runQuery(c.env.DB, { app: providerId, env: "prod" }, collection, ruleFor(manifest, collection), q, SHARED_THEN);
  const items = page.items.map((r) => {
    const { ownerId: _, _guest: __, ...doc } = toDoc(r, false) as ReturnType<typeof toDoc> & { _guest?: unknown };
    return doc;
  });
  return c.json({ ...page, items });
});

// --- Export (account route, admin-checked by the caller) ---

/**
 * What someone sees of an app's live data, from outside it: the same as inside, in every group they're in (ADR-053). Running the app
 * shows its owner no more than anyone else. Collections the live version no longer has show them their own items.
 */
async function ownView(db: D1Database, app: { id: string; role: Role }, me: string) {
  const { manifest } = await liveVersion(db, app.id);
  const spaces = sharingOf(manifest).groups === "spaces";
  const inGroups = (admins: boolean) => `documents.space_id in (select space_id from space_members where account_id = ? and role ${admins ? "!=" : "="} 'member')`;
  return (collection: string): Sql => {
    if (!manifest || !Object.hasOwn(manifest.collections, collection)) return by({ sub: me, app: app.id, role: "member" }, "documents");
    const rule = ruleFor(manifest, collection);
    const as = (role: Role) => visible(rule, { sub: me, app: app.id, role });
    if (!spaces) return as(app.role) ?? { sql: "1", params: [] };
    const [admin, member] = [as("admin"), as("member")];
    return {
      sql: `((${inGroups(true)}${admin ? ` and ${admin.sql}` : ""}) or (${inGroups(false)}${member ? ` and ${member.sql}` : ""}))`,
      params: [me, ...(admin?.params ?? []), me, ...(member?.params ?? [])],
    };
  };
}

type Counted = { name: string; count: number; hidden: number; lastUpdated: string };
/** Each collection, with how many of its items this person sees, and how many more there are. */
async function countCollections(db: D1Database, app: { id: string; role: Role }, env: "prod" | "preview", me: string): Promise<Counted[]> {
  const see = env === "prod" ? await ownView(db, app, me) : () => null;
  const { results } = await db.prepare("select collection, count(*) as n from documents where app_id = ? and env = ? group by collection order by collection").bind(app.id, env).all<{ collection: string; n: number }>();
  return Promise.all(
    results.map(async ({ collection, n }) => {
      const mine = see(collection);
      const r = await db.prepare(`select count(*) as n, max(updated_at) as last from documents where app_id = ? and env = ? and collection = ?${mine ? ` and ${mine.sql}` : ""}`).bind(app.id, env, collection, ...(mine?.params ?? [])).first<{ n: number; last: string | null }>();
      return { name: collection, count: r!.n, hidden: n - r!.n, lastUpdated: r!.last ?? "" };
    }),
  );
}

/** The production documents someone sees, grouped by collection, and how many of each they don't. */
export async function exportDocuments(db: D1Database, app: { id: string; role: Role }, me: string) {
  const see = await ownView(db, app, me);
  const data: Record<string, ReturnType<typeof toDoc>[]> = {};
  const hidden: Record<string, number> = {};
  for (const c of await countCollections(db, app, "prod", me)) {
    if (c.hidden) hidden[c.name] = c.hidden;
    if (!c.count) continue;
    const mine = see(c.name);
    const { results } = await db.prepare(`select ${DOC_COLUMNS} from documents where app_id = ? and env = 'prod' and collection = ? and ${mine.sql} order by created_at`).bind(app.id, c.name, ...mine.params).all<DocRow>();
    data[c.name] = results.map((r) => toDoc(r));
  }
  return { data, hidden };
}

/** Everything one person added to an app. */
export async function myDocuments(db: D1Database, appId: string, me: string) {
  const { results } = await db.prepare(`select collection, ${DOC_COLUMNS} from documents where app_id = ? and env = 'prod' and owner_id = ? and guest_id is null order by collection, created_at`).bind(appId, me).all<DocRow & { collection: string }>();
  const out: Record<string, ReturnType<typeof toDoc>[]> = {};
  for (const r of results) (out[r.collection] ??= []).push(toDoc(r));
  return out;
}

// --- Data viewer (account routes, mounted at /v1/apps; owners and admins) ---
// Live data is read-only here, and they see what they see in the app: other people's private things are only counted.
// Test (preview) data can be edited, deleted and reset: it's the playground.

type AccountEnv = AppEnv;
export const dataViewerRoutes = new Hono<AccountEnv>();
dataViewerRoutes.use("/:appId/data", requireAccount);
dataViewerRoutes.use("/:appId/data/*", requireAccount);

const ViewerEnv = z.enum(["prod", "preview"]);
async function viewerApp(c: Context<AccountEnv>) {
  const row = await c.env.DB.prepare("select role from app_members where app_id = ? and account_id = ?")
    .bind(c.req.param("appId"), c.get("account").id)
    .first<{ role: Role }>();
  if (!row) throw notFound("No such app");
  if (!isAdmin(row.role)) throw forbidden("Only owners and admins can see an app's data");
  const env = ViewerEnv.safeParse(c.req.query("env") ?? "prod");
  if (!env.success) throw invalid("env must be prod or preview");
  return { appId: c.req.param("appId")!, env: env.data, role: row.role, me: c.get("account").id };
}
const testDataOnly = (env: string) => {
  if (env !== "preview") throw forbidden("Live data is read-only here; change it through the app");
};

dataViewerRoutes.get("/:appId/data", async (c) => {
  const { appId, env, role, me } = await viewerApp(c);
  return c.json({ env, collections: await countCollections(c.env.DB, { id: appId, role }, env, me) });
});

dataViewerRoutes.get("/:appId/data/:collection", async (c) => {
  const { appId, env, role, me } = await viewerApp(c);
  const collection = collectionName(c.req.param("collection"));
  const see = env === "prod" ? (await ownView(c.env.DB, { id: appId, role }, me))(collection) : null;
  const offset = decodeCursor(c.req.query("cursor"));
  const limit = 50;
  const { results } = await c.env.DB.prepare(
    `select ${DOC_COLUMNS}, case when documents.guest_id is null then iif(documents.owner_id = ? or ${SHARES_NAME("documents.app_id", "documents.owner_id")}, ${NAME("a")}, '${NAMELESS}') end as owner_name
     from documents left join accounts a on a.id = documents.owner_id
     where documents.app_id = ? and documents.env = ? and documents.collection = ?${see ? ` and ${see.sql}` : ""} order by documents.updated_at desc, documents.id desc limit ? offset ?`,
  )
    .bind(me, appId, env, collection, ...(see?.params ?? []), limit + 1, offset)
    .all<DocRow & { owner_name: string | null }>();
  const more = results.length > limit;
  return c.json({
    items: results.slice(0, limit).map((r) => ({ ...toDoc(r), ownerName: r.owner_name })),
    ...(more && { nextCursor: encodeCursor(offset + limit) }),
  });
});

dataViewerRoutes.put("/:appId/data/:collection/:id", async (c) => {
  const { appId, env } = await viewerApp(c);
  testDataOnly(env);
  const collection = collectionName(c.req.param("collection"));
  const id = docId(c.req.param("id"));
  const text = checkData(await parseJson(c.req.raw, DocData));
  await c.env.DB.prepare(
    `insert into documents (app_id, env, collection, id, owner_id, data) values (?, 'preview', ?, ?, ?, ?)
     on conflict (app_id, env, space_id, collection, id) do update set data = excluded.data, updated_at = ${NEXT_UPDATED_AT}`,
  )
    .bind(appId, collection, id, c.get("account").id, text)
    .run();
  const row = await getRow(c.env.DB, { app: appId, env: "preview" }, collection, id);
  changed(c, { app: appId, env: "preview" } as AppTokenClaims, collection);
  return c.json(toDoc(row!));
});

dataViewerRoutes.delete("/:appId/data/:collection/:id", async (c) => {
  const { appId, env } = await viewerApp(c);
  testDataOnly(env);
  const collection = collectionName(c.req.param("collection"));
  await removeDoc(c.env.DB, { app: appId, env: "preview" }, collection, docId(c.req.param("id")));
  changed(c, { app: appId, env: "preview" } as AppTokenClaims, collection);
  return c.body(null, 204);
});

/** "Reset test data": every preview document of the app. */
dataViewerRoutes.delete("/:appId/data", async (c) => {
  const { appId, env } = await viewerApp(c);
  testDataOnly(env);
  const r = await c.env.DB.prepare("delete from documents where app_id = ? and env = 'preview'").bind(appId).run();
  changed(c, { app: appId, env: "preview" } as AppTokenClaims, "*");
  return c.json({ deleted: r.meta.changes ?? 0 });
});

// --- Runtime errors from apps (read by Develop and the MCP get_runtime_errors tool) ---

export const errorRoutes = new Hono<DataEnv>();
errorRoutes.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type"], allowMethods: ["POST"], maxAge: 86400 }));
errorRoutes.use("*", requireAppTokenOrGuest);

errorRoutes.post("/", async (c) => {
  const claims = c.get("claims");
  const body = await parseJson(
    c.req.raw,
    z.object({
      message: z.string().min(1).max(2000),
      stack: z.string().max(10_000).optional(),
      context: z.record(z.string(), z.unknown()).optional(),
    }),
  );
  if (claims.role === "guest" && rateLimited(`guest-errors:${claims.sub}`, 20)) return c.body(null, 202);
  // Live-preview errors show up in the preview itself; there's no deployment to file them under.
  if (claims.dep === DEV_DEPLOYMENT) return c.body(null, 202);
  // Its maker reads these. An app that isn't allowed to send anything out can't do it this way either: only that something went wrong.
  if (claims.env === "prod" && claims.role !== "owner") {
    const { manifest, server } = await versionOf(c.env.DB, claims);
    if (privacyOf(manifest, server).sealed) Object.assign(body, { message: "Something went wrong (what it said isn't shared, because this app keeps people's things to themselves)", stack: undefined, context: undefined });
  }
  await c.env.DB.prepare("insert into runtime_errors (app_id, deployment_id, account_id, message, stack, context) values (?, ?, ?, ?, ?, ?)")
    .bind(claims.app, claims.dep, claims.role === "guest" ? null : claims.sub, body.message, body.stack ?? null, body.context ? JSON.stringify(body.context) : null)
    .run();
  return c.body(null, 202);
});
