import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import type { Account, AppEnv } from "./env";
import { forbidden, notFound, parseJson, unauthorized } from "./errors";
import { hashToken, looksLikeJwt, randomToken, SESSION_PREFIX, SESSION_TTL_DAYS, tokenKind } from "./tokens";
import { hasBadWords } from "./words";

export const SESSION_COOKIE = "lf_session";

function credential(c: Context<AppEnv>) {
  const header = c.req.header("Authorization");
  if (header?.startsWith("Bearer ")) return header.slice(7).trim();
  return getCookie(c, SESSION_COOKIE) ?? null;
}

const ACCOUNT = "a.id, a.email, a.display_name, a.about, a.picture, a.show_apps, a.friend_requests";
type AccountRow = { id: string; email: string; display_name: string | null; about: string | null; picture: string | null; show_apps: number | null; friend_requests: number };
const toAccount = (r: AccountRow): Account => ({
  id: r.id,
  email: r.email,
  displayName: r.display_name,
  about: r.about,
  picture: r.picture,
  showApps: r.show_apps === null ? null : !!r.show_apps,
  friendRequests: !!r.friend_requests,
});

async function accountForCredential(db: D1Database, token: string): Promise<Account | null> {
  const hash = await hashToken(token);
  const now = new Date().toISOString();
  if (tokenKind(token) === "ses") {
    const row = await db
      .prepare(
        `select ${ACCOUNT} from sessions s join accounts a on a.id = s.account_id
         where s.token_hash = ? and s.expires_at > ?`,
      )
      .bind(hash, now)
      .first<AccountRow>();
    if (!row) return null;
    await db.prepare("update sessions set last_used_at = ? where token_hash = ?").bind(now, hash).run();
    return toAccount(row);
  }
  if (tokenKind(token) === "pat") {
    const row = await db
      .prepare(
        `select ${ACCOUNT} from access_tokens t join accounts a on a.id = t.account_id
         where t.token_hash = ? and t.revoked_at is null`,
      )
      .bind(hash)
      .first<AccountRow>();
    if (!row) return null;
    await db.prepare("update access_tokens set last_used_at = ? where token_hash = ?").bind(now, hash).run();
    return toAccount(row);
  }
  return null;
}

/** Account-level routes: session (cookie or bearer) or CLI personal access token. App tokens are refused. */
export const requireAccount: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = credential(c);
  if (!token) throw unauthorized();
  if (looksLikeJwt(token)) throw forbidden("App tokens can only be used on /v1/data and /v1/errors");
  const account = await accountForCredential(c.env.DB, token);
  if (!account) throw unauthorized("Session expired or token revoked");
  c.set("account", account);
  c.set("via", tokenKind(token) === "pat" ? "cli" : "web");
  await next();
};

/** Closed by Lineform's moderators (ADR-046). */
export const isClosed = async (db: D1Database, accountId: string) => !!(await db.prepare("select 1 from accounts where id = ? and closed_at is not null").bind(accountId).first());

export async function createSession(db: D1Database, accountId: string, surface: "web" | "ios" | "cli") {
  if (await isClosed(db, accountId)) throw forbidden("Lineform closed this account");
  const token = randomToken(SESSION_PREFIX);
  const expires = new Date(Date.now() + SESSION_TTL_DAYS * 86400_000).toISOString();
  await db
    .prepare("insert into sessions (id, account_id, token_hash, surface, expires_at) values (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), accountId, await hashToken(token), surface, expires)
    .run();
  return { token, expires };
}

export async function findOrCreateAccount(db: D1Database, email: string, displayName?: string) {
  const normalized = email.trim().toLowerCase();
  const existing = await db.prepare("select id from accounts where email = ?").bind(normalized).first<{ id: string }>();
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  await db
    .prepare("insert into accounts (id, email, display_name) values (?, ?, ?)")
    .bind(id, normalized, displayName && !hasBadWords(displayName) ? displayName : null)
    .run();
  return id;
}

export const authRoutes = new Hono<AppEnv>();

// Which sign-in methods this deployment offers (the shell shows the matching buttons).
authRoutes.get("/methods", (c) => c.json({ dev: c.env.DEV_AUTH === "1", google: !!(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET) }));

// Local development and tests only (DEV_AUTH=1). Google sign-in replaces this (ADR-018).
authRoutes.post("/dev-login", async (c) => {
  if (c.env.DEV_AUTH !== "1") throw notFound();
  const body = await parseJson(
    c.req.raw,
    z.object({
      email: z.email(),
      displayName: z.string().max(80).optional(),
      surface: z.enum(["web", "ios", "cli"]).default("web"),
    }),
  );
  const accountId = await findOrCreateAccount(c.env.DB, body.email, body.displayName);
  const session = await createSession(c.env.DB, accountId, body.surface);
  if (body.surface === "web") {
    setCookie(c, SESSION_COOKIE, session.token, {
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      path: "/",
      expires: new Date(session.expires),
    });
  }
  return c.json({ accountId, token: session.token, expiresAt: session.expires });
});

authRoutes.post("/logout", requireAccount, async (c) => {
  const token = credential(c)!;
  if (tokenKind(token) === "ses") {
    await c.env.DB.prepare("delete from sessions where token_hash = ?").bind(await hashToken(token)).run();
  }
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return c.body(null, 204);
});
