// Calls to an app's own server (ADR-031, ADR-044, docs/backends.md):
// - /v1/server/<appId>/<path>: from the app, with its token, which decides the app, env, version and caller.
// - /hooks/<appId>/<path>: from other services, to the live version. Nobody is signed in; the app checks who's calling.
// - Scheduled jobs: every minute, whichever are due.
// Each call's console lines and errors are kept for the app's owner and admins.
import { type Manifest, nextRun, scheduleTimes, SERVER_FILE, sha256Hex } from "@lineform/contracts";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { appForMember, requireAdmin } from "./apps";
import { requireAccount } from "./auth";
import { bundleKey } from "./bundles";
import { requireAppTokenOrGuest, type DataEnv } from "./data";
import type { AppEnv, Env } from "./env";
import { ApiError, conflict, forbidden, notFound, parseJson } from "./errors";
import { RULE_COLUMNS, versionRules, type RuleRow } from "./privacy";
import { rateLimited } from "./rate";
import { runServer, type ServerCode, type ServerResult, type ServerScope } from "./server-runtime";
import { NAMELESS, SHARES_NAME } from "./person";
import { DEV_DEPLOYMENT } from "./tokens";

const MAX_BODY_BYTES = 1024 * 1024;
const KEEP_CALLS = 500;

type Kind = "request" | "hook" | "schedule";

/** A version's server, or null if it has none. */
async function serverOf(env: Env, appId: string, deploymentId: string): Promise<ServerCode | null> {
  const [code, row] = await Promise.all([
    env.FILES.get(bundleKey(deploymentId, SERVER_FILE)),
    env.DB.prepare(`select ${RULE_COLUMNS("d")} from deployments d where d.id = ? and d.app_id = ?`).bind(deploymentId, appId).first<RuleRow>(),
  ]);
  return code === null || !row ? null : { id: deploymentId, code, manifest: versionRules(row).manifest };
}

/** The server in someone's live preview: whatever their editor built last. */
async function devServer(env: Env, appId: string, accountId: string): Promise<ServerCode | null> {
  const row = await env.DB.prepare("select manifest, server from dev_manifests where app_id = ? and account_id = ?").bind(appId, accountId).first<{ manifest: string; server: string | null }>();
  if (!row?.server) return null;
  const manifest = JSON.parse(row.manifest) as Manifest;
  const baked = JSON.stringify([row.server, manifest.connects, manifest.services]);
  return { id: `dev:${appId}:${await sha256Hex(new TextEncoder().encode(baked))}`, code: row.server, manifest };
}

/** Runs one call and keeps its record: always for webhooks and jobs, and for requests that printed something or failed. */
async function callServer(env: Env, ctx: ExecutionContext, server: ServerCode, scope: Omit<ServerScope, "manifest">, call: { kind: Kind; name: string; request: Request }): Promise<ServerResult> {
  const started = Date.now();
  const result = await runServer(env, ctx, server, scope, call.request);
  const { response, lines } = result;
  // serve() in @lineform/server turns what the app's code throws into a 500 with this header.
  const error = result.error?.message ?? response?.headers.get("x-lineform-error") ?? null;
  if (call.kind === "request" && !error && !lines.length) return result;
  const deploymentId = server.id.startsWith("dev:") ? null : server.id;
  const { DB } = env;
  const statements = [
    DB.prepare("insert into server_calls (app_id, env, deployment_id, kind, name, status, ms, error, lines) values (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(
      scope.appId, scope.env, deploymentId, call.kind, call.name.slice(0, 200), response?.status ?? 0, Date.now() - started, error, JSON.stringify(lines),
    ),
    DB.prepare("delete from server_calls where app_id = ?1 and id <= (select id from server_calls where app_id = ?1 order by id desc limit 1 offset ?2)").bind(scope.appId, KEEP_CALLS),
  ];
  if (error && deploymentId) {
    const stack = result.error?.stack || lines.filter((l) => l.level === "error").at(-1)?.text || null;
    statements.push(
      DB.prepare("insert into runtime_errors (app_id, deployment_id, account_id, message, stack, context) values (?, ?, ?, ?, ?, ?)").bind(
        scope.appId, deploymentId, scope.user ?? null, error, stack, JSON.stringify({ surface: "server", call: call.name.slice(0, 200) }),
      ),
    );
  }
  ctx.waitUntil(DB.batch(statements).catch((e) => console.error("server log", e)));
  return result;
}

/** The request the app's code sees. `drop`: headers that aren't its business. */
async function innerRequest(incoming: Request, prefix: string, drop: RegExp, set: Record<string, string>) {
  const tooLarge = () => new ApiError(413, "too_large", "Requests to an app's server are limited to 1 MB");
  if (Number(incoming.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) throw tooLarge();
  const body = incoming.method === "GET" || incoming.method === "HEAD" ? undefined : await incoming.arrayBuffer();
  if (body && body.byteLength > MAX_BODY_BYTES) throw tooLarge();
  const headers = new Headers();
  for (const [k, v] of incoming.headers) if (!drop.test(k)) headers.set(k, v);
  for (const [k, v] of Object.entries(set)) headers.set(k, v);
  const url = new URL(incoming.url);
  return new Request(`https://server.internal${url.pathname.slice(prefix.length) || "/"}${url.search}`, { method: incoming.method, headers, body });
}

// --- From the app ---

export const serverRoutes = new Hono<DataEnv>();
serverRoutes.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type"], allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"], maxAge: 86400 }));
serverRoutes.use("*", requireAppTokenOrGuest);

serverRoutes.all("/:appId/*", async (c) => {
  const claims = c.get("claims");
  if (claims.app !== c.req.param("appId")) throw forbidden("This token is for a different app");
  const dev = claims.dep === DEV_DEPLOYMENT;
  const guest = claims.role === "guest";
  if (guest && rateLimited(`guest-server:${claims.sub}`)) throw new ApiError(429, "rate_limited", "That's a lot at once. Wait a minute");
  const [server, account] = await Promise.all([
    dev ? devServer(c.env, claims.app, claims.sub) : serverOf(c.env, claims.app, claims.dep),
    c.env.DB.prepare(`select display_name, email, ${SHARES_NAME("?2", "?1")} as shares from accounts where id = ?1`).bind(claims.sub, claims.app).first<{ display_name: string | null; email: string; shares: number }>(),
  ]);
  if (!server) throw new ApiError(404, "no_server", dev ? "This preview has no server (server/index.ts)" : "This version of the app has no server (server/index.ts)");

  // Pass the content headers through; never the caller's credentials or anything claiming to come from Lineform.
  const request = await innerRequest(c.req.raw, `/v1/server/${claims.app}`, /^(authorization|cookie|x-lineform-.*|host|cf-.*)$/i, {
    // Guests have a handler of their own (ADR-047): one written for people with accounts may not check who's calling.
    "x-lineform-kind": guest ? "guest-request" : "request",
    [guest ? "x-lineform-guest" : "x-lineform-user"]: guest ? await guestHeader(c.env.DB, claims.sub) : JSON.stringify({ id: claims.sub, name: account?.shares ? account.display_name?.trim() || account.email.split("@")[0] : NAMELESS, role: claims.role }),
  });
  const scope = { appId: claims.app, env: claims.env, space: claims.space, ...(!guest && { user: claims.sub }), caller: claims.sub, origin: new URL(c.req.url).origin };
  const { response, error } = await callServer(c.env, c.executionCtx as ExecutionContext, server, scope, { kind: "request", name: `${c.req.method} ${new URL(request.url).pathname}`, request });
  if (!response) throw new ApiError(502, "server_failed", `The app's server didn't finish: ${error?.message ?? "no response"}`);
  const headers = new Headers(response.headers);
  headers.delete("set-cookie");
  return new Response(response.body, { status: response.status, headers });
});

async function guestHeader(db: D1Database, id: string) {
  const g = (await db.prepare("select name, info, link_name from app_guests where id = ?").bind(id).first<{ name: string | null; info: string | null; link_name: string }>())!;
  // Headers hold only Latin characters, and names don't.
  return encodeURIComponent(JSON.stringify({ id, name: g.name, info: g.info ? JSON.parse(g.info) : {}, link: g.link_name }));
}

/** Asks an app's guests.enter whether to let someone in (ADR-047). What it answers is checked by the caller; null if it didn't. */
export async function askDoor(env: Env, ctx: ExecutionContext, deploymentId: string, scope: Omit<ServerScope, "manifest">, asked: { link: { id: string; name: string }; answers: Record<string, string> }): Promise<unknown> {
  const server = await serverOf(env, scope.appId, deploymentId);
  if (!server) return null;
  const request = new Request("https://server.internal/", { method: "POST", headers: { "x-lineform-kind": "guest-enter", "Content-Type": "application/json" }, body: JSON.stringify(asked) });
  const { response } = await callServer(env, ctx, server, scope, { kind: "request", name: "guests.enter", request });
  return response?.ok ? response.json().catch(() => null) : null;
}

// --- Webhooks ---

export const hookRoutes = new Hono<AppEnv>();

hookRoutes.all("/:appId/*", async (c) => {
  const appId = c.req.param("appId");
  if (rateLimited(`hook:${appId}`)) throw new ApiError(429, "rate_limited", "Too many webhook calls to this app; try again in a minute");
  const app = await c.env.DB.prepare("select live_deployment_id from apps where id = ? and taken_down is null").bind(appId).first<{ live_deployment_id: string | null }>();
  const server = app?.live_deployment_id ? await serverOf(c.env, appId, app.live_deployment_id) : null;
  if (!server) throw notFound();
  // The sender's own authorization header stays, for the app to check. Cookies are this site's, never the sender's.
  const request = await innerRequest(c.req.raw, `/hooks/${appId}`, /^(cookie|x-lineform-.*|host|cf-.*)$/i, { "x-lineform-kind": "hook" });
  const { response } = await callServer(c.env, c.executionCtx as ExecutionContext, server, { appId, env: "prod", origin: new URL(c.req.url).origin }, { kind: "hook", name: `${c.req.method} ${new URL(request.url).pathname}`, request });
  // This address is on the same site as people's sign-ins, so an answer must never act as a page here: no scripts, cookies or redirects.
  const type = response?.headers.get("content-type") ?? "";
  return new Response(response ? response.body : "The app's server hit an error", {
    status: !response ? 502 : response.status >= 300 && response.status < 400 ? 204 : response.status,
    headers: {
      "Content-Type": /^application\/json\b/i.test(type) ? "application/json" : "text/plain; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
});

// --- Scheduled jobs ---

/** The statements that make a version's jobs the ones that run. Part of going live. */
export function scheduleStatements(db: D1Database, appId: string, manifest: Manifest | null, now = new Date()): D1PreparedStatement[] {
  const out = [db.prepare("delete from app_schedules where app_id = ?").bind(appId)];
  for (const [name, schedule] of Object.entries(manifest?.schedules ?? {})) {
    const { cron, timezone } = scheduleTimes(schedule);
    const next = nextRun(cron, timezone, now);
    if (next) out.push(db.prepare("insert into app_schedules (app_id, name, cron, timezone, next_at) values (?, ?, ?, ?, ?)").bind(appId, name, cron, timezone, next.toISOString()));
  }
  return out;
}

const jobRequest = (name: string) => new Request("https://server.internal/", { headers: { "x-lineform-kind": "schedule", "x-lineform-schedule": name } });

type Due = { app_id: string; name: string; cron: string; timezone: string; next_at: string; live_deployment_id: string | null };

/** Runs the jobs that are due. Each is moved to its next time first, so two overlapping runs can't both take it. */
export async function runDueSchedules(env: Env, ctx: ExecutionContext, now = new Date()) {
  const { results } = await env.DB.prepare(
    "select s.*, a.live_deployment_id from app_schedules s join apps a on a.id = s.app_id where s.next_at <= ? and a.taken_down is null order by s.next_at limit 50",
  )
    .bind(now.toISOString())
    .all<Due>();
  await Promise.all(
    results.map(async (job) => {
      const next = nextRun(job.cron, job.timezone, now);
      const claimed = await (next
        ? env.DB.prepare("update app_schedules set next_at = ? where app_id = ? and name = ? and next_at = ?").bind(next.toISOString(), job.app_id, job.name, job.next_at)
        : env.DB.prepare("delete from app_schedules where app_id = ? and name = ? and next_at = ?").bind(job.app_id, job.name, job.next_at)
      ).run();
      if (!claimed.meta.changes || !job.live_deployment_id) return;
      const server = await serverOf(env, job.app_id, job.live_deployment_id);
      if (server) await callServer(env, ctx, server, { appId: job.app_id, env: "prod", origin: env.MCP_RESOURCE && new URL(env.MCP_RESOURCE).origin }, { kind: "schedule", name: job.name, request: jobRequest(job.name) });
    }),
  );
}

// --- For the app's owner and admins (mounted at /v1/apps) ---

export const serverAdminRoutes = new Hono<AppEnv>();
serverAdminRoutes.use("*", requireAccount);

/** What the app page's Server section shows. */
serverAdminRoutes.get("/:appId/server", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const [schedules, live] = await Promise.all([
    c.env.DB.prepare("select name, cron, timezone, next_at from app_schedules where app_id = ? order by name").bind(app.id).all<{ name: string; cron: string; timezone: string; next_at: string }>(),
    c.env.DB.prepare("select d.files_json from apps a join deployments d on d.id = a.live_deployment_id where a.id = ?").bind(app.id).first<{ files_json: string | null }>(),
  ]);
  return c.json({
    live: !!live?.files_json && (JSON.parse(live.files_json) as { path: string }[]).some((f) => f.path === SERVER_FILE),
    hooks: `${new URL(c.req.url).origin}/hooks/${app.id}`,
    schedules: schedules.results.map((s) => ({ name: s.name, cron: s.cron, timezone: s.timezone, nextAt: s.next_at })),
  });
});

serverAdminRoutes.get("/:appId/server/calls", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const env = c.req.query("env") === "preview" ? "preview" : "prod";
  const after = Number(c.req.query("after") ?? 0) || 0;
  const { results } = await c.env.DB.prepare(
    `select s.id, s.kind, s.name, s.status, s.ms, s.error, s.lines, s.created_at, d.number from server_calls s left join deployments d on d.id = s.deployment_id
     where s.app_id = ? and s.env = ? and s.id > ? order by s.id desc limit 100`,
  )
    .bind(app.id, env, after)
    .all<{ id: number; kind: Kind; name: string; status: number; ms: number; error: string | null; lines: string; created_at: string; number: number | null }>();
  return c.json({ calls: results.map((r) => ({ id: r.id, kind: r.kind, name: r.name, status: r.status, ms: r.ms, error: r.error, lines: JSON.parse(r.lines), version: r.number, at: r.created_at })) });
});

/** Runs a job now: the live version's, or a draft's against test data. */
serverAdminRoutes.post("/:appId/server/schedules/:name/run", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const { deploymentId } = await parseJson(c.req.raw, z.object({ deploymentId: z.string().optional() }));
  const live = (await c.env.DB.prepare("select live_deployment_id as id from apps where id = ?").bind(app.id).first<{ id: string | null }>())?.id;
  const version = deploymentId ?? live;
  if (!version) throw conflict("No version is live yet");
  const server = await serverOf(c.env, app.id, version);
  const name = c.req.param("name");
  if (!server || !Object.hasOwn(server.manifest?.schedules ?? {}, name)) throw notFound("That version has no such schedule");
  if (rateLimited(`run:${app.id}`)) throw new ApiError(429, "rate_limited", "Too many runs; try again in a minute");
  const { response, error } = await callServer(
    c.env, c.executionCtx as ExecutionContext, server, { appId: app.id, env: version === live ? "prod" : "preview", origin: new URL(c.req.url).origin }, { kind: "schedule", name, request: jobRequest(name) },
  );
  return c.json({ ok: !!response?.ok, error: error?.message ?? response?.headers.get("x-lineform-error") ?? (response?.ok ? null : "This version's server has no job with that name") });
});

/** The live preview's server: sent by the editor after each build that changed it, with the lineform.json it goes with. */
export const MAX_DEV_SERVER_BYTES = MAX_BODY_BYTES;
export const DevServer = z.string().max(MAX_DEV_SERVER_BYTES).nullable();
export async function saveDevServer(db: D1Database, appId: string, accountId: string, manifest: Manifest, server?: string | null) {
  await db
    .prepare(
      `insert into dev_manifests (app_id, account_id, manifest, server) values (?1, ?2, ?3, ?4)
       on conflict (app_id, account_id) do update set manifest = excluded.manifest, server = iif(?5, excluded.server, server), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    )
    .bind(appId, accountId, JSON.stringify(manifest), server ?? null, server === undefined ? 0 : 1)
    .run();
}
