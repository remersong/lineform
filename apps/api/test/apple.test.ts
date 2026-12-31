import { SELF } from "cloudflare:test";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { hashToken } from "../src/tokens";
import { call, signIn } from "./helpers";

const NONCE = "a-nonce-made-for-this-test";
const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const encode = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)));

let apple: CryptoKeyPair, stranger: CryptoKeyPair, jwk: JsonWebKey;
beforeAll(async () => {
  apple = (await crypto.subtle.generateKey(algorithm, true, ["sign", "verify"])) as CryptoKeyPair;
  stranger = (await crypto.subtle.generateKey(algorithm, true, ["sign", "verify"])) as CryptoKeyPair;
  jwk = (await crypto.subtle.exportKey("jwk", apple.publicKey)) as JsonWebKey;
});

async function token(claims: Record<string, unknown>, { key = apple.privateKey, kid = "k1", alg = "RS256" } = {}) {
  const body = `${encode({ alg, kid })}.${encode({ iss: "https://appleid.apple.com", aud: "dev.lineform.hub", exp: Date.now() / 1000 + 600, nonce: await hashToken(NONCE), email_verified: true, ...claims })}`;
  return `${body}.${b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(body))))}`;
}
async function login(identityToken: string, more: Record<string, unknown> = {}) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ keys: [{ ...jwk, kid: "k1" }] }));
  return call("POST", "/v1/auth/apple", { body: { identityToken, nonce: NONCE, ...more } });
}

describe("Sign in with Apple", () => {
  afterEach(() => vi.restoreAllMocks());

  it("creates an account with the name, then finds it again without an email", async () => {
    const first = await login(await token({ sub: "apple-new", email: "x1@privaterelay.appleid.com", email_verified: "true" }), { name: "Ana B" });
    expect(first.status).toBe(200);
    expect((await call("GET", "/v1/me", { token: first.json.token })).json).toMatchObject({ email: "x1@privaterelay.appleid.com", displayName: "Ana B" });
    expect((await login(await token({ sub: "apple-new" }))).json.accountId).toBe(first.json.accountId);
  });

  it("links to an existing account with the same email, if it's verified", async () => {
    const existing = await signIn("apple-linked");
    expect((await login(await token({ sub: "apple-unverified", email: existing.email, email_verified: "false" }))).status).toBe(400);
    expect((await login(await token({ sub: "apple-linked", email: existing.email.toUpperCase() }))).json.accountId).toBe(existing.accountId);
  });

  it("refuses tokens that aren't Apple's, aren't for us, are old or are from another sign-in", async () => {
    const who = { sub: "apple-bad", email: "bad@example.com" };
    const good = await token(who);
    const [head, , signature] = good.split(".");
    const bad = [
      await token(who, { key: stranger.privateKey }),
      await token(who, { kid: "unknown" }),
      await token(who, { alg: "none" }),
      await token({ ...who, aud: "com.someone.else" }),
      await token({ ...who, iss: "https://evil.example" }),
      await token({ ...who, exp: Date.now() / 1000 - 10 }),
      await token({ ...who, nonce: await hashToken("another-sign-in-altogether") }),
      `${head}.${encode({ sub: "someone-else" })}.${signature}`,
      "not.a.token",
      "nonsense",
    ];
    for (const t of bad) expect((await login(t)).status).toBe(401);
    expect((await login(good)).status).toBe(200);
  });
});

describe("App Review's sign-in", () => {
  const USERNAME = "app-review@lineform.invalid";
  const PASSWORD = "test-review-password"; // vitest.config.ts

  it("opens its own account, and only with the right username and password", async () => {
    expect((await call("GET", "/v1/auth/methods")).json).toMatchObject({ apple: true, review: true });
    const someone = await signIn("not-review");
    for (const [username, password] of [[USERNAME, "wrong"], [USERNAME, ""], [someone.email, PASSWORD]])
      expect((await call("POST", "/v1/auth/review-login", { body: { username, password } })).status).toBe(401);
    const ok = await call("POST", "/v1/auth/review-login", { body: { username: USERNAME, password: PASSWORD } });
    expect(ok.status).toBe(200);
    expect((await call("GET", "/v1/me", { token: ok.json.token })).json).toMatchObject({ email: USERNAME, displayName: "App Review" });
  });

  it("works on the page where an AI connects, with a cookie", async () => {
    const page = await (await SELF.fetch("https://api.test/authorize?client_id=x")).text();
    expect(page).toContain("Reviewer sign-in");
    const login = (body: object) => SELF.fetch("https://api.test/v1/auth/review-login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: USERNAME, password: PASSWORD, ...body }) });
    expect((await login({ surface: "web" })).headers.get("Set-Cookie")).toMatch(/HttpOnly/);
    expect((await login({})).headers.get("Set-Cookie")).toBeNull();
    const { token } = await (await login({ surface: "web" })).json<{ token: string }>();
    expect((await call("GET", "/v1/me", { token })).json.ageGroup).not.toBeNull(); // no questions before they can start
  });

  it("slows down guessing", async () => {
    const tries = [];
    for (let i = 0; i < 12; i++) tries.push((await call("POST", "/v1/auth/review-login", { body: { username: USERNAME, password: `guess-${i}` } })).status);
    expect(tries.at(-1)).toBe(429);
  });

  it("is off without a long enough password", async () => {
    const { authRoutes } = await import("../src/auth");
    for (const REVIEW_PASSWORD of [undefined, "short"]) {
      const res = await authRoutes.request("/review-login", { method: "POST", body: JSON.stringify({ username: USERNAME, password: "short" }) }, { REVIEW_PASSWORD });
      expect(res.status).not.toBe(200);
      expect(await (await authRoutes.request("/methods", {}, { REVIEW_PASSWORD })).json()).toMatchObject({ review: false });
    }
  });
});
