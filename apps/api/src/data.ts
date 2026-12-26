// The data API, and the only module that touches the `documents` table (docs/security.md, invariant 3).
// Every query is scoped by app_id + env + space_id from the verified app token, never from the request. space_id is
// '' in apps with one group; in "spaces" apps it's the space the token was issued for (ADR-033).
import { fillCardQuery, sharingOf, type AccessMode, type CardQuery, type Manifest } from "@euclid/contracts";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { requireAccount } from "./auth";
import type { AppEnv, Env, Role } from "./env";
import { ApiError, forbidden, invalid, notFound, parseJson, unauthorized } from "./errors";
import { notifyChange } from "./live";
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

/**
 * "circle" is how a "shared" collection behaves in a circles app (ADR-033): each person reads their own documents and
 * those of people they're connected with in the app; changing works like "shared".
 */
type Mode = AccessMode | "circle";

const canReadAll = (mode: Mode, role: Role) => mode === "shared" || mode === "readonly" || (mode === "collect" && isAdmin(role));
const canCreate = (mode: Mode, role: Role) => mode !== "readonly" || isAdmin(role);

/** Owner is the caller, or someone they're connected with in this app. As SQL over `owner_id`, without listing ids. */
const CIRCLE_SQL = "(owner_id = ? or owner_id in (select case when a = ? then b else a end from app_connections where app_id = ? and (a = ? or b = ?)))";
const circleParams = (claims: { sub: string; app: string }) => [claims.sub, claims.sub, claims.app, claims.sub, claims.sub];

/** Whose documents a read may return: everyone's, the caller's only, or the caller's circle. */
type ReadLimit = { owner: string } | { circle: { sub: string; app: string } } | undefined;
function readLimit(mode: Mode, claims: AppTokenClaims): ReadLimit {
  if (mode === "circle") return { circle: claims };
  return canReadAll(mode, claims.role) ? undefined : { owner: claims.sub };
}

/** In a circles app, "shared" collections become "circle". */
function effectiveMode(mode: AccessMode, sharing: unknown): Mode {
  return mode === "shared" && sharingOf({ sharing } as Partial<Manifest>).see === "connections" ? "circle" : mode;
}
function canModify(mode: Mode, role: Role, isOwner: boolean) {
  if (mode === "private") return isOwner;
  if (mode === "readonly") return isAdmin(role);
  return isOwner || isAdmin(role);
}

// --- Auth: app tokens only ---

export const requireAppToken: MiddlewareHandler<DataEnv> = async (c, next) => {
  const header = c.req.header("Authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) throw unauthorized("App token required");
  if (!looksLikeJwt(token)) throw forbidden("Data endpoints only accept app tokens from the Euclid shell");
  const claims = await verifyAppToken(token, c.env.APP_TOKEN_SECRET);
  if (!claims) throw unauthorized("App token expired or invalid");
  c.set("claims", claims);
  await next();
};

/** The euclid.json that governs a token: the deployment's, or for live-preview sessions the person's working copy. */
export async function manifestFor(db: D1Database, claims: AppTokenClaims): Promise<Manifest | null> {
  const row =
    claims.dep === DEV_DEPLOYMENT
      ? await db.prepare("select manifest from dev_manifests where app_id = ? and account_id = ?").bind(claims.app, claims.sub).first<{ manifest: string }>()
      : await db.prepare("select manifest from deployments where id = ? and app_id = ?").bind(claims.dep, claims.app).first<{ manifest: string | null }>();
  return row?.manifest ? JSON.parse(row.manifest) : null;
}

async function accessMode(db: D1Database, claims: AppTokenClaims, collection: string): Promise<Mode> {
  // Live-preview sessions use the manifest from the person's working copy; everything else, the deployment's.
  const cols = "json_extract(manifest, '$.collections.' || ? || '.access') as mode, json_extract(manifest, '$.sharing') as sharing";
  const row =
    claims.dep === DEV_DEPLOYMENT
      ? await db.prepare(`select ${cols} from dev_manifests where app_id = ? and account_id = ?`).bind(collection, claims.app, claims.sub).first<{ mode: AccessMode | null; sharing: string | null }>()
      : await db.prepare(`select ${cols} from deployments where id = ? and app_id = ?`).bind(collection, claims.dep, claims.app).first<{ mode: AccessMode | null; sharing: string | null }>();
  if (!row?.mode) throw new ApiError(400, "unknown_collection", `Collection "${collection}" is not declared in euclid.json`);
  // json_extract gives a preset as plain text and an object as JSON text.
  let sharing: unknown = row.sharing;
  if (typeof sharing === "string" && sharing.startsWith("{")) sharing = JSON.parse(sharing);
  return effectiveMode(row.mode, sharing);
}

async function inCircle(db: D1Database, claims: AppTokenClaims, ownerId: string) {
  if (ownerId === claims.sub) return true;
  const [a, b] = claims.sub < ownerId ? [claims.sub, ownerId] : [ownerId, claims.sub];
  return !!(await db.prepare("select 1 from app_connections where app_id = ? and a = ? and b = ?").bind(claims.app, a, b).first());
}

// --- Live data (ADR-032): tell everyone with the app open that a collection changed ---

/** "*" means everything (test data was reset). Runs after the response; never fails a write. */
function changed(c: { env: Env; executionCtx: { waitUntil(p: Promise<unknown>): void } }, claims: AppTokenClaims, collection: string) {
  c.executionCtx.waitUntil(notifyChange(c.env, claims.app, claims.env, collection, claims.space));
}

// --- Documents ---

type DocRow = { id: string; owner_id: string; data: string; created_at: string; updated_at: string };
const toDoc = (r: DocRow) => ({ ...JSON.parse(r.data), id: r.id, ownerId: r.owner_id, createdAt: r.created_at, updatedAt: r.updated_at });

const DocData = z.record(z.string(), z.unknown());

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

async function getRow(db: D1Database, claims: AppTokenClaims, collection: string, id: string) {
  return db
    .prepare("select id, owner_id, data, created_at, updated_at from documents where app_id = ? and env = ? and space_id = ? and collection = ? and id = ?")
    .bind(claims.app, claims.env, claims.space ?? "", collection, id)
    .first<DocRow>();
}

/** A document the caller is allowed to see; others look like they don't exist. */
async function visibleRow(db: D1Database, claims: AppTokenClaims, mode: Mode, collection: string, id: string) {
  const row = await getRow(db, claims, collection, id);
  if (!row || !(await canSee(db, claims, mode, row.owner_id))) throw notFound("No such document");
  return row;
}

async function canSee(db: D1Database, claims: AppTokenClaims, mode: Mode, ownerId: string) {
  if (mode === "circle") return inCircle(db, claims, ownerId);
  return canReadAll(mode, claims.role) || ownerId === claims.sub;
}

async function insertDoc(db: D1Database, claims: AppTokenClaims, collection: string, id: string, text: string) {
  const count = await db
    .prepare("select count(*) as n from documents where app_id = ? and env = ?")
    .bind(claims.app, claims.env)
    .first<{ n: number }>();
  if (count!.n >= MAX_DOCS_PER_APP_ENV) throw new ApiError(429, "quota_exceeded", "This app has reached 10,000 documents");
  await db
    .prepare("insert into documents (app_id, env, space_id, collection, id, owner_id, data) values (?, ?, ?, ?, ?, ?, ?)")
    .bind(claims.app, claims.env, claims.space ?? "", collection, id, claims.sub, text)
    .run();
  return (await getRow(db, claims, collection, id))!;
}

async function replaceData(db: D1Database, claims: AppTokenClaims, collection: string, id: string, text: string) {
  await db
    .prepare(
      `update documents set data = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       where app_id = ? and env = ? and space_id = ? and collection = ? and id = ?`,
    )
    .bind(text, claims.app, claims.env, claims.space ?? "", collection, id)
    .run();
  return (await getRow(db, claims, collection, id))!;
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
function fieldSql(name: string) {
  if (COLUMN_FIELDS[name]) return COLUMN_FIELDS[name];
  if (!FIELD.test(name)) throw invalid(`Invalid field name "${name}"`);
  return `json_extract(data, '$.${name}')`;
}

const OPS = { eq: "=", ne: "!=", gt: ">", gte: ">=", lt: "<", lte: "<=" } as const;

function buildWhere(where: z.infer<typeof Query>["where"] = {}) {
  const clauses: string[] = [];
  const params: (string | number | null)[] = [];
  for (const [field, cond] of Object.entries(where)) {
    const sql = fieldSql(field);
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

/** One page of a collection. `whose` narrows whose documents: one person's (private, collect) or a circle's. */
async function runQuery(db: D1Database, scope: Scope, collection: string, q: z.infer<typeof Query>, whose?: ReadLimit) {
  const { clauses, params } = buildWhere(q.where);
  if (whose && "owner" in whose) {
    clauses.push("owner_id = ?");
    params.push(whose.owner);
  } else if (whose) {
    clauses.push(CIRCLE_SQL);
    params.push(...circleParams(whose.circle));
  }
  const orderBy = q.orderBy ?? "-createdAt";
  const desc = orderBy.startsWith("-");
  const sortSql = fieldSql(desc ? orderBy.slice(1) : orderBy);
  const limit = q.limit ?? DEFAULT_LIMIT;
  const offset = decodeCursor(q.cursor);

  const { results } = await db
    .prepare(
      `select id, owner_id, data, created_at, updated_at from documents
       where app_id = ? and env = ? and space_id = ? and collection = ? ${clauses.map((cl) => `and ${cl}`).join(" ")}
       order by ${sortSql} ${desc ? "desc" : "asc"}, id ${desc ? "desc" : "asc"}
       limit ? offset ?`,
    )
    .bind(scope.app, scope.env, scope.space ?? "", collection, ...params, limit + 1, offset)
    .all<DocRow>();
  const more = results.length > limit;
  return { items: results.slice(0, limit), ...(more && { nextCursor: encodeCursor(offset + limit) }) };
}

// --- Server code (ADR-031) ---
// An app's backend acts as the app: every document in its app and env, whatever the access mode. Scope (app, env,
// manifest) is fixed by the API when it loads the isolate; collections must still be declared in euclid.json.

/** `space`: the caller's space in "spaces" apps (server code acts within it), else ''. */
export type ServerDataScope = { app: string; env: "prod" | "preview"; space?: string; manifest: Manifest; owner: string; onChange?: (collection: string) => void };

function serverCollection(scope: ServerDataScope, raw: string) {
  const collection = collectionName(raw);
  if (!scope.manifest.collections[collection]) throw new ApiError(400, "unknown_collection", `Collection "${collection}" is not declared in euclid.json`);
  return collection;
}

/** Who a server write belongs to: someone in the app (`as`), else the app's owner. */
async function serverAuthor(db: D1Database, scope: ServerDataScope, as?: string) {
  if (!as) return scope.owner;
  const member = await db.prepare("select 1 from app_members where app_id = ? and account_id = ?").bind(scope.app, as).first();
  if (!member) throw invalid(`"as" must be someone in this app`);
  return as;
}

export function serverData(db: D1Database, scope: ServerDataScope) {
  const claimsFor = (sub: string) => ({ app: scope.app, env: scope.env, space: scope.space ?? "", sub }) as AppTokenClaims;
  const row = (collection: string, id: string) => getRow(db, claimsFor(scope.owner), collection, id);
  return {
    async get(collection: string, id: string) {
      const r = await row(serverCollection(scope, collection), docId(id));
      return r ? toDoc(r) : null;
    },
    async query(collection: string, query: unknown = {}) {
      const page = await runQuery(db, scope, serverCollection(scope, collection), Query.parse(query));
      return { ...page, items: page.items.map(toDoc) };
    },
    async count(collection: string, where: unknown = {}) {
      const { clauses, params } = buildWhere(Query.shape.where.parse(where));
      const r = await db
        .prepare(`select count(*) as n from documents where app_id = ? and env = ? and space_id = ? and collection = ? ${clauses.map((cl) => `and ${cl}`).join(" ")}`)
        .bind(scope.app, scope.env, scope.space ?? "", serverCollection(scope, collection), ...params)
        .first<{ n: number }>();
      return r?.n ?? 0;
    },
    async insert(collection: string, doc: unknown, options: { as?: string } = {}) {
      const text = checkData(DocData.parse(doc));
      const c = serverCollection(scope, collection);
      const out = toDoc(await insertDoc(db, claimsFor(await serverAuthor(db, scope, options.as)), c, ulid(), text));
      scope.onChange?.(c);
      return out;
    },
    async set(collection: string, id: string, doc: unknown, options: { as?: string } = {}) {
      const c = serverCollection(scope, collection);
      const text = checkData(DocData.parse(doc));
      const out = (await row(c, docId(id)))
        ? toDoc(await replaceData(db, claimsFor(scope.owner), c, id, text))
        : toDoc(await insertDoc(db, claimsFor(await serverAuthor(db, scope, options.as)), c, id, text));
      scope.onChange?.(c);
      return out;
    },
    async update(collection: string, id: string, patch: unknown) {
      const c = serverCollection(scope, collection);
      const existing = await row(c, docId(id));
      if (!existing) throw notFound("No such document");
      const out = toDoc(await replaceData(db, claimsFor(scope.owner), c, id, checkData({ ...JSON.parse(existing.data), ...DocData.parse(patch) })));
      scope.onChange?.(c);
      return out;
    },
    async remove(collection: string, id: string) {
      const c = serverCollection(scope, collection);
      await db
        .prepare("delete from documents where app_id = ? and env = ? and space_id = ? and collection = ? and id = ?")
        .bind(scope.app, scope.env, scope.space ?? "", c, docId(id))
        .run();
      scope.onChange?.(c);
    },
  };
}

// --- Library cards (ADR-029) ---

/**
 * The data an app's card declared (euclid.json card.data), read as this person with the normal access rules, from
 * production. Id queries give a document or null; others up to 20 documents. A query that fails gives null.
 */
export async function readCardData(db: D1Database, claims: AppTokenClaims, manifest: Manifest, vars: { date: string }) {
  const out: Record<string, unknown> = {};
  for (const [name, raw] of Object.entries(manifest.card?.data ?? {})) {
    const q: CardQuery = fillCardQuery(raw, { date: vars.date, me: claims.sub });
    if ("members" in q) {
      const { results } = await db
        .prepare(
          claims.space
            ? "select m.account_id, a.display_name, a.email from space_members m join accounts a on a.id = m.account_id where m.space_id = ? order by m.added_at"
            : "select m.account_id, a.display_name, a.email from app_members m join accounts a on a.id = m.account_id where m.app_id = ? order by m.added_at",
        )
        .bind(claims.space ?? claims.app)
        .all<{ account_id: string; display_name: string | null; email: string }>();
      out[name] = results.map((r) => ({ id: r.account_id, name: r.display_name?.trim() || r.email.split("@")[0]!, isYou: r.account_id === claims.sub }));
      continue;
    }
    const declared = manifest.collections[q.collection]?.access;
    const mode = declared && effectiveMode(declared, manifest.sharing);
    if (!mode) {
      out[name] = null;
      continue;
    }
    try {
      if ("id" in q) {
        const row = DOC_ID.test(q.id) ? await getRow(db, claims, q.collection, q.id) : null;
        out[name] = row && (await canSee(db, claims, mode, row.owner_id)) ? toDoc(row) : null;
      } else {
        const page = await runQuery(db, claims, q.collection, { where: q.where, orderBy: q.orderBy, limit: q.limit ?? 20 }, readLimit(mode, claims));
        out[name] = page.items.map(toDoc);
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

// Apps call from euclid://<appId> (iOS) or an opaque origin (web), with bearer tokens and no cookies.
dataRoutes.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type"], allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"], maxAge: 86400 }));
dataRoutes.use("*", requireAppToken);

dataRoutes.post("/:collection/query", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const mode = await accessMode(c.env.DB, claims, collection);
  const q = await parseJson(c.req.raw, Query);
  const page = await runQuery(c.env.DB, claims, collection, q, readLimit(mode, claims));
  return c.json({ ...page, items: page.items.map(toDoc) });
});

dataRoutes.post("/:collection", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const mode = await accessMode(c.env.DB, claims, collection);
  if (!canCreate(mode, claims.role)) throw forbidden(`Only admins can add to "${collection}"`);
  const text = checkData(await parseJson(c.req.raw, DocData));
  const doc = toDoc(await insertDoc(c.env.DB, claims, collection, ulid(), text));
  changed(c, claims, collection);
  return c.json(doc, 201);
});

dataRoutes.get("/:collection/:id", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const mode = await accessMode(c.env.DB, claims, collection);
  return c.json(toDoc(await visibleRow(c.env.DB, claims, mode, collection, docId(c.req.param("id")))));
});

// Create-or-replace with a caller-chosen id (e.g. one dose per date).
dataRoutes.put("/:collection/:id", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const id = docId(c.req.param("id"));
  const mode = await accessMode(c.env.DB, claims, collection);
  const text = checkData(await parseJson(c.req.raw, DocData));
  const existing = await getRow(c.env.DB, claims, collection, id);
  if (!existing) {
    if (!canCreate(mode, claims.role)) throw forbidden(`Only admins can add to "${collection}"`);
    const doc = toDoc(await insertDoc(c.env.DB, claims, collection, id, text));
    changed(c, claims, collection);
    return c.json(doc, 201);
  }
  if (!(await canSee(c.env.DB, claims, mode, existing.owner_id))) throw forbidden("That id belongs to someone else's document");
  if (!canModify(mode, claims.role, existing.owner_id === claims.sub)) throw forbidden("You can't change this document");
  const doc = toDoc(await replaceData(c.env.DB, claims, collection, id, text));
  changed(c, claims, collection);
  return c.json(doc);
});

dataRoutes.patch("/:collection/:id", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const mode = await accessMode(c.env.DB, claims, collection);
  const row = await visibleRow(c.env.DB, claims, mode, collection, docId(c.req.param("id")));
  if (!canModify(mode, claims.role, row.owner_id === claims.sub)) throw forbidden("You can't change this document");
  const patch = await parseJson(c.req.raw, DocData);
  const merged = { ...JSON.parse(row.data), ...patch };
  const doc = toDoc(await replaceData(c.env.DB, claims, collection, row.id, checkData(merged)));
  changed(c, claims, collection);
  return c.json(doc);
});

dataRoutes.delete("/:collection/:id", async (c) => {
  const claims = c.get("claims");
  const collection = collectionName(c.req.param("collection"));
  const mode = await accessMode(c.env.DB, claims, collection);
  const row = await visibleRow(c.env.DB, claims, mode, collection, docId(c.req.param("id")));
  if (!canModify(mode, claims.role, row.owner_id === claims.sub)) throw forbidden("You can't delete this document");
  await c.env.DB.prepare("delete from documents where app_id = ? and env = ? and space_id = ? and collection = ? and id = ?")
    .bind(claims.app, claims.env, claims.space ?? "", collection, row.id)
    .run();
  changed(c, claims, collection);
  return c.body(null, 204);
});

// --- Reading another app's exported collections (ADR-025) ---
// Allowed when: this app's euclid.json lists the other app in `reads`; the other app's live euclid.json exports the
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
  if (!own?.reads?.includes(providerId)) throw forbidden(`Add "${providerId}" to "reads" in euclid.json to read that app's data`);

  const provider = await c.env.DB.prepare(
    `select a.owner_id, d.manifest, (select owner_id from apps where id = ?) as consumer_owner,
       exists(select 1 from app_grants where provider_app_id = a.id and consumer_app_id = ?) as granted
     from apps a left join deployments d on d.id = a.live_deployment_id where a.id = ?`,
  )
    .bind(claims.app, claims.app, providerId)
    .first<{ owner_id: string; manifest: string | null; consumer_owner: string; granted: number }>();
  if (!provider) throw notFound("No such app");
  const manifest = provider.manifest ? (JSON.parse(provider.manifest) as Manifest) : null;
  const access = manifest?.collections[collection]?.access;
  if (manifest?.exports?.[collection] !== "read" || (access !== "shared" && access !== "readonly")) {
    throw notFound(`That app doesn't export "${collection}"`);
  }
  if (provider.owner_id !== provider.consumer_owner && !provider.granted) {
    throw forbidden("That app's owner hasn't allowed this app to read its data yet");
  }

  const page = await runQuery(c.env.DB, { app: providerId, env: "prod" }, collection, q);
  const items = page.items.map((r) => {
    const { ownerId: _, ...doc } = toDoc(r);
    return doc;
  });
  return c.json({ ...page, items });
});

// --- Export (account route, admin-checked by the caller) ---

/** Every production document of an app, grouped by collection. For "download my data" (users own their data). */
export async function exportDocuments(db: D1Database, appId: string) {
  const { results } = await db
    .prepare("select collection, id, owner_id, data, created_at, updated_at from documents where app_id = ? and env = 'prod' order by collection, created_at")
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
    `select d.id, d.owner_id, d.data, d.created_at, d.updated_at, a.email as owner_email from documents d left join accounts a on a.id = d.owner_id
     where d.app_id = ? and d.env = ? and d.collection = ? order by d.updated_at desc, d.id desc limit ? offset ?`,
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
  const row = await getRow(c.env.DB, { sub: "", app: appId, env: "preview", role: "owner", dep: "" }, collection, id);
  changed(c, { app: appId, env: "preview" } as AppTokenClaims, collection);
  return c.json(toDoc(row!));
});

dataViewerRoutes.delete("/:appId/data/:collection/:id", async (c) => {
  const { appId, env } = await viewerApp(c);
  testDataOnly(env);
  const collection = collectionName(c.req.param("collection"));
  await c.env.DB.prepare("delete from documents where app_id = ? and env = 'preview' and space_id = '' and collection = ? and id = ?")
    .bind(appId, collection, docId(c.req.param("id")))
    .run();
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
