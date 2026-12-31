import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { ADULT, ageGroup } from "./ages";
import type { Account, AppEnv, Env } from "./env";
import { ApiError, forbidden, notFound, parseJson, unauthorized } from "./errors";
import { hashToken, looksLikeJwt, randomToken, SESSION_PREFIX, SESSION_TTL_DAYS, tokenKind } from "./tokens";
import { rateLimited } from "./rate";
import { addStarters } from "./starters";
import { hasBadWords } from "./words";

export const SESSION_COOKIE = "lf_session";

function credential(c: Context<AppEnv>) {
  const header = c.req.header("Authorization");
  if (header?.startsWith("Bearer ")) return header.slice(7).trim();
  return getCookie(c, SESSION_COOKIE) ?? null;
}

const ACCOUNT = "a.id, a.email, a.display_name, a.about, a.picture, a.show_apps, a.friend_requests, a.born";
type AccountRow = { id: string; email: string; display_name: string | null; about: string | null; picture: string | null; show_apps: number | null; friend_requests: number; born: string | null };
const toAccount = (r: AccountRow): Account => ({
  id: r.id,
  email: r.email,
  displayName: r.display_name,
  about: r.about,
  picture: r.picture,
  showApps: r.show_apps === null ? null : !!r.show_apps,
  friendRequests: !!r.friend_requests,
  ageGroup: ageGroup(r.born),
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

/** Closed, by a moderator or for being under 13. */
export const isClosed = async (db: D1Database, accountId: string) => !!(await db.prepare("select 1 from accounts where id = ? and closed_at is not null").bind(accountId).first());

/** Closed accounts can't sign in: by Lineform's moderators (ADR-046), or because they said they're under 13 (ADR-052). */
async function assertNotClosed(db: D1Database, accountId: string) {
  const row = await db.prepare("select closed_for from accounts where id = ? and closed_at is not null").bind(accountId).first<{ closed_for: string | null }>();
  if (row) throw forbidden(row.closed_for === "age" ? "You need to be 13 or older to use Lineform" : "Lineform closed this account");
}

export async function createSession(db: D1Database, accountId: string, surface: "web" | "ios" | "cli") {
  await assertNotClosed(db, accountId);
  const token = randomToken(SESSION_PREFIX);
  const expires = new Date(Date.now() + SESSION_TTL_DAYS * 86400_000).toISOString();
  await db
    .prepare("insert into sessions (id, account_id, token_hash, surface, expires_at) values (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), accountId, await hashToken(token), surface, expires)
    .run();
  return { token, expires };
}

export async function findOrCreateAccount(env: Pick<Env, "DB" | "STARTERS">, email: string, displayName?: string) {
  const db = env.DB;
  const normalized = email.trim().toLowerCase();
  const existing = await db.prepare("select id from accounts where email = ?").bind(normalized).first<{ id: string }>();
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  await db
    .prepare("insert into accounts (id, email, display_name) values (?, ?, ?)")
    .bind(id, normalized, displayName && !hasBadWords(displayName) ? displayName : null)
    .run();
  await addStarters(env, id);
  return id;
}

/**
 * The account for someone Google or Apple vouches for: by their ID there, else the account with the same email, else new.
 * The email must be verified. Null if we don't know them and there's no email.
 */
export async function accountForIdentity(env: Pick<Env, "DB" | "STARTERS">, column: "google_sub" | "apple_sub", sub: string, email?: string, displayName?: string) {
  const db = env.DB;
  const bySub = await db.prepare(`select id from accounts where ${column} = ?`).bind(sub).first<{ id: string }>();
  if (bySub) return bySub.id;
  if (!email) return null;
  const name = displayName && !hasBadWords(displayName) ? displayName : null;
  const id = await findOrCreateAccount(env, email);
  await db.prepare(`update accounts set ${column} = ?, display_name = coalesce(display_name, ?) where id = ?`).bind(sub, name, id).run();
  return id;
}

export const authRoutes = new Hono<AppEnv>();

/** The one account reviewers sign in to: Apple's (ADR-048) and OpenAI's (ADR-057). Nobody can own a .invalid address, so it can't be anyone else's. */
export const REVIEW_EMAIL = "app-review@lineform.invalid";
/** Off unless there's a password, and a short one doesn't count. */
export const reviewPassword = (env: { REVIEW_PASSWORD?: string }) => (env.REVIEW_PASSWORD && env.REVIEW_PASSWORD.length >= 16 ? env.REVIEW_PASSWORD : null);

// Which sign-in methods this deployment offers (the shell shows the matching buttons).
authRoutes.get("/methods", (c) => c.json({ dev: c.env.DEV_AUTH === "1", google: !!(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET), apple: true, review: !!reviewPassword(c.env) }));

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
  const accountId = await findOrCreateAccount(c.env, body.email, body.displayName);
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

// Reviewers need a way in without a Google or Apple account of ours. On the web it's only offered where an AI connects (/authorize).
authRoutes.post("/review-login", async (c) => {
  const password = reviewPassword(c.env);
  if (!password) throw notFound();
  if (rateLimited(`review-login:${c.req.header("CF-Connecting-IP") ?? ""}`, 10)) throw new ApiError(429, "rate_limited", "Too many tries. Wait a minute.");
  const body = await parseJson(c.req.raw, z.object({ username: z.string().max(200), password: z.string().max(200), surface: z.enum(["web", "ios"]).default("ios") }));
  // Hashes, so how long the comparison takes says nothing about the password.
  const right = (await hashToken(body.password.trim())) === (await hashToken(password));
  if (!right || body.username.trim().toLowerCase() !== REVIEW_EMAIL) throw unauthorized("That username or password isn't right");
  const accountId = await findOrCreateAccount(c.env, REVIEW_EMAIL, "App Review");
  const session = await createSession(c.env.DB, accountId, body.surface);
  if (body.surface === "web") {
    // It's nobody's account, and OpenAI turns down plugins that need more steps after signing in. So it isn't asked its age.
    await c.env.DB.prepare("update accounts set born = ? where id = ? and born is null").bind(ADULT, accountId).run();
    setCookie(c, SESSION_COOKIE, session.token, { httpOnly: true, secure: true, sameSite: "Lax", path: "/", expires: new Date(session.expires) });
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
