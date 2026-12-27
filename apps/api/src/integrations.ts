// Integrations (ADR-025): owners' service keys, the service proxy that uses them, and grants that let other apps read
// an app's exported collections. Declared connections (`connects`) need no server code: they're in the app's CSP.
import { isPublicHostname, type Manifest } from "@lineform/contracts";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { appForMember, requireAdmin } from "./apps";
import { requireAccount } from "./auth";
import { manifestFor, requireAppToken, type DataEnv } from "./data";
import type { AppEnv, Env } from "./env";
import { ApiError, invalid, notFound, parseJson } from "./errors";

// --- Encrypting keys at rest: AES-GCM, bound to the app and service so a row can't be moved to another app ---

const encoder = new TextEncoder();

async function secretsKey(secret: string) {
  const raw = await crypto.subtle.digest("SHA-256", encoder.encode(`app-secrets:${secret}`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encryptSecret(secret: string, appId: string, service: string, value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(`${appId}:${service}`) }, await secretsKey(secret), encoder.encode(value));
  const bytes = new Uint8Array([...iv, ...new Uint8Array(ct)]);
  return btoa(String.fromCharCode(...bytes));
}

async function decryptSecret(secret: string, appId: string, service: string, stored: string) {
  const bytes = Uint8Array.from(atob(stored), (ch) => ch.charCodeAt(0));
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: encoder.encode(`${appId}:${service}`) },
    await secretsKey(secret),
    bytes.slice(12),
  );
  return new TextDecoder().decode(pt);
}

// --- Account routes (mounted at /v1/apps): keys and grants, owners and admins only ---

/** A value the app's server reads itself (ctx.secret). Kept apart from service keys of the same name. */
export async function serverSecret(env: Env, appId: string, name: string) {
  const id = `secret:${name}`;
  const row = await env.DB.prepare("select ciphertext from app_secrets where app_id = ? and service = ?").bind(appId, id).first<{ ciphertext: string }>();
  return row && decryptSecret(env.SECRETS_KEY, appId, id, row.ciphertext);
}

export const integrationRoutes = new Hono<AppEnv>();
integrationRoutes.use("*", requireAccount);

/** A service in lineform.json, or "secret:<name>" for one of its "secrets". */
const ServiceParam = z.string().regex(/^([a-z][a-z0-9-]{0,39}|secret:[a-z][a-z0-9_]{0,39})$/);

// Which services have a key. Values are write-only: they never leave the server again.
integrationRoutes.get("/:appId/secrets", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const { results } = await c.env.DB.prepare("select service, updated_at from app_secrets where app_id = ? order by service")
    .bind(app.id)
    .all<{ service: string; updated_at: string }>();
  return c.json({ keys: results.map((r) => ({ service: r.service, updatedAt: r.updated_at })) });
});

integrationRoutes.put("/:appId/secrets/:service", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const service = ServiceParam.parse(c.req.param("service"));
  const { value } = await parseJson(c.req.raw, z.object({ value: z.string().trim().min(1).max(4096) }));
  await c.env.DB.prepare(
    `insert into app_secrets (app_id, service, ciphertext) values (?, ?, ?)
     on conflict (app_id, service) do update set ciphertext = excluded.ciphertext, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  )
    .bind(app.id, service, await encryptSecret(c.env.SECRETS_KEY, app.id, service, value))
    .run();
  return c.body(null, 204);
});

integrationRoutes.delete("/:appId/secrets/:service", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  await c.env.DB.prepare("delete from app_secrets where app_id = ? and service = ?").bind(app.id, c.req.param("service")).run();
  return c.body(null, 204);
});

// Other apps allowed to read this app's exported collections.
integrationRoutes.get("/:appId/grants", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const { results } = await c.env.DB.prepare(
    `select a.id, a.name, a.icon, a.color, g.created_at from app_grants g join apps a on a.id = g.consumer_app_id
     where g.provider_app_id = ? order by g.created_at`,
  )
    .bind(app.id)
    .all<{ id: string; name: string; icon: string | null; color: string | null; created_at: string }>();
  return c.json({ grants: results.map((r) => ({ appId: r.id, name: r.name, icon: r.icon, color: r.color, createdAt: r.created_at })) });
});

integrationRoutes.post("/:appId/grants", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  requireAdmin(app);
  const { appId: consumerId } = await parseJson(c.req.raw, z.object({ appId: z.uuid() }));
  if (consumerId === app.id) throw invalid("An app can always read its own data");
  const consumer = await c.env.DB.prepare("select id, name from apps where id = ?").bind(consumerId).first<{ id: string; name: string }>();
  if (!consumer) throw notFound("No app with that id");
  await c.env.DB.prepare("insert or ignore into app_grants (provider_app_id, consumer_app_id, created_by) values (?, ?, ?)")
    .bind(app.id, consumer.id, account.id)
    .run();
  return c.json({ appId: consumer.id, name: consumer.name }, 201);
});

integrationRoutes.delete("/:appId/grants/:consumerId", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  await c.env.DB.prepare("delete from app_grants where provider_app_id = ? and consumer_app_id = ?").bind(app.id, c.req.param("consumerId")).run();
  return c.body(null, 204);
});

// --- The service proxy (mounted at /v1/services), called by apps with their app token ---
// /v1/services/<name>/<path>?<query> → <services.name.url>/<path>?<query>, with the owner's key added. Only to the
// declared URL (same host, under its path), https, no redirects followed, a few safe headers each way.

export const MAX_SERVICE_BODY_BYTES = 1024 * 1024;
const RATE_PER_MINUTE = 120;
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const FORWARD_REQUEST_HEADERS = ["accept", "accept-language", "content-type"];
const FORWARD_RESPONSE_HEADERS = ["content-type", "content-language", "etag", "last-modified"];

// Best effort, per Worker instance: stops a runaway loop in an app from burning through the owner's API quota.
const recentCalls = new Map<string, number[]>();
export function rateLimited(key: string, now = Date.now()) {
  const calls = (recentCalls.get(key) ?? []).filter((t) => now - t < 60_000);
  calls.push(now);
  recentCalls.set(key, calls);
  if (recentCalls.size > 10_000) recentCalls.clear();
  return calls.length > RATE_PER_MINUTE;
}

/** The upstream URL for a proxied call, or null if the path would escape the service's base URL. */
export function serviceTarget(base: string, rest: string, search: string) {
  const baseUrl = new URL(base);
  const basePath = baseUrl.pathname.replace(/\/$/, "");
  const target = new URL(baseUrl.origin);
  target.pathname = basePath + (rest && !rest.startsWith("/") ? `/${rest}` : rest);
  target.search = search;
  const path = target.pathname;
  if (target.origin !== baseUrl.origin || !(path === (basePath || "/") || path.startsWith(`${basePath}/`))) return null;
  return target;
}

type ServiceDef = NonNullable<Manifest["services"]>[string];

/** Adds the owner's key for a service to an outgoing request (query or header), or throws missing_key. */
export async function applyServiceKey(env: Env, appId: string, name: string, service: ServiceDef, target: URL, headers: Headers) {
  if (!service.key) return;
  const row = await env.DB.prepare("select ciphertext from app_secrets where app_id = ? and service = ?").bind(appId, name).first<{ ciphertext: string }>();
  if (!row) throw new ApiError(409, "missing_key", `The app's owner hasn't added the key for "${name}" yet`);
  const key = await decryptSecret(env.SECRETS_KEY, appId, name, row.ciphertext);
  if ("header" in service.key) headers.set(service.key.header, (service.key.prefix ?? "") + key);
  else target.searchParams.set(service.key.query, key);
}

export const serviceRoutes = new Hono<DataEnv>();
serviceRoutes.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type", "Accept"], allowMethods: METHODS, maxAge: 86400 }));
serviceRoutes.use("*", requireAppToken);

serviceRoutes.on(METHODS, ["/:service", "/:service/*"], async (c) => {
  const claims = c.get("claims");
  const name = c.req.param("service");
  const service = (await manifestFor(c.env.DB, claims))?.services?.[name];
  if (!service) throw notFound(`"${name}" isn't one of this app's services in lineform.json`);
  const base = new URL(service.url);
  if (base.protocol !== "https:" || !isPublicHostname(base.hostname)) throw invalid("Services must be public https URLs");

  if (rateLimited(`${claims.app}:${claims.sub}`)) throw new ApiError(429, "rate_limited", "Too many calls to services; slow down");

  const url = new URL(c.req.url);
  const prefix = `/v1/services/${name}`;
  const target = serviceTarget(service.url, url.pathname.slice(prefix.length), url.search);
  if (!target) throw invalid("That path isn't under the service's URL");

  const headers = new Headers();
  for (const h of FORWARD_REQUEST_HEADERS) {
    const v = c.req.header(h);
    if (v) headers.set(h, v);
  }
  await applyServiceKey(c.env, claims.app, name, service, target, headers);

  let body: ArrayBuffer | undefined;
  if (c.req.method !== "GET") {
    body = await c.req.raw.arrayBuffer();
    if (body.byteLength > MAX_SERVICE_BODY_BYTES) throw new ApiError(413, "too_large", "Requests to services are limited to 1 MB");
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, { method: c.req.method, headers, body, redirect: "manual" });
  } catch {
    throw new ApiError(502, "service_unreachable", `Couldn't reach ${base.hostname}`);
  }
  const out = new Headers({ "Cache-Control": "no-store" });
  for (const h of FORWARD_RESPONSE_HEADERS) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
});
