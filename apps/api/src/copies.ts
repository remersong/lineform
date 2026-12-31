// Giving someone their own copy of an app (ADR-053). It's their app: whoever made it isn't in it, can't see what's added to it, and isn't told
// that anyone took it. A copy reads the original's stored files (storedAs in bundles.ts) until its owner changes the code.
import { copyPrivacy, type Manifest } from "@lineform/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { ratedFor } from "./ages";
import { appForMember, requireAdmin, toApp } from "./apps";
import { requireAccount } from "./auth";
import { storedAs } from "./bundles";
import type { AppEnv } from "./env";
import { conflict, invalid, notFound, parseJson } from "./errors";
import { NAME } from "./person";
import { rateLimited } from "./rate";
import { scheduleStatements } from "./server";
import { COPY_PREFIX, hashToken, randomToken } from "./tokens";

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const MAX_LINKS = 20;

/** A ready version's row as another app's, on the same files. */
const copyVersion = (db: D1Database, id: string, appId: string, from: string, me: string, message: string) =>
  db
    .prepare(
      `insert into deployments (id, app_id, number, status, message, manifest, files_json, created_by, created_via, ready_at, first_live_at, files_of, asks_server_reads)
       select ?1, ?2, (select coalesce(max(number), 0) + 1 from deployments where app_id = ?2), 'ready', ?3, manifest, files_json, ?4, 'web', ${NOW}, ${NOW}, ?5, asks_server_reads
       from deployments where id = ?6 and status = 'ready'`,
    )
    .bind(id, appId, message, me, storedAs(from), from);
const copyId = (from: string) => `${crypto.randomUUID()}-${/^starter-/.test(storedAs(from)) ? storedAs(from) : `from-${storedAs(from)}`}`;

// --- The links (mounted at /v1/apps) ---
export const copyLinkRoutes = new Hono<AppEnv>();
copyLinkRoutes.use("/:appId/copy-links", requireAccount);
copyLinkRoutes.use("/:appId/copy-links/*", requireAccount);
copyLinkRoutes.use("/:appId/copy-update", requireAccount);

copyLinkRoutes.post("/:appId/copy-links", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  requireAdmin(app);
  if (!app.live_deployment_id) throw conflict("No version is live yet");
  const { expiresInDays } = await parseJson(c.req.raw, z.object({ expiresInDays: z.number().int().min(1).max(365).default(30) }));
  const links = await c.env.DB.prepare(`select count(*) as n from copy_links where app_id = ? and expires_at > ${NOW}`).bind(app.id).first<{ n: number }>();
  if (links!.n >= MAX_LINKS) throw conflict(`An app can have ${MAX_LINKS} links at once. Turn one off first`);
  const token = randomToken(COPY_PREFIX);
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + expiresInDays * 86400_000).toISOString();
  await c.env.DB.prepare("insert into copy_links (id, app_id, token_hash, created_by, expires_at) values (?, ?, ?, ?, ?)").bind(id, app.id, await hashToken(token), me, expiresAt).run();
  return c.json({ id, url: `${new URL(c.req.url).origin}/copy/${token}`, expiresAt }, 201); // shown once: only its hash is kept
});

copyLinkRoutes.get("/:appId/copy-links", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  const { results } = await c.env.DB.prepare(`select id, created_at as createdAt, expires_at as expiresAt from copy_links where app_id = ? and expires_at > ${NOW} order by created_at desc`).bind(app.id).all();
  return c.json({ links: results });
});

copyLinkRoutes.delete("/:appId/copy-links/:id", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  requireAdmin(app);
  await c.env.DB.prepare("delete from copy_links where id = ? and app_id = ?").bind(c.req.param("id"), app.id).run();
  return c.body(null, 204);
});

/** Takes the original's newest live version, when the copy's owner says so. Nothing they added changes, and they can go back. */
copyLinkRoutes.post("/:appId/copy-update", async (c) => {
  const db = c.env.DB;
  const me = c.get("account").id;
  const app = await appForMember(db, c.req.param("appId"), me);
  if (app.role !== "owner" || !app.copy_update) throw notFound("There's no newer version to take");
  const { deploymentId } = await parseJson(c.req.raw, z.object({ deploymentId: z.string() }));
  const from = JSON.parse(app.copy_update) as { id: string; message: string | null; manifest: string };
  if (from.id !== deploymentId) throw conflict("There's an even newer version. Look at it first");
  const id = copyId(from.id);
  await db.batch([
    copyVersion(db, id, app.id, from.id, me, from.message?.trim() || "The newest version from its maker"),
    db.prepare("update apps set live_deployment_id = ?, copied_deployment_id = ? where id = ?").bind(id, from.id, app.id),
    // What its maker ticked about the original counts here too; nothing its owner ticked goes away (ADR-054).
    db
      .prepare(
        `update apps set maker_contains = (select json_group_array(value) from (select value from json_each(coalesce(apps.maker_contains, '[]')) union select value from json_each(o.maker_contains)))
         from apps o where o.id = apps.copied_from and o.maker_contains is not null and apps.id = ?`,
      )
      .bind(app.id),
    ...scheduleStatements(db, app.id, JSON.parse(from.manifest) as Manifest),
  ]);
  return c.json(toApp(await appForMember(db, app.id, me)));
});

// --- Taking one (mounted at /v1/copies) ---
export const copyRoutes = new Hono<AppEnv>();
copyRoutes.use("*", requireAccount);

type Original = { id: string; slug: string; name: string; icon: string | null; color: string | null; icon_design: string | null; min_age: number | null; maker_contains: string | null; deployment: string; manifest: string; maker: string };
async function original(db: D1Database, token: string) {
  const row = await db
    .prepare(
      `select a.id, a.slug, a.name, a.icon, a.color, a.icon_design, a.min_age, a.maker_contains, d.id as deployment, d.manifest, ${NAME("o")} as maker from copy_links l join apps a on a.id = l.app_id
       join deployments d on d.id = a.live_deployment_id join app_members m on m.app_id = a.id and m.role = 'owner' join accounts o on o.id = m.account_id
       where l.token_hash = ? and l.expires_at > ${NOW} and a.taken_down is null`,
    )
    .bind(await hashToken(token))
    .first<Original>();
  if (!row) throw notFound("That link isn't valid any more. Ask for a new one");
  return row;
}

copyRoutes.get("/:token", async (c) => {
  const a = await original(c.env.DB, c.req.param("token"));
  const manifest = JSON.parse(a.manifest) as Manifest;
  const { ageRating, contains, raised, blocked } = await ratedFor(c.env.DB, a.id, c.get("account").id);
  return c.json({
    app: { id: a.id, name: a.name, icon: a.icon, color: a.color, iconDesign: a.icon_design ? JSON.parse(a.icon_design) : null },
    from: a.maker, ageRating, contains, raised, blocked,
    privacy: copyPrivacy(manifest),
    /** Keys aren't copied: the new owner adds their own. */
    needsKeys: [...Object.entries(manifest.services ?? {}).flatMap(([n, s]) => (s.key ? [n] : [])), ...(manifest.secrets ?? [])],
  });
});

copyRoutes.post("/:token", async (c) => {
  const db = c.env.DB;
  const me = c.get("account").id;
  if (rateLimited(`copy:${me}`, 10)) throw invalid("That's a lot of copies at once. Wait a minute");
  const a = await original(db, c.req.param("token"));
  (await ratedFor(db, a.id, me)).assert();
  const { results } = await db.prepare("select slug from apps where owner_type = 'account' and owner_id = ? and (slug = ? or slug like ?)").bind(me, a.slug, `${a.slug}-%`).all<{ slug: string }>();
  const taken = new Set(results.map((r) => r.slug));
  let slug = a.slug;
  for (let n = 2; taken.has(slug); n++) slug = `${a.slug.slice(0, 36)}-${n}`;
  const id = crypto.randomUUID();
  const version = copyId(a.deployment);
  await db.batch([
    // Off profiles until its owner says otherwise, so nobody learns who took a copy.
    db
      .prepare("insert into apps (id, slug, name, icon, color, icon_design, min_age, maker_contains, owner_type, owner_id, created_by, on_profiles, copied_from, copied_deployment_id) values (?, ?, ?, ?, ?, ?, ?, ?, 'account', ?, ?, 0, ?, ?)")
      .bind(id, slug, a.name, a.icon, a.color, a.icon_design, a.min_age, a.maker_contains, me, me, a.id, a.deployment),
    db.prepare("insert into app_members (app_id, account_id, role) values (?, ?, 'owner')").bind(id, me),
    copyVersion(db, version, id, a.deployment, me, "Your own copy"),
    db.prepare("update apps set live_deployment_id = ? where id = ?").bind(version, id),
    ...scheduleStatements(db, id, JSON.parse(a.manifest) as Manifest),
  ]);
  return c.json(toApp(await appForMember(db, id, me)), 201);
});
