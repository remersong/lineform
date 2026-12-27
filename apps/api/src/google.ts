// Google sign-in (ADR-018): OAuth 2.0 authorization code flow with PKCE, done by the server. The browser goes to
// Google and comes back to /v1/auth/google/callback; the server swaps the code for an ID token (directly with Google,
// over TLS, with our client secret, so its claims can be trusted without checking the signature, per OpenID Connect)
// and starts a Lineform session for the surface that asked:
//   web → session cookie, then back to the page you started from
//   ios → lineform://auth?token=… (ASWebAuthenticationSession delivers it only to the hub)
//   cli → http://127.0.0.1:<port>/callback?token=… (the CLI or desktop app listens on that port)
import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { z } from "zod";
import { createSession, isClosed, SESSION_COOKIE } from "./auth";
import { hasBadWords } from "./words";
import type { AppEnv } from "./env";
import { ApiError, invalid } from "./errors";

const STATE_COOKIE = "lf_oauth";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

const encoder = new TextEncoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));

const Start = z.object({
  surface: z.enum(["web", "ios", "cli"]).default("web"),
  /** web: a path on this site to return to (no open redirects). */
  return: z.string().regex(/^\/(?!\/)[^\s]*$/).max(500).optional(),
  /** cli: the loopback port the CLI or desktop app is listening on. */
  port: z.coerce.number().int().min(1024).max(65535).optional(),
});
type Flow = z.infer<typeof Start> & { state: string; verifier: string; exp: number };

// The flow's state rides in a short-lived, HMAC-signed, httpOnly cookie: no server storage (KV writes are scarce on
// the free plan), and only the browser that started can finish.
async function sign(secret: string, data: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(`oauth-state:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(data))));
}
async function seal(secret: string, flow: Flow) {
  const data = b64url(encoder.encode(JSON.stringify(flow)));
  return `${data}.${await sign(secret, data)}`;
}
async function unseal(secret: string, cookie: string | undefined): Promise<Flow | null> {
  if (!cookie) return null;
  const [data, mac] = cookie.split(".");
  if (!data || !mac || (await sign(secret, data)) !== mac) return null;
  const flow = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(data.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))) as Flow;
  return flow.exp > Date.now() ? flow : null;
}

/** Google's ID token payload, read without verifying the signature (see the top of this file for why that's fine). */
export function idTokenClaims(idToken: string) {
  const part = idToken.split(".")[1];
  if (!part) throw new ApiError(502, "service_unreachable", "Google sent an unexpected sign-in response");
  return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/"))) as { iss: string; aud: string; sub: string; email?: string; email_verified?: boolean; name?: string; exp: number };
}

export const googleRoutes = new Hono<AppEnv>();

googleRoutes.get("/start", async (c) => {
  if (!c.env.GOOGLE_CLIENT_ID) throw invalid("Google sign-in isn't set up on this server");
  const parsed = Start.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
  if (!parsed.success) throw invalid("Invalid sign-in request");
  const opts = parsed.data;
  if (opts.surface === "cli" && !opts.port) throw invalid("port is required for CLI sign-in");
  const flow: Flow = { ...opts, state: random(), verifier: random(48), exp: Date.now() + 10 * 60_000 };
  setCookie(c, STATE_COOKIE, await seal(c.env.APP_TOKEN_SECRET, flow), { httpOnly: true, secure: true, sameSite: "Lax", path: "/v1/auth/google", maxAge: 600 });
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(flow.verifier))));
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: c.env.GOOGLE_CLIENT_ID,
    redirect_uri: `${new URL(c.req.url).origin}/v1/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state: flow.state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return c.redirect(url.toString(), 302);
});

googleRoutes.get("/callback", async (c) => {
  const flow = await unseal(c.env.APP_TOKEN_SECRET, getCookie(c, STATE_COOKIE));
  deleteCookie(c, STATE_COOKIE, { path: "/v1/auth/google" });
  const q = new URL(c.req.url).searchParams;
  if (!flow || q.get("state") !== flow.state) throw invalid("This sign-in link expired. Start again.");
  if (q.get("error")) return c.redirect(flow.surface === "web" ? "/" : "/?signin=cancelled", 302);
  const code = q.get("code");
  if (!code) throw invalid("Google didn't send a sign-in code");

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: c.env.GOOGLE_CLIENT_ID!,
      client_secret: c.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${new URL(c.req.url).origin}/v1/auth/google/callback`,
      grant_type: "authorization_code",
      code_verifier: flow.verifier,
    }),
  });
  if (!res.ok) throw new ApiError(502, "service_unreachable", "Google sign-in failed. Try again.");
  const claims = idTokenClaims(((await res.json()) as { id_token: string }).id_token);
  if (!["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) || claims.aud !== c.env.GOOGLE_CLIENT_ID || claims.exp * 1000 < Date.now()) {
    throw new ApiError(502, "service_unreachable", "Google's sign-in response didn't check out");
  }
  if (!claims.email || !claims.email_verified) throw invalid("Your Google account needs a verified email address");

  const accountId = await accountForGoogle(c.env.DB, claims.sub, claims.email, claims.name && !hasBadWords(claims.name) ? claims.name : undefined);
  if (await isClosed(c.env.DB, accountId)) return c.html("<!doctype html><meta name=viewport content='width=device-width'><title>Account closed</title><p style='font:17px/1.5 system-ui;max-width:32em;margin:15vh auto;padding:0 20px'>Lineform closed this account for breaking its <a href='/terms'>terms</a>. If you think that's a mistake, write to the address there.</p>", 403);
  const session = await createSession(c.env.DB, accountId, flow.surface);
  if (flow.surface === "ios") return c.redirect(`lineform://auth?token=${encodeURIComponent(session.token)}`, 302);
  if (flow.surface === "cli") return c.redirect(`http://127.0.0.1:${flow.port}/callback?token=${encodeURIComponent(session.token)}`, 302);
  setCookie(c, SESSION_COOKIE, session.token, { httpOnly: true, secure: true, sameSite: "Lax", path: "/", expires: new Date(session.expires) });
  return c.redirect(flow.return ?? "/", 302);
});

/** The account for this Google identity: by Google id, else the account with the same (verified) email, else new. */
async function accountForGoogle(db: D1Database, sub: string, email: string, name?: string) {
  const bySub = await db.prepare("select id from accounts where google_sub = ?").bind(sub).first<{ id: string }>();
  if (bySub) return bySub.id;
  const normalized = email.trim().toLowerCase();
  const byEmail = await db.prepare("select id from accounts where email = ?").bind(normalized).first<{ id: string }>();
  if (byEmail) {
    await db.prepare("update accounts set google_sub = ?, display_name = coalesce(display_name, ?) where id = ?").bind(sub, name ?? null, byEmail.id).run();
    return byEmail.id;
  }
  const id = crypto.randomUUID();
  await db.prepare("insert into accounts (id, email, display_name, google_sub) values (?, ?, ?, ?)").bind(id, normalized, name ?? null, sub).run();
  return id;
}
