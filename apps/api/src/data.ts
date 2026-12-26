// The data API, and the only module that touches the `documents` table (docs/security.md, invariant 3).
// Every query is scoped by app_id + env + space_id from the verified app token, never from the request. space_id is
// '' in apps with one group; in "groups" apps it's the group (space) the token was issued for (ADR-034).
import { fillCardQuery, rootCollection, sharingOf, withDependents, type AccessMode, type CardQuery, type Manifest } from "@lineform/contracts";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { requireAccount } from "./auth";
import { BLOCKED_WITH } from "./blocks";
import type { AppEnv, Env, Role } from "./env";
import { ApiError, forbidden, invalid, notFound, parseJson, unauthorized } from "./errors";
import { notifyChange } from "./live";
import { peopleFor } from "./people";
import { DEV_DEPLOYMENT, looksLikeJwt, verifyAppToken, type AppTokenClaims } from "./tokens";

export type DataEnv = { Bindings: Env; Variables: { claims: AppTokenClaims } };

export const MAX_DOC_BYTES = 64 * 1024;
export const MAX_DOCS_PER_APP_ENV = 10_000;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const RESERVED = new Set(["id", "ownerId", "createdAt", "updatedAt"]);
const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const DOC_ID = /^[A-Za-z0-9_-]{1,64}$/;
const COLUMN_FIELDS: Record<string, string> = { createdAt: "created_at", updatedAt: "updated_at", ownerId: "owner_id", id: "id" };

const isAdmin = (role: Role) => role === "owner" || role === "admin";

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
    mode: access === "shared" && sharingOf(manifest).see === "connections" ? "connections" : access,
    on: c.on ?? null,
    root,
    edit: c.edit === "anyone",
    dependents: withDependents(collections, collection),
  };
}

type Sql = { sql: string; params: (string | number | null)[] };
type Viewer = { sub: string; app: string; role: Role };

/** Which rows of `t` (a documents table or alias) this person sees under a mode. Null: all of them. */
function visibleIn(mode: Mode, v: Viewer, t: string): Sql | null {
  if (mode === "shared" || mode === "readonly" || (mode === "collect" && isAdmin(v.role))) return null;
  if (mode === "connections")
    return {
      sql: `(${t}.owner_id = ? or ${t}.owner_id in (select case when a = ? then b else a end from app_connections where app_id = ? and (a = ? or b = ?)))`,
      params: [v.sub, v.sub, v.app, v.sub, v.sub],
    };
  if (mode === "sent")
    return {
      sql: `(${t}.owner_id = ? or exists (select 1 from document_sent s where s.app_id = ${t}.app_id and s.env = ${t}.env and s.space_id = ${t}.space_id and s.collection = ${t}.collection and s.id = ${t}.id and s.account_id = ?))`,
      params: [v.sub, v.sub],
    };
  return { sql: `${t}.owner_id = ?`, params: [v.sub] };
}

const both = (...parts: (Sql | null)[]): Sql | null => {
  const some = parts.filter((p) => p !== null);
  return some.length ? { sql: some.map((p) => p.sql).join(" and "), params: some.flatMap((p) => p.params) } : null;
};

/** Leaves out what's by someone with a block between them and this person (ADR-035). */
const notBlocked = (v: Viewer, t: string): Sql => ({ sql: `${t}.owner_id not in (${BLOCKED_WITH})`, params: [v.sub, v.sub] });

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
  // What an app's makers post ("readonly") and collect stays visible: blocking is between people sharing with each other.
  const between = rule.blocks && rule.mode !== "readonly" && rule.mode !== "collect" && rule.mode !== "private";
  if (!rule.on) return both(visibleIn(rule.mode, v, "documents"), between ? notBlocked(v, "documents") : null);
  const root = both(visibleIn(rule.mode, v, "r"), between ? notBlocked(v, "r") : null);
  return both(rule.blocks ? notBlocked(v, "documents") : null, rule.blocks ? chainNotBlocked(v, "documents", rule.depth - 1) : null, onVisible(rule, root));
}

function onVisible(rule: Rule, root: Sql | null): Sql {
  return {
    sql: `documents.root_collection = ? and exists (select 1 from documents r where r.app_id = documents.app_id and r.env = documents.env and r.space_id = documents.space_id
      and r.collection = documents.root_collection and r.id = documents.root_id${root ? ` and ${root.sql}` : ""})`,
    params: [rule.root, ...(root?.params ?? [])],
  };
}

const canCreate = (rule: Rule, role: Role) => !!rule.on || rule.mode !== "readonly" || isAdmin(role);

/** Whether someone who sees an item may change it. */
function canModify(rule: Rule, role: Role, isOwner: boolean) {
  if (rule.edit || (isOwner && (rule.on || rule.mode !== "readonly"))) return true;
  return !rule.on && (rule.mode === "shared" || rule.mode === "collect" || rule.mode === "readonly") && isAdmin(role);
}

// --- Auth: app tokens only ---

export const requireAppToken: MiddlewareHandler<DataEnv> = async (c, next) => {
  const header = c.req.header("Authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) throw unauthorized("App token required");
  if (!looksLikeJwt(token)) throw forbidden("Data endpoints only accept app tokens from the Lineform shell");
  const claims = await verifyAppToken(token, c.env.APP_TOKEN_SECRET);
  if (!claims) throw unauthorized("App token expired or invalid");
  c.set("claims", claims);
  await next();
};

/** The lineform.json that governs a token: the deployment's, or for live-preview sessions the person's working copy. */
export async function manifestFor(db: D1Database, claims: AppTokenClaims): Promise<Manifest | null> {
  const row =
    claims.dep === DEV_DEPLOYMENT
      ? await db.prepare("select manifest from dev_manifests where app_id = ? and account_id = ?").bind(claims.app, claims.sub).first<{ manifest: string }>()
      : await db.prepare("select manifest from deployments where id = ? and app_id = ?").bind(claims.dep, claims.app).first<{ manifest: string | null }>();
  return row?.manifest ? JSON.parse(row.manifest) : null;
}

async function ruleOf(db: D1Database, claims: AppTokenClaims, collection: string): Promise<Rule> {
  return ruleFor(await manifestFor(db, claims), collection);
}

// --- Live data (ADR-032): tell everyone with the app open that a collection changed ---

/** "*" means everything (test data was reset). Runs after the response; never fails a write. */
function changed(c: { env: Env; executionCtx: { waitUntil(p: Promise<unknown>): void } }, claims: AppTokenClaims, ...collections: string[]) {
  for (const collection of collections) c.executionCtx.waitUntil(notifyChange(c.env, claims.app, claims.env, collection, claims.space));
}

// --- Documents ---

type DocRow = { id: string; owner_id: string; data: string; created_at: string; updated_at: string; on_id: string | null; sent_to: string | null };
const DOC_COLUMNS = `documents.id, documents.owner_id, documents.data, documents.created_at, documents.updated_at, documents.on_id,
  (select json_group_array(s.account_id) from document_sent s where s.app_id = documents.app_id and s.env = documents.env and s.space_id = documents.space_id
    and s.collection = documents.collection and s.id = documents.id) as sent_to`;
/** `sent`: whether it's a "sent" collection, whose items always say who they were sent to. */
const toDoc = (r: DocRow, sent = r.sent_to !== null && r.sent_to !== "[]") => ({
  ...JSON.parse(r.data),
  ...(r.on_id !== null && { on: r.on_id }),
  ...(sent && { to: JSON.parse(r.sent_to ?? "[]") as string[] }),
  id: r.id,
  ownerId: r.owner_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});
/** Items of "sent" collections have `to`, those of "on" collections `on`; their own fields can't use those names. */
const docOf = (rule: Rule, r: DocRow) => toDoc(r, !rule.on && rule.mode === "sent");

const DocData = z.record(z.string(), z.unknown());

export const MAX_SENT_TO = 50;
const Placement = z.object({ _on: z.string().optional(), _to: z.array(z.string().min(1).max(64)).max(MAX_SENT_TO, `An item can be sent to at most ${MAX_SENT_TO} people`).optional() });
type Placement = { on?: string; to?: string[] };

/** A write's body: the item's own fields, plus `_on` (what it belongs to) and `_to` (who it's sent to). */
function splitBody(body: Record<string, unknown>): { data: Record<string, unknown>; place: Placement } {
  const { _on, _to, ...data } = body;
  const parsed = Placement.safeParse({ _on, _to });
  if (!parsed.success) throw invalid(parsed.error.issues[0]!.message);
  return { data, place: { on: parsed.data._on, to: parsed.data._to && [...new Set(parsed.data._to)] } };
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
export function ulid(now = Date.now()) {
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

async function insertDoc(db: D1Database, claims: Scope & { sub: string }, collection: string, id: string, text: string, parent: Parent | null = null, to: string[] = []) {
  const count = await db
    .prepare("select count(*) as n from documents where app_id = ? and env = ?")
    .bind(claims.app, claims.env)
    .first<{ n: number }>();
  if (count!.n >= MAX_DOCS_PER_APP_ENV) throw new ApiError(429, "quota_exceeded", "This app has reached 10,000 documents");
  await db.batch([
    db
      .prepare("insert into documents (app_id, env, space_id, collection, id, owner_id, data, on_collection, on_id, root_collection, root_id) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(claims.app, claims.env, claims.space ?? "", collection, id, claims.sub, text, parent?.collection ?? null, parent?.id ?? null, parent?.rootCollection ?? null, parent?.rootId ?? null),
    ...to.map((person) => sentRow(db, claims, collection, id, person)),
  ]);
  return (await getRow(db, claims, collection, id))!;
}

async function replaceData(db: D1Database, claims: Scope, collection: string, id: string, text: string, to?: string[]) {
  await db.batch([
    db
      .prepare(
        `update documents set data = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         where app_id = ? and env = ? and space_id = ? and collection = ? and id = ?`,
      )
      .bind(text, claims.app, claims.env, claims.space ?? "", collection, id),
    ...(to
      ? [
          db.prepare("delete from document_sent where app_id = ? and env = ? and space_id = ? and collection = ? and id = ?").bind(claims.app, claims.env, claims.space ?? "", collection, id),
          ...to.map((person) => sentRow(db, claims, collection, id, person)),
        ]
      : []),
  ]);
  return (await getRow(db, claims, collection, id))!;
}

/** Deletes an item and everything on it. */
async function removeDoc(db: D1Database, scope: Scope, collection: string, id: string) {
  const space = scope.space ?? "";
  await db
    .prepare(
      `with recursive gone (collection, id) as (
         select ?, ?
         union
         select d.collection, d.id from documents d join gone g on d.on_collection = g.collection and d.on_id = g.id where d.app_id = ? and d.env = ? and d.space_id = ?
       )
       delete from documents where app_id = ? and env = ? and space_id = ? and (collection, id) in (select collection, id from gone)`,
    )
    .bind(collection, id, scope.app, scope.env, space, scope.app, scope.env, space)
    .run();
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
// An app's backend acts as the app: every document in its app and env, whatever the access mode. Scope (app, env,
// manifest) is fixed by the API when it loads the isolate; collections must still be declared in lineform.json.

/** `space`: the caller's space in "groups" apps (server code acts within it), else ''. */
export type ServerDataScope = { app: string; env: "prod" | "preview"; space?: string; manifest: Manifest; owner: string; onChange?: (collection: string) => void };

/** Who a server write belongs to: someone in the app (`as`), else the app's owner. */
async function serverAuthor(db: D1Database, scope: ServerDataScope, as?: string) {
  if (!as) return scope.owner;
  const member = await db.prepare("select 1 from app_members where app_id = ? and account_id = ?").bind(scope.app, as).first();
  if (!member) throw invalid(`"as" must be someone in this app`);
  return as;
}

type ServerWrite = { as?: string; on?: string; to?: string[] };

export function serverData(db: D1Database, scope: ServerDataScope) {
  const rules = (raw: string) => {
    const collection = collectionName(raw);
    return { collection, rule: ruleFor(scope.manifest, collection) };
  };
  const changed = (rule: Rule) => rule.dependents.forEach((c) => scope.onChange?.(c));
  /** What one person sees (ctx.data.as): their own access, by their role in the caller's group or the app. */
  const view = async (person: string) => {
    const row = await (scope.space
      ? db.prepare("select role from space_members where space_id = ? and account_id = ?").bind(scope.space, person)
      : db.prepare("select role from app_members where app_id = ? and account_id = ?").bind(scope.app, person)
    ).first<{ role: Role }>();
    if (!row) throw invalid(`That person isn't in this ${scope.space ? "group" : "app"}`);
    return { sub: person, app: scope.app, role: row.role };
  };
  const seeAs = async (rule: Rule, person?: string) => (person === undefined ? null : visible(rule, await view(person)));
  const place = (o: ServerWrite): Placement => splitBody({ _on: o.on, _to: o.to }).place;

  const create = async (collection: string, rule: Rule, id: string, doc: Record<string, unknown>, options: ServerWrite) => {
    const at = place(options);
    checkPlacement(rule, collection, doc, at);
    const text = checkData(doc);
    const author = await serverAuthor(db, scope, options.as);
    const parent = await parentOf(db, scope, rule, collection, at.on);
    const to = await checkRecipients(db, scope, scope.manifest, author, at.to ?? [], true);
    return docOf(rule, await insertDoc(db, { ...scope, sub: author }, collection, id, text, parent, to));
  };
  const replace = async (collection: string, rule: Rule, row: DocRow, doc: Record<string, unknown>, options: ServerWrite) => {
    const at = place(options);
    checkPlacement(rule, collection, doc, at);
    if (at.on !== undefined && at.on !== row.on_id) throw invalid("What an item belongs to can't change");
    const to = at.to && (await checkRecipients(db, scope, scope.manifest, row.owner_id, at.to, true));
    return docOf(rule, await replaceData(db, scope, collection, row.id, checkData(doc), to));
  };

  return {
    async get(raw: string, id: string, person?: string) {
      const { collection, rule } = rules(raw);
      const r = await getRow(db, scope, collection, docId(id), await seeAs(rule, person));
      return r ? docOf(rule, r) : null;
    },
    async query(raw: string, query: unknown = {}, person?: string) {
      const { collection, rule } = rules(raw);
      const page = await runQuery(db, scope, collection, rule, Query.parse(query), await seeAs(rule, person));
      return { ...page, items: page.items.map((r) => docOf(rule, r)) };
    },
    async count(raw: string, where: unknown = {}, person?: string) {
      const { collection, rule } = rules(raw);
      const { clauses, params } = buildWhere(Query.shape.where.parse(where), rule);
      const see = await seeAs(rule, person);
      if (see) {
        clauses.push(see.sql);
        params.push(...see.params);
      }
      const r = await db
        .prepare(`select count(*) as n from documents where app_id = ? and env = ? and space_id = ? and collection = ? ${clauses.map((cl) => `and ${cl}`).join(" ")}`)
        .bind(scope.app, scope.env, scope.space ?? "", collection, ...params)
        .first<{ n: number }>();
      return r?.n ?? 0;
    },
    async insert(raw: string, doc: unknown, options: ServerWrite = {}) {
      const { collection, rule } = rules(raw);
      const out = await create(collection, rule, ulid(), DocData.parse(doc), options);
      changed(rule);
      return out;
    },
    async set(raw: string, id: string, doc: unknown, options: ServerWrite = {}) {
      const { collection, rule } = rules(raw);
      const existing = await getRow(db, scope, collection, docId(id));
      const data = DocData.parse(doc);
      const out = existing ? await replace(collection, rule, existing, data, options) : await create(collection, rule, id, data, options);
      changed(rule);
      return out;
    },
    async update(raw: string, id: string, patch: unknown, options: ServerWrite = {}) {
      const { collection, rule } = rules(raw);
      const existing = await getRow(db, scope, collection, docId(id));
      if (!existing) throw notFound("No such document");
      const out = await replace(collection, rule, existing, { ...JSON.parse(existing.data), ...DocData.parse(patch) }, options);
      changed(rule);
      return out;
    },
    async remove(raw: string, id: string) {
      const { collection, rule } = rules(raw);
      await removeDoc(db, scope, collection, docId(id));
      changed(rule);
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
    const { results } = await db.prepare(`select distinct documents.owner_id as id from documents where ${where}`).bind(...params).all<{ id: string }>();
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
      out[name] = (await peopleFor(db, claims, sharingOf(manifest), manifest)).map(({ id, name, isYou }) => ({ id, name, isYou }));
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
dataRoutes.use("*", requireAppToken);

dataRoutes.post("/:collection/query", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const rule = await ruleOf(c.env.DB, claims, collection);
  const q = await parseJson(c.req.raw, Query);
  const page = await runQuery(c.env.DB, claims, collection, rule, q, visible(rule, claims));
  return c.json({ ...page, items: page.items.map((r) => docOf(rule, r)) });
});

/** Adds an item as the caller: on something they can see, or sent to people they share things with. */
async function addDoc(db: D1Database, claims: AppTokenClaims, collection: string, rule: Rule, id: string, data: Record<string, unknown>, place: Placement) {
  if (!canCreate(rule, claims.role)) throw forbidden(`Only admins can add to "${collection}"`);
  const text = checkData(data);
  // The parent collection has the same root, so the same rule decides whether the caller sees the parent.
  const manifest = await manifestFor(db, claims);
  const parent = await parentOf(db, claims, rule, collection, place.on, rule.on ? visible(ruleFor(manifest, rule.on), claims) : null);
  const to = await checkRecipients(db, claims, manifest, claims.sub, place.to ?? []);
  return docOf(rule, await insertDoc(db, claims, collection, id, text, parent, to));
}

dataRoutes.post("/:collection", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const rule = await ruleOf(c.env.DB, claims, collection);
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
  return c.json(docOf(rule, await visibleRow(c.env.DB, claims, rule, collection, docId(c.req.param("id")))));
});

// Create-or-replace with a caller-chosen id (e.g. one dose per date).
dataRoutes.put("/:collection/:id", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const id = docId(c.req.param("id"));
  const rule = await ruleOf(c.env.DB, claims, collection);
  const { data, place } = splitBody(await parseJson(c.req.raw, DocData));
  checkPlacement(rule, collection, data, place);
  const text = checkData(data);
  if (!(await getRow(c.env.DB, claims, collection, id))) {
    const doc = await addDoc(c.env.DB, claims, collection, rule, id, data, place);
    changed(c, claims, collection);
    return c.json(doc, 201);
  }
  const existing = await getRow(c.env.DB, claims, collection, id, visible(rule, claims));
  if (!existing) throw forbidden("That id belongs to someone else's document");
  if (!canModify(rule, claims.role, existing.owner_id === claims.sub)) throw forbidden("You can't change this document");
  if (place.on !== undefined && place.on !== existing.on_id) throw invalid("What an item belongs to can't change");
  const to = place.to && (await nextRecipients(c.env.DB, claims, existing, place.to));
  const doc = docOf(rule, await replaceData(c.env.DB, claims, collection, id, text, to));
  changed(c, claims, ...(to ? rule.dependents : [collection]));
  return c.json(doc);
});

dataRoutes.patch("/:collection/:id", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const rule = await ruleOf(c.env.DB, claims, collection);
  const row = await visibleRow(c.env.DB, claims, rule, collection, docId(c.req.param("id")));
  const { data: patch, place } = splitBody(await parseJson(c.req.raw, DocData));
  checkPlacement(rule, collection, patch, place);
  if (place.on !== undefined && place.on !== row.on_id) throw invalid("What an item belongs to can't change");
  // Taking yourself off something sent to you isn't changing it, so it needs no right to.
  const onlyRecipients = place.to !== undefined && !Object.keys(patch).length;
  if (!onlyRecipients && !canModify(rule, claims.role, row.owner_id === claims.sub)) throw forbidden("You can't change this document");
  const to = place.to && (await nextRecipients(c.env.DB, claims, row, place.to));
  const merged = { ...JSON.parse(row.data), ...patch };
  const doc = docOf(rule, await replaceData(c.env.DB, claims, collection, row.id, checkData(merged), to));
  changed(c, claims, ...(to ? rule.dependents : [collection]));
  return c.json(doc);
});

dataRoutes.delete("/:collection/:id", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const rule = await ruleOf(c.env.DB, claims, collection);
  const row = await visibleRow(c.env.DB, claims, rule, collection, docId(c.req.param("id")));
  if (!canModify(rule, claims.role, row.owner_id === claims.sub)) {
    // Your photo, your comments section: whoever added an item can also delete what others put on it.
    const parent = rule.on && row.on_id ? await getRow(c.env.DB, claims, rule.on, row.on_id) : null;
    if (parent?.owner_id !== claims.sub) throw forbidden("You can't delete this document");
  }
  await removeDoc(c.env.DB, claims, collection, row.id);
  changed(c, claims, ...rule.dependents);
  return c.body(null, 204);
});

// --- Reading another app's exported collections (ADR-025) ---
// Allowed when: this app's lineform.json lists the other app in `reads`; the other app's live lineform.json exports the
// collection (only shared/readonly ones can be); and both apps have the same owner, or the other app's owner granted
// this app. Always the other app's production data, read-only, without who wrote each document.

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
     from apps a left join deployments d on d.id = a.live_deployment_id where a.id = ?`,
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

  const page = await runQuery(c.env.DB, { app: providerId, env: "prod" }, collection, ruleFor(manifest, collection), q);
  const items = page.items.map((r) => {
    const { ownerId: _, ...doc } = toDoc(r, false);
    return doc;
  });
  return c.json({ ...page, items });
});

// --- Export (account route, admin-checked by the caller) ---

/** Every production document of an app, grouped by collection. For "download my data" (users own their data). */
export async function exportDocuments(db: D1Database, appId: string) {
  const { results } = await db
    .prepare(`select collection, ${DOC_COLUMNS} from documents where app_id = ? and env = 'prod' order by collection, created_at`)
    .bind(appId)
    .all<DocRow & { collection: string }>();
  const out: Record<string, ReturnType<typeof toDoc>[]> = {};
  for (const r of results) (out[r.collection] ??= []).push(toDoc(r));
  return out;
}

// --- Data viewer (account routes, mounted at /v1/apps; owners and admins) ---
// Live data is read-only here: admins can already download all of it, but changing other people's private documents
// would be new power. Test (preview) data can be edited, deleted and reset: it's the playground.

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
  return { appId: c.req.param("appId")!, env: env.data };
}
const testDataOnly = (env: string) => {
  if (env !== "preview") throw forbidden("Live data is read-only here; change it through the app");
};

dataViewerRoutes.get("/:appId/data", async (c) => {
  const { appId, env } = await viewerApp(c);
  const { results } = await c.env.DB.prepare("select collection, count(*) as n, max(updated_at) as last from documents where app_id = ? and env = ? group by collection order by collection")
    .bind(appId, env)
    .all<{ collection: string; n: number; last: string }>();
  return c.json({ env, collections: results.map((r) => ({ name: r.collection, count: r.n, lastUpdated: r.last })) });
});

dataViewerRoutes.get("/:appId/data/:collection", async (c) => {
  const { appId, env } = await viewerApp(c);
  const collection = collectionName(c.req.param("collection"));
  const offset = decodeCursor(c.req.query("cursor"));
  const limit = 50;
  const { results } = await c.env.DB.prepare(
    `select ${DOC_COLUMNS}, a.email as owner_email from documents left join accounts a on a.id = documents.owner_id
     where documents.app_id = ? and documents.env = ? and documents.collection = ? order by documents.updated_at desc, documents.id desc limit ? offset ?`,
  )
    .bind(appId, env, collection, limit + 1, offset)
    .all<DocRow & { owner_email: string | null }>();
  const more = results.length > limit;
  return c.json({
    items: results.slice(0, limit).map((r) => ({ ...toDoc(r), ownerEmail: r.owner_email })),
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
     on conflict (app_id, env, space_id, collection, id) do update set data = excluded.data, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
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
errorRoutes.use("*", requireAppToken);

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
  // Live-preview errors show up in the preview itself; there's no deployment to file them under.
  if (claims.dep === DEV_DEPLOYMENT) return c.body(null, 202);
  await c.env.DB.prepare("insert into runtime_errors (app_id, deployment_id, account_id, message, stack, context) values (?, ?, ?, ?, ?, ?)")
    .bind(claims.app, claims.dep, claims.sub, body.message, body.stack ?? null, body.context ? JSON.stringify(body.context) : null)
    .run();
  return c.body(null, 202);
});
