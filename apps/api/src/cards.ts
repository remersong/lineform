// Library cards (ADR-029): one request gives the library every card's data, and each card's page is served from its
// (immutable) deployment. Signed-in people only; each card's data is read as them, with the app's access rules.
import { CARD_FILE, sharingOf, type Manifest } from "@lineform/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { requireAccount } from "./auth";
import { bundleKey } from "./bundles";
import { readCardData } from "./data";
import type { AppEnv, Role } from "./env";
import { invalid, notFound } from "./errors";
import { spacesOf } from "./spaces";

export const cardRoutes = new Hono<AppEnv>();
cardRoutes.use("*", requireAccount);

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

cardRoutes.get("/", async (c) => {
  const date = Day.safeParse(c.req.query("date"));
  if (!date.success) throw invalid("date=yyyy-MM-dd (the person's local date) is required");
  const me = c.get("account").id;
  const { results } = await c.env.DB.prepare(
    `select a.id as app_id, d.id as deployment_id, d.manifest, m.role from apps a
     join app_members m on m.app_id = a.id and m.account_id = ?
     join deployments d on d.id = a.live_deployment_id
     where a.taken_down is null and exists (select 1 from json_each(d.files_json) f where json_extract(f.value, '$.path') = ?)`,
  )
    .bind(me, CARD_FILE)
    .all<{ app_id: string; deployment_id: string; manifest: string; role: Role }>();
  const cards = await Promise.all(
    results.map(async (r) => {
      const manifest = JSON.parse(r.manifest) as Manifest;
      // "spaces" apps show the space the person opened last (none yet: an empty card).
      const space = sharingOf(manifest).groups === "spaces" ? ((await spacesOf(c.env.DB, r.app_id, me))[0] ?? { id: "none", role: "member" as Role }) : null;
      const claims = { sub: me, app: r.app_id, env: "prod" as const, role: space?.role ?? r.role, dep: r.deployment_id, ...(space && { space: space.id }) };
      return { appId: r.app_id, deploymentId: r.deployment_id, data: await readCardData(c.env.DB, claims, manifest, { date: date.data }) };
    }),
  );
  return c.json({ cards });
});

// The card itself: one self-contained page (it carries its own security policy). Deployments never change once
// ready, so it can be cached forever by deployment id.
cardRoutes.get("/:deploymentId/card.html", async (c) => {
  const row = await c.env.DB.prepare(
    "select 1 from deployments d join app_members m on m.app_id = d.app_id and m.account_id = ? join apps a on a.id = d.app_id and a.taken_down is null where d.id = ? and d.status = 'ready'",
  )
    .bind(c.get("account").id, c.req.param("deploymentId"))
    .first();
  if (!row) throw notFound("No such card");
  const body = await c.env.FILES.get(bundleKey(c.req.param("deploymentId"), CARD_FILE), "arrayBuffer");
  if (!body) throw notFound("No such card");
  return new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, max-age=31536000, immutable" } });
});
