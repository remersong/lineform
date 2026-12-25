// Ideas: your own list of apps and changes you might make. Private to you (scoped by the signed-in account, never the
// request body) and not tied to an app. docs/api.md
import { Hono } from "hono";
import { z } from "zod";
import { requireAccount } from "./auth";
import type { AppEnv } from "./env";
import { ApiError, notFound, parseJson } from "./errors";

const MAX_IDEAS = 500;

type Row = { id: string; text: string; created_at: string };
const toIdea = (r: Row) => ({ id: r.id, text: r.text, createdAt: r.created_at });

export const ideaRoutes = new Hono<AppEnv>();
ideaRoutes.use("*", requireAccount);

ideaRoutes.get("/", async (c) => {
  const { results } = await c.env.DB.prepare("select id, text, created_at from ideas where account_id = ? order by created_at desc limit ?")
    .bind(c.get("account").id, MAX_IDEAS)
    .all<Row>();
  return c.json({ ideas: results.map(toIdea) });
});

ideaRoutes.post("/", async (c) => {
  const me = c.get("account").id;
  const { text } = await parseJson(c.req.raw, z.object({ text: z.string().trim().min(1).max(1000) }));
  const count = await c.env.DB.prepare("select count(*) as n from ideas where account_id = ?").bind(me).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_IDEAS) throw new ApiError(429, "quota_exceeded", `You can keep up to ${MAX_IDEAS} ideas`);
  const id = crypto.randomUUID();
  await c.env.DB.prepare("insert into ideas (id, account_id, text) values (?, ?, ?)").bind(id, me, text).run();
  const row = await c.env.DB.prepare("select id, text, created_at from ideas where id = ?").bind(id).first<Row>();
  return c.json(toIdea(row!), 201);
});

ideaRoutes.delete("/:id", async (c) => {
  const res = await c.env.DB.prepare("delete from ideas where id = ? and account_id = ?").bind(c.req.param("id"), c.get("account").id).run();
  if (!res.meta.changes) throw notFound("No such idea");
  return c.body(null, 204);
});
