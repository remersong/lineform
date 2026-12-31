import { capabilitiesOf, CARD_FILE, CONTENT_KINDS, IconDesign, privacyOf, SERVER_FILE, widened, type Content, type Manifest } from "@lineform/contracts";
import { versionRules, type RuleRow } from "./privacy";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Role } from "./env";
import { forbidden, invalid, notFound, parseJson } from "./errors";
import { requireAccount } from "./auth";
import { standingWith } from "./ages";
import { forgetFiles } from "./deployments";
import { assertClean } from "./words";

const ADMIN_ROLES: Role[] = ["owner", "admin"];

type AppRow = {
  id: string;
  slug: string;
  name: string;
  icon: string | null;
  color: string | null;
  icon_design: string | null;
  has_card: number;
  owner_type: "account" | "org";
  owner_id: string;
  live_deployment_id: string | null;
  created_at: string;
  on_profiles: number;
  role: Role;
  taken_down: string | null;
  live_number: number | null;
  live_manifest: string | null;
  min_age: number | null;
  maker_contains: string | null;
  born: string | null; // the caller's, for what they may open (ages.ts)
  owner_name: string | null; // the owning person's name, or null for an org
  live_note: string | null; // JSON { message, since } of the live version, when it has a message and isn't the first
  live_server: number;
  live_asks: number;
  copied_from: string | null;
  copied_deployment_id: string | null;
  copy_update: string | null; // JSON of the live version of the app it was copied from, if that changed
  dev_build: string | null;
  pending: string | null; // JSON of the newest never-live deployment, if newer than every version that was live
};

type PendingDeployment = { id: string; number: number; status: string; message: string | null; createdVia: string; createdAt: string };

/** For someone's own copy: a newer version from whoever it came from, and what it could do that this one can't. */
function copyUpdate(r: AppRow) {
  const { id, message, ...rules } = JSON.parse(r.copy_update!) as { id: string; message: string | null } & RuleRow;
  return { deploymentId: id, message, changes: widened(versionRules({ manifest: r.live_manifest, asks: r.live_asks, has_server: r.live_server }), versionRules(rules)) };
}

export const toApp = (r: AppRow) => ({
  id: r.id,
  slug: r.slug,
  name: r.name,
  icon: r.icon,
  color: r.color,
  // The icon maker's design (ADR-030), or null to draw icon + color.
  iconDesign: r.icon_design ? (JSON.parse(r.icon_design) as IconDesign) : null,
  // The live version has a library card (ADR-029): fetch its data from /v1/cards and its script from there too.
  hasCard: r.has_card === 1 && !standingWith(r, r.live_manifest).blocked,
  ownerType: r.owner_type,
  ownerId: r.owner_id,
  // Who made it, in words ("From Alex" for apps shared with you).
  ownerName: r.owner_name,
  liveDeploymentId: r.live_deployment_id,
  liveDeploymentNumber: r.live_number,
  // What changed in the live version, in its maker's words (its message), for "What's new" (everyone sees it).
  liveNote: r.live_note ? (JSON.parse(r.live_note) as { message: string; since: string }) : null,
  // What the live version connects to, shown to everyone who uses the app (ADR-025).
  capabilities: capabilitiesOf(r.live_manifest ? JSON.parse(r.live_manifest) : null),
  // This person's live-preview build from their desktop app or web editor, if any (admins only).
  devBuild: ADMIN_ROLES.includes(r.role) && r.dev_build ? (JSON.parse(r.dev_build) as { build: number; updatedAt: string }) : null,
  // Only people who can change the app see unreleased versions (drives "new version ready").
  pendingDeployment: ADMIN_ROLES.includes(r.role) && r.pending ? (JSON.parse(r.pending) as PendingDeployment) : null,
  // Who it's for (null: its maker hasn't said what's in it), why, and what keeps this person from opening it (ADR-052).
  ...standingWith(r, r.live_manifest),
  // What says so: the live version's code and its page (ADR-054). Null: that one doesn't say.
  ...(ADMIN_ROLES.includes(r.role) && {
    content: { code: (r.live_manifest && (JSON.parse(r.live_manifest) as Manifest).contains) || null, here: r.maker_contains === null ? null : (JSON.parse(r.maker_contains) as Content[]) },
  }),
  createdAt: r.created_at,
  // Who can see what people add to it (ADR-053).
  privacy: r.live_manifest ? privacyOf(...(({ manifest, server }) => [manifest, server] as const)(versionRules({ manifest: r.live_manifest, asks: r.live_asks, has_server: r.live_server }))) : null,
  // Your own copy of someone's app, and their newer version if there is one.
  ...(r.role === "owner" && r.copied_deployment_id && { copy: { update: r.copy_update ? copyUpdate(r) : null } }),
  // Whether it may appear on people's profiles (ADR-036).
  onProfiles: !!r.on_profiles,
  role: r.role,
  // Lineform's moderators took it down (ADR-046). Only its owner still sees it, to keep a copy or delete it.
  ...(r.taken_down && { takenDown: true }),
});

const SELECT_APP = `select a.id, a.slug, a.name, a.icon, a.color, a.icon_design, a.owner_type, a.owner_id, a.live_deployment_id,
  a.created_at, a.on_profiles, a.taken_down, a.min_age, a.maker_contains, m.role,
  (select born from accounts where id = m.account_id) as born,
  (select coalesce(display_name, substr(email, 1, instr(email, '@') - 1)) from accounts where a.owner_type = 'account' and id = a.owner_id) as owner_name,
  (select number from deployments where id = a.live_deployment_id) as live_number,
  (select manifest from deployments where id = a.live_deployment_id) as live_manifest,
  a.copied_from, a.copied_deployment_id,
  coalesce((select asks_server_reads from deployments where id = a.live_deployment_id), 1) as live_asks,
  exists(select 1 from deployments d, json_each(d.files_json) f where d.id = a.live_deployment_id and json_extract(f.value, '$.path') = '${SERVER_FILE}') as live_server,
  (select json_object('id', d.id, 'message', d.message, 'manifest', d.manifest, 'asks', d.asks_server_reads, 'has_server', exists(select 1 from json_each(d.files_json) f where json_extract(f.value, '$.path') = '${SERVER_FILE}'))
   from apps o join deployments d on d.id = o.live_deployment_id where o.id = a.copied_from and o.taken_down is null and d.id != a.copied_deployment_id) as copy_update,
  (select json_object('message', message, 'since', coalesce(first_live_at, created_at)) from deployments
   where id = a.live_deployment_id and number > 1 and message is not null and trim(message) != '') as live_note,
  exists(select 1 from deployments d, json_each(d.files_json) f where d.id = a.live_deployment_id and json_extract(f.value, '$.path') = '${CARD_FILE}') as has_card,
  (select json_object('build', build, 'updatedAt', updated_at) from dev_builds where app_id = a.id and account_id = m.account_id) as dev_build,
  (select json_object('id', d.id, 'number', d.number, 'status', d.status, 'message', d.message, 'createdVia', d.created_via,
     'createdAt', d.created_at) from deployments d
   where d.app_id = a.id and d.status != 'failed'
     and d.number > (select coalesce(max(number), 0) from deployments where app_id = a.id and first_live_at is not null)
   order by d.number desc limit 1) as pending
  from apps a join app_members m on m.app_id = a.id and m.account_id = ?`;

export const TAKEN_DOWN = "Lineform took this app down";

/** The caller's role in an app, or 404 if they aren't a member (don't reveal that the app exists). */
export async function appForMember(db: D1Database, appId: string, accountId: string) {
  const row = await db.prepare(`${SELECT_APP} where a.id = ?`).bind(accountId, appId).first<AppRow>();
  if (!row) throw notFound("No such app");
  if (row.taken_down && row.role !== "owner") throw forbidden(TAKEN_DOWN);
  return row;
}



export function requireAdmin(app: { role: Role }) {
  if (!ADMIN_ROLES.includes(app.role)) throw forbidden("Only owners and admins can do this");
}

function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "app"
  );
}

const Icon = z.string().min(1).max(40);
const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must be #rrggbb");

export const appRoutes = new Hono<AppEnv>();
appRoutes.use("*", requireAccount);

appRoutes.get("/", async (c) => {
  const { results } = await c.env.DB.prepare(`${SELECT_APP} order by a.created_at desc`)
    .bind(c.get("account").id)
    .all<AppRow>();
  return c.json({
    owned: results.filter((r) => r.role === "owner").map(toApp),
    shared: results.filter((r) => r.role !== "owner" && !r.taken_down).map(toApp),
  });
});

appRoutes.post("/", async (c) => {
  const body = await parseJson(
    c.req.raw,
    z.object({
      name: z.string().trim().min(1).max(40),
      slug: z
        .string()
        .regex(/^[a-z0-9][a-z0-9-]{0,39}$/)
        .optional(),
      icon: Icon.optional(),
      color: Color.optional(),
      orgId: z.string().optional(),
    }),
  );
  assertClean(body.name);
  if (body.orgId) throw invalid("Organization-owned apps arrive in M3");

  const accountId = c.get("account").id;
  const base = body.slug ?? slugify(body.name);
  // Pick the first free slug: base, base-2, base-3…
  const { results } = await c.env.DB.prepare(
    "select slug from apps where owner_type = 'account' and owner_id = ? and (slug = ? or slug like ?)",
  )
    .bind(accountId, base, `${base}-%`)
    .all<{ slug: string }>();
  const taken = new Set(results.map((r) => r.slug));
  if (body.slug && taken.has(body.slug)) throw invalid(`You already have an app with the slug "${body.slug}"`);
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;

  const id = crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "insert into apps (id, slug, name, icon, color, owner_type, owner_id, created_by) values (?, ?, ?, ?, ?, 'account', ?, ?)",
    ).bind(id, slug, body.name, body.icon ?? null, body.color ?? null, accountId, accountId),
    c.env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, 'owner')").bind(id, accountId),
  ]);
  return c.json(toApp(await appForMember(c.env.DB, id, accountId)), 201);
});

appRoutes.get("/:appId", async (c) => {
  return c.json(toApp(await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id)));
});

appRoutes.patch("/:appId", async (c) => {
  const accountId = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), accountId);
  if (!ADMIN_ROLES.includes(app.role)) throw forbidden("Only owners and admins can edit an app");
  const body = await parseJson(
    c.req.raw,
    z
      .object({ name: z.string().trim().min(1).max(40), icon: Icon.nullable(), color: Color.nullable(), iconDesign: IconDesign.nullable(), onProfiles: z.boolean(), contains: z.array(z.enum(CONTENT_KINDS)).max(CONTENT_KINDS.length) })
      .partial()
      .strict(),
  );
  assertClean(body.name);
  await c.env.DB.prepare(
    "update apps set name = coalesce(?, name), icon = iif(?, ?, icon), color = iif(?, ?, color), icon_design = iif(?, ?, icon_design), on_profiles = coalesce(?, on_profiles), maker_contains = coalesce(?, maker_contains) where id = ?",
  )
    .bind(
      body.name ?? null,
      "icon" in body ? 1 : 0,
      body.icon ?? null,
      "color" in body ? 1 : 0,
      body.color ?? null,
      "iconDesign" in body ? 1 : 0,
      body.iconDesign ? JSON.stringify(body.iconDesign) : null,
      body.onProfiles === undefined ? null : Number(body.onProfiles),
      body.contains ? JSON.stringify([...new Set(body.contains)]) : null,
      app.id,
    )
    .run();
  return c.json(toApp(await appForMember(c.env.DB, app.id, accountId)));
});

appRoutes.delete("/:appId", async (c) => {
  const app = await appForMember(c.env.DB, c.req.param("appId"), c.get("account").id);
  if (app.role !== "owner") throw forbidden("Only the owner can delete an app");
  const { results } = await c.env.DB.prepare("select id from deployments where app_id = ?").bind(app.id).all<{ id: string }>();
  await c.env.DB.prepare("delete from apps where id = ?").bind(app.id).run();
  c.executionCtx.waitUntil(forgetFiles(c.env, results.map((r) => r.id)));
  return c.body(null, 204);
});
