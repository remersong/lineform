import { exports } from "cloudflare:workers";
import { expect } from "vitest";
import { BASE, call, fakeBundle, signIn, uploadBundle } from "./helpers";

export type User = Awaited<ReturnType<typeof signIn>>;
export type Json = Record<string, any>;

// Stands in for what serve() from @lineform/server does with ctx.data.
const SERVER = `export default { async fetch(req, env) {
  const { method, args } = await req.json();
  try { return Response.json((await env.LINEFORM[method](...args)) ?? null); } catch (e) { return Response.json({ failed: e.message }); }
} };`;

export async function makeApp(owner: User, sharing: unknown, collections: Json, extra: Json = {}, code = SERVER) {
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Snaps" } })).json;
  const manifest = JSON.stringify({ name: "Snaps", ...(sharing !== undefined && { sharing }), collections, ...extra });
  const made = await call("POST", `/v1/apps/${app.id}/deployments`, { token: owner.token, body: { files: { "lineform.json": manifest, "src/main.tsx": "" } } });
  expect(made.status, JSON.stringify(made.json)).toBe(201);
  const bundle = await fakeBundle();
  const { sha256Hex } = await import("@lineform/contracts");
  for (const [path, text] of [["server/index.js", code], ["card.html", "<p>card</p>"]] as const) {
    const bytes = new TextEncoder().encode(text);
    bundle.files[path] = text;
    bundle.filesJson.push({ path, sha256: await sha256Hex(bytes), size: bytes.byteLength, contentType: "ignored" });
  }
  expect((await uploadBundle(owner.token, made.json.id, bundle)).status).toBe(200);
  await call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId: made.json.id } });
  return app.id as string;
}
export const link = async (by: User, appId: string, body: Json = {}) => (await call("POST", `/v1/apps/${appId}/invites`, { token: by.token, body: { role: "member", ...body } })).json.url.split("/invite/")[1] as string;
export const accept = (u: User, token: string, body?: Json) => call("POST", `/v1/invites/${token}/accept`, { token: u.token, ...(body && { body }) });
/** Says yes to sharing their name with the app, as someone opening it for the first time would. */
export const shareName = (u: { token: string }, appId: string, profile = true) => call("PATCH", `/v1/apps/${appId}/permissions`, { token: u.token, body: { profile } });
export const open = async (u: User, appId: string) => (await shareName(u, appId), await openOnly(u, appId));
export const openOnly = async (u: User, appId: string) => (await call("POST", `/v1/apps/${appId}/launch`, { token: u.token, body: {} })).json.appToken as string;

export const add = async (t: string, c: string, body: Json) => call("POST", `/v1/data/${c}`, { token: t, body });
export const list = async (t: string, c: string, body: Json = {}) => ((await call("POST", `/v1/data/${c}/query`, { token: t, body })).json.items as Json[]).map((d) => d.text).sort();
export const patch = (t: string, c: string, id: string, body: Json) => call("PATCH", `/v1/data/${c}/${id}`, { token: t, body });
export const del = (t: string, c: string, id: string) => call("DELETE", `/v1/data/${c}/${id}`, { token: t });
export const server = async (t: string, appId: string, method: string, ...args: unknown[]) =>
  (await exports.default.fetch(new Request(`${BASE}/v1/server/${appId}/x`, { method: "POST", headers: { Authorization: `Bearer ${t}` }, body: JSON.stringify({ method, args }) }))).json<any>();

export const SNAPS = {
  photos: { access: "shared", serverReads: true },
  comments: { on: "photos" },
  likes: { on: "comments" },
  chats: { access: "sent", serverReads: true },
  messages: { on: "chats" },
  albums: { access: "shared", edit: "anyone" },
};
export const CARD = { card: { data: { messages: { collection: "messages" }, chats: { collection: "chats" }, comments: { collection: "comments" } } } };

