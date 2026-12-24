import { exports } from "cloudflare:workers";

export const BASE = "https://api.test";

export async function call(method: string, path: string, opts: { token?: string; body?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.cookie) headers.Cookie = opts.cookie;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await exports.default.fetch(
    new Request(BASE + path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }),
  );
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
}

let n = 0;
/** A fresh account with a bearer session token. */
export async function signIn(name = "user") {
  const email = `${name}-${++n}-${crypto.randomUUID().slice(0, 6)}@example.com`;
  const res = await call("POST", "/v1/auth/dev-login", { body: { email, surface: "ios" } });
  if (res.status !== 200) throw new Error(`dev-login failed: ${JSON.stringify(res.json)}`);
  return { token: res.json.token as string, accountId: res.json.accountId as string, email };
}
