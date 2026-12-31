// Requests: anyone in an app can ask its makers for a change. Everyone in the app sees them (so people don't ask twice);
// owners and admins mark them done or dismissed, and authors can withdraw their own. Claude reads and resolves them
// through the MCP tools list_requests and resolve_request. docs/api.md
import { Hono } from "hono";
import { z } from "zod";
import { NAMELESS, SHARES_NAME } from "./person";
import { appForMember } from "./apps";
import { requireAccount } from "./auth";
import type { AppEnv } from "./env";
import { ApiError, forbidden, notFound, parseJson } from "./errors";

const MAX_OPEN = 100;
const Status = z.enum(["open", "done", "dismissed"]);

type Row = { id: string; app_id: string; app_name: string; author_id: string; author_name: string | null; author_email: string; known: number; text: string; status: string; created_at: string; updated_at: string };
const toRequest = (r: Row, me: string) => ({
  id: r.id,
  appId: r.app_id,
  appName: r.app_name,
  text: r.text,
  status: r.status,
  author: { id: r.author_id, name: r.known || r.author_id === me ? (r.author_name ?? r.author_email.split("@")[0]) : NAMELESS, isYou: r.author_id === me },
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const SELECT = `select r.id, r.app_id, a.name as app_name, r.author_id, acc.display_name as author_name, acc.email as author_email, ${SHARES_NAME("r.app_id", "r.author_id")} as known,
  r.text, r.status, r.created_at, r.updated_at
  from app_requests r join apps a on a.id = r.app_id join accounts acc on acc.id = r.author_id`;

export const requestRoutes = new Hono<AppEnv>();
requestRoutes.use("/:appId/requests", requireAccount);
requestRoutes.use("/:appId/requests/*", requireAccount);

requestRoutes.get("/:appId/requests", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  const status = Status.optional().parse(c.req.query("status") || undefined);
  const { results } = await c.env.DB.prepare(`${SELECT} where r.app_id = ? ${status ? "and r.status = ?" : ""} order by r.created_at desc limit 200`)
    .bind(...(status ? [app.id, status] : [app.id]))
    .all<Row>();
  return c.json({ requests: results.map((r) => toRequest(r, me)) });
});

requestRoutes.post("/:appId/requests", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  const { text } = await parseJson(c.req.raw, z.object({ text: z.string().trim().min(1).max(500) }));
  const open = await c.env.DB.prepare("select count(*) as n from app_requests where app_id = ? and status = 'open'").bind(app.id).first<{ n: number }>();
  if ((open?.n ?? 0) >= MAX_OPEN) throw new ApiError(429, "quota_exceeded", `This app already has ${MAX_OPEN} open requests`);
  const id = crypto.randomUUID();
  await c.env.DB.prepare("insert into app_requests (id, app_id, author_id, text) values (?, ?, ?, ?)").bind(id, app.id, me, text).run();
  const row = await c.env.DB.prepare(`${SELECT} where r.id = ?`).bind(id).first<Row>();
  return c.json(toRequest(row!, me), 201);
});

requestRoutes.patch("/:appId/requests/:requestId", async (c) => {
  const me = c.get("account").id;
  const app = await appForMember(c.env.DB, c.req.param("appId"), me);
  const { status } = await parseJson(c.req.raw, z.object({ status: Status }));
  const row = await c.env.DB.prepare(`${SELECT} where r.id = ? and r.app_id = ?`).bind(c.req.param("requestId"), app.id).first<Row>();
  if (!row) throw notFound("No such request");
  const admin = app.role === "owner" || app.role === "admin";
  // Authors may withdraw their own request; deciding it is for the app's makers.
  if (!admin && !(row.author_id === me && status === "dismissed")) throw forbidden("Only the app's owners and admins can do this");
  await c.env.DB.prepare("update app_requests set status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where id = ?").bind(status, row.id).run();
  return c.json(toRequest({ ...row, status, updated_at: new Date().toISOString() }, me));
});

/** Across every app you're in: open requests, newest first (the Studio's list). */
export const myRequestRoutes = new Hono<AppEnv>();
myRequestRoutes.use("*", requireAccount);
myRequestRoutes.get("/", async (c) => {
  const me = c.get("account").id;
  const status = Status.optional().parse(c.req.query("status") || undefined) ?? "open";
  const { results } = await c.env.DB.prepare(
    `${SELECT} join app_members m on m.app_id = r.app_id and m.account_id = ? where r.status = ? order by r.created_at desc limit 200`,
  )
    .bind(me, status)
    .all<Row>();
  return c.json({ requests: results.map((r) => toRequest(r, me)) });
});
