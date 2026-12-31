import { tokenKind } from "../src/tokens";
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { signAppToken } from "../src/tokens";
import { call, signIn } from "./helpers";

describe("auth", () => {
  it("rejects requests without credentials", async () => {
    const res = await call("GET", "/v1/me");
    expect(res.status).toBe(401);
    expect(res.json.error.code).toBe("unauthorized");
  });

  it("accepts a bearer session token", async () => {
    const { token, email } = await signIn();
    const res = await call("GET", "/v1/me", { token });
    expect(res.status).toBe(200);
    expect(res.json.email).toBe(email);
  });

  it("sets an HttpOnly session cookie for the web surface and accepts it", async () => {
    const login = await call("POST", "/v1/auth/dev-login", { body: { email: "cookie@example.com", surface: "web" } });
    const setCookie = login.headers.get("Set-Cookie")!;
    expect(setCookie).toMatch(/lf_session=lf_ses_/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Secure/i);
    const cookie = setCookie.split(";")[0]!;
    expect((await call("GET", "/v1/me", { cookie })).status).toBe(200);
  });

  it("returns the same account when signing in again with the same email", async () => {
    const a = await call("POST", "/v1/auth/dev-login", { body: { email: "Same@Example.com" } });
    const b = await call("POST", "/v1/auth/dev-login", { body: { email: "same@example.com" } });
    expect(a.json.accountId).toBe(b.json.accountId);
  });

  it("revokes the session on logout", async () => {
    const { token } = await signIn();
    expect((await call("POST", "/v1/auth/logout", { token })).status).toBe(204);
    expect((await call("GET", "/v1/me", { token })).status).toBe(401);
  });

  it("tells tokens apart by their middle part, so old ones survive a change of name", () => {
    expect(["lf_ses_x", "old_pat_x", "lf_inv_x", "x_nope_y", "random"].map(tokenKind)).toEqual(["ses", "pat", "inv", undefined, undefined]);
  });

  it("rejects unknown and garbage tokens", async () => {
    expect((await call("GET", "/v1/me", { token: "lf_ses_nope" })).status).toBe(401);
    expect((await call("GET", "/v1/me", { token: "random" })).status).toBe(401);
  });

  it("issues CLI tokens that work on account routes", async () => {
    const { token } = await signIn();
    const created = await call("POST", "/v1/tokens", { token, body: { label: "laptop" } });
    expect(created.status).toBe(201);
    expect(created.json.token).toMatch(/^lf_pat_/);
    expect((await call("GET", "/v1/me", { token: created.json.token })).status).toBe(200);
  });

  it("refuses app tokens on account routes (security invariant 1)", async () => {
    const { accountId } = await signIn();
    const appToken = await signAppToken(
      { sub: accountId, app: "a", env: "prod", role: "owner", dep: "d" },
      env.APP_TOKEN_SECRET,
    );
    const res = await call("GET", "/v1/me", { token: appToken });
    expect(res.status).toBe(403);
    expect(res.json.error.code).toBe("forbidden");
  });

  it("reports the available sign-in methods", async () => {
    expect((await call("GET", "/v1/auth/methods")).json).toEqual({ dev: true, google: true, apple: true, review: true });
  });

  it("validates dev-login input", async () => {
    const res = await call("POST", "/v1/auth/dev-login", { body: { email: "not-an-email" } });
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe("invalid_request");
  });
});
