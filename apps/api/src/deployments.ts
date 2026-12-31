import {
  LOCK_FILE,
  MAX_LOCK_LENGTH,
  appCsp,
  capabilitiesOf,
  bundlePathError,
  contentTypeFor,
  FilesJson,
  IconDesign,
  Manifest,
  MAX_BUNDLE_BYTES,
  MAX_BUNDLE_FILE_BYTES,
  mergeSource,
  SERVER_FILE,
  sha256Hex,
  validateFilesJson,
  validateSource,
  type FileEntry,
} from "@lineform/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { assertOldEnough } from "./ages";
import { appForMember, requireAdmin, TAKEN_DOWN } from "./apps";
import { requireAccount } from "./auth";
import { bundleKey, signBundleSegment, storedAs } from "./bundles";
import { exportDocuments, myDocuments } from "./data";
import { activityIn, agree, assertAgreed, noteActivity } from "./privacy";
import type { AppEnv, Env, Role } from "./env";
import { TEMPLATE_FILES } from "./generated/template";
import { ApiError, conflict, forbidden, invalid, notFound, parseJson } from "./errors";
import { DevServer, MAX_DEV_SERVER_BYTES, saveDevServer, scheduleStatements } from "./server";
import { permissionsOf, userFor } from "./permissions";
import { pictureUrl } from "./person";
import { sessionSpace, type Space } from "./spaces";
import { APP_TOKEN_TTL_SECONDS, DEV_DEPLOYMENT, signAppToken } from "./tokens";

type DeploymentRow = {
  id: string;
  app_id: string;
  number: number;
  parent_id: string | null;
  status: "source_only" | "ready" | "failed";
  message: string | null;
  manifest: string | null;
  build_log: string | null;
  files_json: string | null;
  created_via: string;
  created_at: string;
  ready_at: string | null;
  first_live_at: string | null;
  live: number;
};

const SELECT_DEPLOYMENT = `select d.*, (a.live_deployment_id = d.id) as live from deployments d join apps a on a.id = d.app_id`;

const toDeployment = (r: DeploymentRow) => ({
  id: r.id,
  appId: r.app_id,
  number: r.number,
  parentId: r.parent_id,
  status: r.status,
  message: r.message,
  manifest: r.manifest ? JSON.parse(r.manifest) : null,
  createdVia: r.created_via,
  createdAt: r.created_at,
  readyAt: r.ready_at,
  live: !!r.live,
  wasLive: r.first_live_at !== null,
  // Built files' hashes (null until built): lets tools tell whether a rebuild would change anything.
  files: r.files_json ? (JSON.parse(r.files_json) as FileEntry[]).map((f) => ({ path: f.path, sha256: f.sha256 })) : null,
});

/** lineform.json's icon and color as a tile design. Null for the template's own icon, or one that isn't a Lucide name. */
function manifestIcon(m: Manifest): IconDesign | null {
  if (!m.icon || m.icon === TEMPLATE_ICON) return null;
  const design = IconDesign.safeParse({ v: 3, mark: { kind: "glyph", name: m.icon }, fill: { kind: "solid", color: m.color ?? "#2563eb" } });
  return design.success ? design.data : null;
}
const TEMPLATE_ICON = (JSON.parse(TEMPLATE_FILES["lineform.json"]!) as { icon: string }).icon;

const sourceKey = (deploymentId: string) => `src:${storedAs(deploymentId)}`;

/** Deletes versions' code and builds from storage. Best effort, after their rows are gone and nothing can reach them. */
export async function forgetFiles({ DB, FILES: kv }: Pick<Env, "DB" | "FILES">, ids: string[]) {
  const deploymentIds: string[] = [];
  for (const id of new Set(ids.map(storedAs))) {
    if (id.startsWith("starter-")) continue; // a demo app's files are everyone's
    // Someone's own copy may still run on them (copies.ts).
    if (!(await DB.prepare("select 1 from deployments where id = ?1 or files_of = ?1 limit 1").bind(id).first())) deploymentIds.push(id);
  }
  const inTens = async <T>(items: T[], work: (item: T) => Promise<unknown>) => {
    for (let i = 0; i < items.length; i += 10) await Promise.all(items.slice(i, i + 10).map((x) => work(x).catch((e: Error) => console.error("forgetFiles", e.message))));
  };
  await inTens(deploymentIds, (id) => kv.delete(sourceKey(id)));
  await inTens(deploymentIds, async (id) => {
    const { keys } = await kv.list({ prefix: bundleKey(id, "") });
    await inTens(keys, (k) => kv.delete(k.name));
  });
}

async function readSource(kv: KVNamespace, deploymentId: string) {
  return (await kv.get<Record<string, string>>(sourceKey(deploymentId), "json")) ?? {};
}

/** A deployment plus the caller's role in its app. Non-members get 404, members who aren't admins get 403. */
async function deploymentForAdmin(db: D1Database, deploymentId: string, accountId: string) {
  const row = await db
    .prepare(
      `select d.*, (a.live_deployment_id = d.id) as live, m.role from deployments d join apps a on a.id = d.app_id
       left join app_members m on m.app_id = d.app_id and m.account_id = ? where d.id = ?`,
    )
    .bind(accountId, deploymentId)
    .first<DeploymentRow & { role: Role | null }>();
  if (!row?.role) throw notFound("No such deployment");
  requireAdmin({ role: row.role });
  return row;
}

export const deploymentRoutes = new Hono<AppEnv>();
// Scoped to its own paths: this router is mounted at /v1, and a catch-all would also cover /v1/data.
deploymentRoutes.use("/apps/*", requireAccount);
deploymentRoutes.use("/deployments/*", requireAccount);

deploymentRoutes.post("/apps/:appId/deployments", async (c) => {
  const { DB, FILES } = c.env;
  const account = c.get("account");
  const app = await appForMember(DB, c.req.param("appId"), account.id);
  requireAdmin(app);
  const body = await parseJson(
    c.req.raw,
    z.object({
      baseDeploymentId: z.string().optional(),
      files: z.record(z.string(), z.string().nullable()),
      message: z.string().trim().max(200).optional(),
      /** Replace newer versions' changes instead of refusing (ADR-019). */
      force: z.boolean().optional(),
    }),
  );

  // ADR-019: changes apply on top of the version the editor started from. If the app has moved on since, refuse
  // rather than silently dropping the newer version's changes. Omitting the base means "on top of the newest".
  const latest = await DB.prepare("select id, number, created_via, message, created_at from deployments where app_id = ? order by number desc limit 1")
    .bind(app.id)
    .first<{ id: string; number: number; created_via: string; message: string | null; created_at: string }>();
  let base = latest;
  if (body.baseDeploymentId) {
    base = await DB.prepare("select id, number, created_via, message, created_at from deployments where id = ? and app_id = ?")
      .bind(body.baseDeploymentId, app.id)
      .first();
    if (!base) throw invalid("baseDeploymentId isn't a deployment of this app");
    if (latest && latest.id !== base.id && !body.force) {
      throw new ApiError(409, "conflict", `This app changed since version ${base.number}: version ${latest.number} is newer`, undefined, {
        latest: { id: latest.id, number: latest.number, createdVia: latest.created_via, message: latest.message, createdAt: latest.created_at },
      });
    }
  }

  const files = mergeSource(base ? await readSource(FILES, base.id) : {}, body.files);
  const checked = validateSource(files);
  if (!checked.ok) throw invalid("The app's source has problems", checked.errors);

  // Source first, so a deployment row never points at missing source.
  const id = crypto.randomUUID();
  await FILES.put(sourceKey(id), JSON.stringify(files));
  await DB.prepare(
    `insert into deployments (id, app_id, number, parent_id, status, message, manifest, created_by, created_via, asks_server_reads)
     select ?, ?, coalesce(max(number), 0) + 1, ?, 'source_only', ?, ?, ?, ?, 1 from deployments where app_id = ?`,
  )
    .bind(id, app.id, base?.id ?? null, body.message ?? null, JSON.stringify(checked.manifest), account.id, c.get("via"), app.id)
    .run();

  // A new app's tile: the icon its maker (often an AI) chose in lineform.json, until it's first live or someone designs one.
  const icon = manifestIcon(checked.manifest);
  if (icon) await DB.prepare("update apps set icon_design = ? where id = ? and icon_design is null and live_deployment_id is null").bind(JSON.stringify(icon), app.id).run();

  const row = await DB.prepare(`${SELECT_DEPLOYMENT} where d.id = ?`).bind(id).first<DeploymentRow>();
  return c.json(toDeployment(row!), 201);
});

deploymentRoutes.get("/apps/:appId/deployments", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const { results } = await c.env.DB.prepare(`${SELECT_DEPLOYMENT} where d.app_id = ? order by d.number desc`)
    .bind(app.id)
    .all<DeploymentRow>();
  return c.json(results.map(toDeployment));
});

deploymentRoutes.post("/apps/:appId/promote", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const { deploymentId } = await parseJson(c.req.raw, z.object({ deploymentId: z.string() }));
  const dep = await c.env.DB.prepare("select status, manifest, number from deployments where id = ? and app_id = ?")
    .bind(deploymentId, app.id)
    .first<{ status: string; manifest: string | null; number: number }>();
  if (!dep) throw invalid("Not a deployment of this app");
  if (dep.status !== "ready") throw conflict(`Only ready deployments can go live (this one is ${dep.status})`);
  await c.env.DB.batch([
    c.env.DB.prepare("update apps set live_deployment_id = ? where id = ?").bind(deploymentId, app.id),
    c.env.DB.prepare("update deployments set first_live_at = coalesce(first_live_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) where id = ?").bind(deploymentId),
    ...scheduleStatements(c.env.DB, app.id, dep.manifest ? (JSON.parse(dep.manifest) as Manifest) : null),
    ...noteActivity(c.env.DB, app.id, c.get("account").id, "live", String(dep.number)),
  ]);
  return c.json({ appId: app.id, liveDeploymentId: deploymentId });
});

deploymentRoutes.get("/deployments/:id", async (c) => {
  const row = await deploymentForAdmin(c.env.DB, c.req.param("id"), c.get("account").id);
  return c.json({ ...toDeployment(row), buildLog: row.build_log, files: row.files_json ? JSON.parse(row.files_json) : null });
});

deploymentRoutes.get("/deployments/:id/source", async (c) => {
  const row = await deploymentForAdmin(c.env.DB, c.req.param("id"), c.get("account").id);
  return c.json({ files: await readSource(c.env.FILES, row.id) });
});

// Bundle upload: one raw request per file (cheap on the free plan's CPU limit), then `complete` checks them all.
deploymentRoutes.put("/deployments/:id/bundle/files/*", async (c) => {
  const row = await deploymentForAdmin(c.env.DB, c.req.param("id"), c.get("account").id);
  if (row.status !== "source_only") throw conflict(`Deployment is already ${row.status}`);
  const path = decodeURIComponent(c.req.path.split("/bundle/files/")[1] ?? "");
  const err = bundlePathError(path);
  if (err) throw invalid(err);
  const data = await c.req.arrayBuffer();
  if (data.byteLength > MAX_BUNDLE_FILE_BYTES) throw invalid(`"${path}" is larger than 5 MB`);
  const sha256 = await sha256Hex(data);
  await c.env.FILES.put(bundleKey(row.id, path), data, { metadata: { sha256, size: data.byteLength } });
  return c.json({ path, sha256, size: data.byteLength });
});

deploymentRoutes.post("/deployments/:id/bundle/complete", async (c) => {
  const { DB, FILES } = c.env;
  const row = await deploymentForAdmin(DB, c.req.param("id"), c.get("account").id);
  if (row.status !== "source_only") throw conflict(`Deployment is already ${row.status}`);
  const { files, warnings, lock } = await parseJson(c.req.raw, z.object({ files: FilesJson, warnings: z.array(z.string().max(1000)).max(50).optional(), lock: z.string().max(MAX_LOCK_LENGTH).optional() }));
  const errors = validateFilesJson(files);

  // Every listed file must have been uploaded with exactly these bytes.
  const listed = await FILES.list<{ sha256: string; size: number }>({ prefix: bundleKey(row.id, "") });
  const uploaded = new Map(listed.keys.map((k) => [k.name.slice(bundleKey(row.id, "").length), k.metadata]));
  for (const f of files) {
    const meta = uploaded.get(f.path);
    if (!meta) errors.push(`"${f.path}" wasn't uploaded`);
    else if (meta.sha256 !== f.sha256 || meta.size !== f.size) errors.push(`"${f.path}" doesn't match files.json`);
  }
  if (errors.length) throw invalid("The bundle doesn't match files.json", errors);

  // A version that arrived without its npm packages' exact versions (from an AI chat): keep the ones it was just built with, so the next
  // version starts from the same. The source can still change here because the version isn't ready yet.
  if (lock) {
    const source = await readSource(FILES, row.id);
    if (!(LOCK_FILE in source) || source[LOCK_FILE] !== lock) {
      const checked = validateSource({ ...source, [LOCK_FILE]: lock });
      if (!checked.ok) throw invalid("The app's source has problems", checked.errors);
      await FILES.put(sourceKey(row.id), JSON.stringify({ ...source, [LOCK_FILE]: lock }));
    }
  }

  // The server decides content types.
  const verified: FileEntry[] = files.map((f) => ({ ...f, contentType: contentTypeFor(f.path)! }));
  const updated = await DB.prepare(
    `update deployments set status = 'ready', files_json = ?, build_log = ?, ready_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     where id = ? and status = 'source_only'`,
  )
    .bind(JSON.stringify(verified), warnings?.length ? warnings.join("\n") : null, row.id)
    .run();
  if (!updated.meta.changes) throw conflict("Deployment changed while completing");
  const fresh = await DB.prepare(`${SELECT_DEPLOYMENT} where d.id = ?`).bind(row.id).first<DeploymentRow>();
  return c.json(toDeployment(fresh!));
});

deploymentRoutes.post("/deployments/:id/bundle/fail", async (c) => {
  const row = await deploymentForAdmin(c.env.DB, c.req.param("id"), c.get("account").id);
  if (row.status !== "source_only") throw conflict(`Deployment is already ${row.status}`);
  const { buildLog } = await parseJson(c.req.raw, z.object({ buildLog: z.string().max(100_000) }));
  await c.env.DB.prepare("update deployments set status = 'failed', build_log = ? where id = ? and status = 'source_only'")
    .bind(buildLog, row.id)
    .run();
  return c.body(null, 204);
});

// "Download": the live version's source plus the documents this person sees in the app, as one JSON file.
deploymentRoutes.get("/apps/:appId/export", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const live = app.live_deployment_id
    ? await c.env.DB.prepare("select id, number from deployments where id = ?").bind(app.live_deployment_id).first<{ id: string; number: number }>()
    : null;
  // Work that isn't live yet belongs in a copy too.
  const newest = await c.env.DB.prepare("select id, number from deployments where app_id = ? order by number desc").bind(app.id).first<{ id: string; number: number }>();
  const { data, hidden } = await exportDocuments(c.env.DB, app, c.get("account").id);
  await c.env.DB.batch(noteActivity(c.env.DB, app.id, c.get("account").id, "download"));
  const body = {
    exportedAt: new Date().toISOString(),
    app: { id: app.id, name: app.name, slug: app.slug },
    liveVersion: live ? { number: live.number, source: await readSource(c.env.FILES, live.id) } : null,
    ...(newest && newest.id !== live?.id && { newestVersion: { number: newest.number, source: await readSource(c.env.FILES, newest.id) } }),
    data,
    // How many more there are that only other people can see. Each of them can download their own.
    ...(Object.keys(hidden).length && { hidden }),
  };
  return c.json(body, 200, { "Content-Disposition": `attachment; filename="${app.slug}-export.json"` });
});

/** What you added to an app, whoever runs it. */
deploymentRoutes.get("/apps/:appId/my-data", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  const body = { exportedAt: new Date().toISOString(), app: { id: app.id, name: app.name }, data: await myDocuments(c.env.DB, app.id, me) };
  return c.json(body, 200, { "Content-Disposition": `attachment; filename="${app.slug}-my-data.json"` });
});

/** What the people who run it did: everyone in the app can see. */
deploymentRoutes.get("/apps/:appId/activity", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  return c.json({ activity: await activityIn(c.env.DB, app.id, me) });
});

/** Yes to a version that shows more (the 409 "privacy_changed" from launch and token). */
deploymentRoutes.post("/apps/:appId/agree", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  const { deploymentId } = await parseJson(c.req.raw, z.object({ deploymentId: z.string() }));
  if (deploymentId !== app.live_deployment_id) throw conflict("There's an even newer version. Look at it first");
  await agree(c.env.DB, app.id, me, deploymentId);
  return c.body(null, 204);
});

/**
 * Which deployment an app token binds to. Production tokens always bind to the *current* live deployment, because
 * the token's deployment decides which manifest (and so which access rules) apply. Letting a caller pick an older
 * deployment could revive looser rules, e.g. a collection that used to be `shared` and is now `collect`.
 * Previews bind to the requested deployment and need admin.
 */
async function tokenTarget(db: D1Database, app: Awaited<ReturnType<typeof appForMember>>, deploymentId: string | undefined) {
  let env: "prod" | "preview" = "prod";
  let depId = app.live_deployment_id;
  if (deploymentId) {
    requireAdmin(app);
    env = "preview";
    depId = deploymentId;
  }
  if (!depId) throw notFound("This app has no live version yet");
  const dep = await db
    .prepare("select id, number, status, files_json, manifest from deployments where id = ? and app_id = ?")
    .bind(depId, app.id)
    .first<{ id: string; number: number; status: string; files_json: string | null; manifest: string | null }>();
  if (!dep) throw notFound("No such deployment");
  if (dep.status !== "ready") throw conflict(`This version isn't built yet (${dep.status})`);
  return { env, dep };
}

/** In "spaces" apps the token is for one space, with the person's role there (ADR-033). */
async function issueAppToken(secret: string, accountId: string, app: { id: string; role: Role; taken_down: string | null }, env: "prod" | "preview", depId: string, space?: Space | null) {
  if (app.taken_down) throw forbidden(TAKEN_DOWN);
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: accountId, app: app.id, env, role: space?.role ?? app.role, dep: depId, ...(space && { space: space.id }) };
  return {
    appToken: await signAppToken(claims, secret, now),
    appTokenExpiresAt: new Date((now + APP_TOKEN_TTL_SECONDS) * 1000).toISOString(),
    ...(space && { space: { id: space.id, name: space.name } }),
  };
}

const SpaceChoice = z.object({ deploymentId: z.string().optional(), spaceId: z.string().max(64).optional() });

// Opening an app: an app token for this user + app + env, and a signed URL for the bundle.
deploymentRoutes.post("/apps/:appId/launch", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  const { deploymentId, spaceId } = await parseJson(c.req.raw, SpaceChoice);
  const { env, dep } = await tokenTarget(c.env.DB, app, deploymentId);
  assertOldEnough(app, dep.manifest);
  if (env === "prod") await assertAgreed(c.env.DB, app, account.id, dep.id);
  const space = await sessionSpace(c.env.DB, app.id, account.id, spaceId);
  const segment = await signBundleSegment(c.env.APP_TOKEN_SECRET, dep.id, account.id);
  const origin = new URL(c.req.url).origin;
  const manifest = dep.manifest ? (JSON.parse(dep.manifest) as Manifest) : null;
  return c.json({
    deployment: { id: dep.id, number: dep.number },
    env,
    role: space?.role ?? app.role,
    bundle: { baseUrl: `${origin}/b/${segment}/${dep.id}/`, files: forDevices(JSON.parse(dep.files_json!)) },
    // For shells that serve the files themselves (the iPhone hub), and for checking device features.
    csp: appCsp(origin, manifest?.connects),
    capabilities: capabilitiesOf(manifest),
    // What this person lets the app have (null: ask them), and who it may be told they are (ADR-046).
    permissions: await permissionsOf(c.env.DB, app, account.id),
    user: await userFor(c.env.DB, app.id, account, pictureUrl(c.req.url, account.picture)),
    ...(await issueAppToken(c.env.APP_TOKEN_SECRET, account.id, app, env, dep.id, space)),
  });
});

/** What a device downloads: everything but the app's backend (ADR-031), which only runs on Lineform's servers. */
function forDevices<T extends { path: string }>(files: T[]) {
  return files.filter((f) => !f.path.startsWith("server/"));
}

// Live preview (dev session): a preview-env token whose access rules come from the person's local lineform.json, so
// unpushed collections work. Admins only, preview data only: no more than deploying that manifest would allow.
// Calling again with an updated manifest (or the same one) also refreshes the token.
deploymentRoutes.post("/apps/:appId/dev-token", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  requireAdmin(app);
  // `server`: the preview's server code, or null for none. Left out (just refreshing the token), it stays as it was.
  const { manifest, server } = await parseJson(c.req.raw, z.object({ manifest: Manifest, server: DevServer.optional() }));
  await saveDevServer(c.env.DB, app.id, account.id, manifest, server);
  return c.json({ env: "preview", ...(await issueAppToken(c.env.APP_TOKEN_SECRET, account.id, app, "preview", DEV_DEPLOYMENT, await sessionSpace(c.env.DB, app.id, account.id))) });
});

// Live preview on the phone: the desktop app or web editor uploads each local build here while "Show on iPhone" is
// on, and the hub reloads when `build` changes. Admins only, preview data only (a dev session, like dev-token).
/** What goes in the database: a row there can't be over 2 MB, and base64 adds a third. Libraries' files can be far bigger (ADR-051). */
const MAX_DEV_ROW_BYTES = 1_200_000;
const DEV_FILE_SECONDS = 7 * 24 * 3600;
type DevFile = { path: string; contentType: string; sha256: string; base64?: string; /** Kept in KV since then, when it isn't here. */ kept?: number };
const devFileKey = (appId: string, sha256: string) => `dev:${appId}:${sha256}`;

/**
 * Moves the biggest files to KV until the rest fits a row. They're named by what's in them, so one that didn't change, as libraries' files
 * don't, isn't written again on every save. They go away by themselves; one still in use is written again long before.
 */
async function storeDevFiles(env: Env, appId: string, accountId: string, files: (DevFile & { base64: string })[]): Promise<DevFile[]> {
  let inRow = files.reduce((n, f) => n + f.base64.length, 0);
  if (inRow <= MAX_DEV_ROW_BYTES * (4 / 3)) return files;
  const row = await env.DB.prepare("select files from dev_builds where app_id = ? and account_id = ?").bind(appId, accountId).first<{ files: string }>();
  const before = new Map((row ? (JSON.parse(row.files) as DevFile[]) : []).map((f) => [f.sha256, f.kept]));
  const moved = new Map<string, DevFile>();
  for (const { base64, ...f } of [...files].sort((a, b) => b.base64.length - a.base64.length)) {
    if (inRow <= MAX_DEV_ROW_BYTES * (4 / 3)) break;
    inRow -= base64.length;
    let kept = before.get(f.sha256);
    if (!kept || Date.now() - kept > (DEV_FILE_SECONDS * 1000) / 2) {
      await env.FILES.put(devFileKey(appId, f.sha256), base64, { expirationTtl: DEV_FILE_SECONDS });
      kept = Date.now();
    }
    moved.set(f.path, { ...f, kept });
  }
  return files.map((f) => moved.get(f.path) ?? f);
}

async function readDevFiles(env: Env, appId: string, files: DevFile[]) {
  return Promise.all(
    files.map(async ({ kept, ...f }) => {
      const base64 = f.base64 ?? (await env.FILES.get(devFileKey(appId, f.sha256)));
      if (base64 === null) throw notFound("This preview is more than a week old. Save the app again to refresh it.");
      return { ...f, base64 };
    }),
  );
}

const DevBuild = z.object({
  manifest: Manifest,
  files: z.array(z.object({ path: z.string().min(1).max(200), base64: z.string() })).min(1).max(200),
});

deploymentRoutes.put("/apps/:appId/dev-build", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  requireAdmin(app);
  const body = await parseJson(c.req.raw, DevBuild);
  if (!body.files.some((f) => f.path === "index.html")) throw invalid("A build needs index.html");
  let total = 0;
  let server: string | null = null;
  const files = [];
  for (const f of body.files) {
    const problem = bundlePathError(f.path);
    if (problem) throw invalid(problem);
    let bytes: Uint8Array;
    try {
      bytes = Uint8Array.from(atob(f.base64), (ch) => ch.charCodeAt(0));
    } catch {
      throw invalid(`${f.path} isn't valid base64`);
    }
    total += bytes.byteLength;
    if (total > MAX_BUNDLE_BYTES) throw new ApiError(413, "too_large", "Preview builds are limited to 10 MB");
    if (f.path === SERVER_FILE) {
      server = new TextDecoder().decode(bytes);
      if (bytes.byteLength > MAX_DEV_SERVER_BYTES) throw new ApiError(413, "too_large", "A preview's server is limited to 1 MB");
      continue;
    }
    files.push({ path: f.path, contentType: contentTypeFor(f.path) ?? "application/octet-stream", sha256: await sha256Hex(bytes), base64: f.base64 });
  }
  const row = await c.env.DB.prepare(
    `insert into dev_builds (app_id, account_id, build, files) values (?, ?, 1, ?)
     on conflict (app_id, account_id) do update set build = build + 1, files = excluded.files, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     returning build, updated_at`,
  )
    .bind(app.id, account.id, JSON.stringify(await storeDevFiles(c.env, app.id, account.id, files)))
    .first<{ build: number; updated_at: string }>();
  // The preview's access rules follow this build's lineform.json, as for dev-token.
  await saveDevServer(c.env.DB, app.id, account.id, body.manifest, server);
  return c.json({ build: row!.build, updatedAt: row!.updated_at });
});

/** Cheap check the phone polls while a preview is open. */
deploymentRoutes.get("/apps/:appId/dev-build/status", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  requireAdmin(app);
  const row = await c.env.DB.prepare("select build, updated_at from dev_builds where app_id = ? and account_id = ?")
    .bind(app.id, account.id)
    .first<{ build: number; updated_at: string }>();
  if (!row) throw notFound("No preview build. Turn on Show on iPhone in the desktop app or web editor.");
  // ?token=1 also renews the preview's app token (the phone's answer to the SDK's token.refresh).
  const token = c.req.query("token") ? await issueAppToken(c.env.APP_TOKEN_SECRET, account.id, app, "preview", DEV_DEPLOYMENT, await sessionSpace(c.env.DB, app.id, account.id)) : {};
  return c.json({ build: row.build, updatedAt: row.updated_at, ...token });
});

deploymentRoutes.get("/apps/:appId/dev-build", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  requireAdmin(app);
  const row = await c.env.DB.prepare("select build, files, updated_at from dev_builds where app_id = ? and account_id = ?")
    .bind(app.id, account.id)
    .first<{ build: number; files: string; updated_at: string }>();
  if (!row) throw notFound("No preview build. Turn on Show on iPhone in the desktop app or web editor.");
  const manifest = await c.env.DB.prepare("select manifest from dev_manifests where app_id = ? and account_id = ?")
    .bind(app.id, account.id)
    .first<{ manifest: string }>();
  const connects = manifest ? (JSON.parse(manifest.manifest) as Manifest).connects : [];
  return c.json({
    build: row.build,
    updatedAt: row.updated_at,
    files: await readDevFiles(c.env, app.id, forDevices(JSON.parse(row.files) as DevFile[])),
    csp: appCsp(new URL(c.req.url).origin, connects),
    capabilities: capabilitiesOf(manifest ? JSON.parse(manifest.manifest) : null),
    env: "preview",
    role: app.role,
    ...(await issueAppToken(c.env.APP_TOKEN_SECRET, account.id, app, "preview", DEV_DEPLOYMENT, await sessionSpace(c.env.DB, app.id, account.id))),
  });
});

// Console lines from a preview on the phone (the hub sends them in batches; the desktop app and editor poll).
const MAX_CONSOLE_LINES = 200;
const ConsoleLines = z.object({
  lines: z.array(z.object({ level: z.enum(["log", "info", "warn", "error"]), text: z.string().max(2000), at: z.string().max(40) })).min(1).max(100),
});

deploymentRoutes.post("/apps/:appId/dev-build/console", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  requireAdmin(app);
  const { lines } = await parseJson(c.req.raw, ConsoleLines);
  const row = await c.env.DB.prepare("select console, console_seq from dev_builds where app_id = ? and account_id = ?")
    .bind(app.id, account.id)
    .first<{ console: string; console_seq: number }>();
  if (!row) throw notFound("No preview build");
  let seq = row.console_seq;
  const all = [...(JSON.parse(row.console) as unknown[]), ...lines.map((l) => ({ ...l, seq: ++seq }))].slice(-MAX_CONSOLE_LINES);
  await c.env.DB.prepare("update dev_builds set console = ?, console_seq = ? where app_id = ? and account_id = ?")
    .bind(JSON.stringify(all), seq, app.id, account.id)
    .run();
  return c.json({ seq });
});

deploymentRoutes.get("/apps/:appId/dev-build/console", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  requireAdmin(app);
  const after = Number(c.req.query("after") ?? 0) || 0;
  const row = await c.env.DB.prepare("select console, console_seq from dev_builds where app_id = ? and account_id = ?")
    .bind(app.id, account.id)
    .first<{ console: string; console_seq: number }>();
  if (!row) return c.json({ seq: 0, lines: [] });
  return c.json({ seq: row.console_seq, lines: (JSON.parse(row.console) as { seq: number }[]).filter((l) => l.seq > after) });
});

// Recorded runtime errors (from live apps and previews of versions), grouped by message.
deploymentRoutes.get("/apps/:appId/errors", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const { results } = await c.env.DB.prepare(
    `select e.message, count(*) as n, max(e.created_at) as last_seen, min(e.created_at) as first_seen,
       (select stack from runtime_errors s where s.app_id = e.app_id and s.message = e.message order by s.id desc limit 1) as stack,
       (select json_extract(context, '$.surface') from runtime_errors s where s.app_id = e.app_id and s.message = e.message order by s.id desc limit 1) as surface,
       group_concat(distinct d.number) as versions, count(distinct e.account_id) as people
     from runtime_errors e join deployments d on d.id = e.deployment_id
     where e.app_id = ? and e.created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')
     group by e.message order by last_seen desc limit 50`,
  )
    .bind(app.id)
    .all<{ message: string; n: number; last_seen: string; first_seen: string; stack: string | null; surface: string | null; versions: string; people: number }>();
  return c.json({
    errors: results.map((r) => ({
      message: r.message,
      count: r.n,
      people: r.people,
      firstSeen: r.first_seen,
      lastSeen: r.last_seen,
      versions: r.versions.split(",").map(Number).sort((a, b) => a - b),
      surface: r.surface,
      stack: r.stack,
    })),
  });
});

deploymentRoutes.delete("/apps/:appId/dev-build", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  await c.env.DB.prepare("delete from dev_builds where app_id = ? and account_id = ?").bind(app.id, account.id).run();
  return c.body(null, 204);
});

// Refreshing a running app's token (the shell answers the SDK's token.refresh with this). Same binding rules as
// launch; role changes take effect here.
deploymentRoutes.post("/apps/:appId/token", async (c) => {
  const account = c.get("account");
  const app = await appForMember(c.env.DB, c.req.param("appId"), account.id);
  const { deploymentId, spaceId } = await parseJson(c.req.raw, SpaceChoice);
  const { env, dep } = await tokenTarget(c.env.DB, app, deploymentId);
  assertOldEnough(app, dep.manifest);
  if (env === "prod") await assertAgreed(c.env.DB, app, account.id, dep.id);
  const space = await sessionSpace(c.env.DB, app.id, account.id, spaceId);
  return c.json({ env, deployment: { id: dep.id, number: dep.number }, ...(await issueAppToken(c.env.APP_TOKEN_SECRET, account.id, app, env, dep.id, space)) });
});
