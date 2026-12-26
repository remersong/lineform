import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BASE, call, signIn } from "./helpers";

const go = (path: string, cookie?: string) =>
  exports.default.fetch(new Request(BASE + path, { headers: cookie ? { Cookie: cookie } : {}, redirect: "manual" }));
const cookieFrom = (res: Response, name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))?.split(";")[0];

/** A fake Google: the token endpoint returns an ID token with these claims. */
function fakeGoogle(claims: Record<string, unknown>) {
  const payload = btoa(JSON.stringify({ iss: "https://accounts.google.com", aud: "test-client.apps.googleusercontent.com", exp: Date.now() / 1000 + 600, email_verified: true, ...claims }));
  const seen: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = new Request(input as RequestInfo, init);
    seen.push(await req.text());
    return new Response(JSON.stringify({ id_token: `x.${payload}.y` }), { headers: { "Content-Type": "application/json" } });
  });
  return seen;
}

/** Runs start → (Google) → callback; returns the callback response. */
async function signInWithGoogle(query: string, claims: Record<string, unknown>) {
  const start = await go(`/v1/auth/google/start?${query}`);
  expect(start.status).toBe(302);
  const to = new URL(start.headers.get("Location")!);
  const seen = fakeGoogle(claims);
  const callback = await go(`/v1/auth/google/callback?code=abc&state=${to.searchParams.get("state")}`, cookieFrom(start, "eu_oauth"));
  return { start, to, callback, seen };
}

describe("Google sign-in", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is offered, and starts with PKCE and a signed state cookie", async () => {
    expect((await call("GET", "/v1/auth/methods")).json.google).toBe(true);
    const start = await go("/v1/auth/google/start");
    const to = new URL(start.headers.get("Location")!);
    expect(to.origin).toBe("https://accounts.google.com");
    expect(to.searchParams.get("redirect_uri")).toBe(`${BASE}/v1/auth/google/callback`);
    expect(to.searchParams.get("code_challenge_method")).toBe("S256");
    expect(cookieFrom(start, "eu_oauth")).toBeTruthy();
  });

  it("web: creates the account, sets the session cookie and returns to the page", async () => {
    const email = `g-${crypto.randomUUID().slice(0, 8)}@gmail.com`;
    const { callback, seen } = await signInWithGoogle("surface=web&return=/invite/eu_inv_x", { sub: `sub-${email}`, email, name: "Rob G" });
    expect(callback.status).toBe(302);
    expect(callback.headers.get("Location")).toBe("/invite/eu_inv_x");
    expect(seen[0]).toContain("code_verifier=");
    const session = cookieFrom(callback, "eu_session")!;
    const me = await exports.default.fetch(new Request(BASE + "/v1/me", { headers: { Cookie: session } }));
    expect(await me.json()).toMatchObject({ email, displayName: "Rob G" });
  });

  it("links to an existing account with the same email", async () => {
    const existing = await signIn("linked");
    const { callback } = await signInWithGoogle("surface=ios", { sub: "google-123-linked", email: existing.email.toUpperCase() });
    const location = callback.headers.get("Location")!;
    expect(location).toMatch(/^lineform:\/\/auth\?token=eu_ses_/);
    const row = await env.DB.prepare("select google_sub from accounts where id = ?").bind(existing.accountId).first<{ google_sub: string }>();
    expect(row!.google_sub).toBe("google-123-linked");
  });

  it("cli: hands the session to the loopback port", async () => {
    const { callback } = await signInWithGoogle("surface=cli&port=53111", { sub: "sub-cli", email: "cli-user@gmail.com" });
    expect(callback.headers.get("Location")).toMatch(/^http:\/\/127\.0\.0\.1:53111\/callback\?token=eu_ses_/);
    expect((await go("/v1/auth/google/start?surface=cli")).status).toBe(400); // needs a port
  });

  it("refuses tampered state, open redirects and unverified emails", async () => {
    const start = await go("/v1/auth/google/start");
    const state = new URL(start.headers.get("Location")!).searchParams.get("state");
    const cookie = cookieFrom(start, "eu_oauth")!;
    expect((await go(`/v1/auth/google/callback?code=a&state=${state}`, cookie.slice(0, -3) + "AAA")).status).toBe(400);
    expect((await go(`/v1/auth/google/callback?code=a&state=wrong`, cookie)).status).toBe(400);
    expect((await go("/v1/auth/google/start?return=//evil.com")).status).toBe(400);
    expect((await go("/v1/auth/google/start?return=https://evil.com")).status).toBe(400);
    const { callback } = await signInWithGoogle("", { sub: "unverified", email: "u@gmail.com", email_verified: false });
    expect(callback.status).toBe(400);
  });
});
