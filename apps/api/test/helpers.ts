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

/** A raw (non-JSON) request, for bundle uploads and bundle serving. */
export async function raw(method: string, url: string, opts: { token?: string; body?: BodyInit } = {}) {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  return exports.default.fetch(new Request(url.startsWith("http") ? url : BASE + url, { method, headers, body: opts.body }));
}

export const MANIFEST = JSON.stringify({ name: "Meds", collections: { doses: { access: "private" } } });
export const SOURCE = { "lineform.json": MANIFEST, "src/main.tsx": "console.log('hi')" };

/** A tiny built bundle and its files.json. */
export async function fakeBundle(label = "v1") {
  const { sha256Hex } = await import("@lineform/contracts");
  const files: Record<string, string> = {
    "index.html": `<!doctype html><script type="module" src="assets/main-${label}.js"></script>`,
    [`assets/main-${label}.js`]: `console.log(${JSON.stringify(label)})`,
  };
  const filesJson = await Promise.all(
    Object.entries(files).map(async ([path, text]) => {
      const bytes = new TextEncoder().encode(text);
      return { path, sha256: await sha256Hex(bytes), size: bytes.byteLength, contentType: "ignored" };
    }),
  );
  return { files, filesJson };
}

/** Uploads a bundle for a source_only deployment and completes it. */
export async function uploadBundle(token: string, deploymentId: string, bundle: Awaited<ReturnType<typeof fakeBundle>>) {
  for (const [path, text] of Object.entries(bundle.files)) {
    const res = await raw("PUT", `/v1/deployments/${deploymentId}/bundle/files/${path}`, { token, body: text });
    if (res.status !== 200) throw new Error(`upload ${path}: ${res.status} ${await res.text()}`);
  }
  return call("POST", `/v1/deployments/${deploymentId}/bundle/complete`, { token, body: { files: bundle.filesJson } });
}

type SignedIn = { token: string; accountId: string; email: string };
/** Everything waiting for someone's answer. */
export const invitations = async (u: { token: string }) => (await call("GET", "/v1/invitations", { token: u.token })).json as { incoming: Record<string, any>[]; outgoing: Record<string, any>[] };
/** Accepts (or declines) their newest invitation to an app. */
export async function answer(u: { token: string }, appId: string, accept = true, more: Record<string, unknown> = {}) {
  const i = (await invitations(u)).incoming.find((x) => x.app.id === appId);
  if (!i) throw new Error("not invited");
  return call("POST", `/v1/invitations/${i.id}`, { token: u.token, body: { accept, ...more } });
}
/** Invites someone by email, and they accept. */
export async function addMember(by: { token: string }, appId: string, who: SignedIn, role: "admin" | "member" = "member") {
  const res = await call("POST", `/v1/apps/${appId}/members`, { token: by.token, body: { email: who.email, role } });
  if (res.status !== 201) throw new Error(`invite failed: ${JSON.stringify(res.json)}`);
  await answer(who, appId);
}
