// Signing in a helper on another computer (ADR-049), such as the one an AI in the cloud works on. It asks for a link, the person opens
// that in their own browser and allows it, and the helper trades its secret for an access token.
import { Hono } from "hono";
import { z } from "zod";
import { isClosed, requireAccount } from "./auth";
import type { AppEnv } from "./env";
import { ApiError, forbidden, notFound, parseJson } from "./errors";
import { rateLimited } from "./rate";
import { hashToken, PAT_PREFIX, randomToken } from "./tokens";

const MINUTES = 15;
const LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // 32, without the ones that look alike
const GONE = "This sign-in link is old or was already used. Ask for a new one";
const now = () => new Date().toISOString();

export const signInLinkRoutes = new Hono<AppEnv>();

const slowDown = (what: string, ip: string | undefined, perMinute: number) => {
  if (rateLimited(`sign-in-link-${what}:${ip ?? ""}`, perMinute)) throw new ApiError(429, "rate_limited", "Too many tries. Wait a minute.");
};

signInLinkRoutes.post("/", async (c) => {
  slowDown("new", c.req.header("CF-Connecting-IP"), 10);
  const { label } = await parseJson(c.req.raw, z.object({ label: z.string().trim().min(1).max(60).regex(/^[^\p{C}]*$/u, "Plain text only") }));
  const code = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => LETTERS[b % 32]).join("");
  const secret = randomToken("lf_sil_");
  const expiresAt = new Date(Date.now() + MINUTES * 60_000).toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare("delete from sign_in_links where expires_at < ?").bind(now()),
    c.env.DB.prepare("insert into sign_in_links (code, secret_hash, label, expires_at) values (?, ?, ?, ?)").bind(code, await hashToken(secret), label, expiresAt),
  ]);
  return c.json({ code, secret, url: `${new URL(c.req.url).origin}/connect/${code}`, expiresAt }, 201);
});

/** The helper asks whether they've answered. The token is given out once. */
signInLinkRoutes.post("/token", async (c) => {
  slowDown("token", c.req.header("CF-Connecting-IP"), 120);
  const { secret } = await parseJson(c.req.raw, z.object({ secret: z.string().max(200) }));
  const hash = await hashToken(secret);
  const db = c.env.DB;
  const link = await db.prepare("select account_id, refused from sign_in_links where secret_hash = ? and expires_at > ?").bind(hash, now()).first<{ account_id: string | null; refused: number }>();
  if (!link) throw notFound(GONE);
  if (link.refused) throw forbidden("They said no to this sign-in");
  if (!link.account_id) return c.json({ status: "waiting" });
  // Whoever deletes the row gets the token, so two at once can't both.
  const taken = await db.prepare("delete from sign_in_links where secret_hash = ? and account_id is not null returning account_id, label").bind(hash).first<{ account_id: string; label: string }>();
  if (!taken) throw notFound(GONE);
  if (await isClosed(db, taken.account_id)) throw forbidden("Lineform closed this account");
  const token = randomToken(PAT_PREFIX);
  await db.prepare("insert into access_tokens (id, account_id, kind, token_hash, label) values (?, ?, 'cli', ?, ?)").bind(crypto.randomUUID(), taken.account_id, await hashToken(token), taken.label).run();
  return c.json({ status: "ready", token });
});

signInLinkRoutes.get("/:code", requireAccount, async (c) => {
  slowDown("look", c.get("account").id, 30);
  const link = await c.env.DB.prepare("select label from sign_in_links where code = ? and expires_at > ? and account_id is null and refused = 0").bind(c.req.param("code"), now()).first<{ label: string }>();
  if (!link) throw notFound(GONE);
  return c.json(link);
});

signInLinkRoutes.post("/:code/answer", requireAccount, async (c) => {
  if (c.get("via") === "cli") throw forbidden("Answer this in a browser");
  slowDown("look", c.get("account").id, 30);
  const { allow } = await parseJson(c.req.raw, z.object({ allow: z.boolean() }));
  const done = await c.env.DB.prepare("update sign_in_links set account_id = ?, refused = ? where code = ? and expires_at > ? and account_id is null and refused = 0")
    .bind(allow ? c.get("account").id : null, allow ? 0 : 1, c.req.param("code"), now())
    .run();
  if (!done.meta.changes) throw notFound(GONE);
  return c.json({ ok: true });
});
