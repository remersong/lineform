import { env } from "cloudflare:test";
import { sha256Hex } from "@lineform/contracts";
import { describe, expect, it } from "vitest";
import { addMember, call, fakeBundle, raw, signIn, uploadBundle } from "./helpers";

type Who = { token: string; accountId: string; email: string };
// A server that does what it's told, so each test can ask it for things it shouldn't get.
const SERVER = `export default { async fetch(req, env) {
  const { method, args } = await req.json();
  try { return Response.json({ ok: await env.LINEFORM[method](...args) }); } catch (e) { return Response.json({ error: String(e.message) }); }
} };`;

async function release(owner: Who, appId: string, collections: object, more: object = {}, withServer = false) {
  const manifest = JSON.stringify({ name: "Turns", collections, ...more });
  const dep = (await call("POST", `/v1/apps/${appId}/deployments`, { token: owner.token, body: { files: { "lineform.json": manifest, "src/main.tsx": "" } } })).json;
  const bundle = await fakeBundle(crypto.randomUUID().slice(0, 6));
  if (withServer) {
    const bytes = new TextEncoder().encode(SERVER);
    bundle.files["server/index.js"] = SERVER;
    bundle.filesJson.push({ path: "server/index.js", sha256: await sha256Hex(bytes), size: bytes.byteLength, contentType: "ignored" });
  }
  await uploadBundle(owner.token, dep.id, bundle);
  expect((await call("POST", `/v1/apps/${appId}/promote`, { token: owner.token, body: { deploymentId: dep.id } })).status).toBe(200);
  return dep.id as string;
}
async function world(collections: object, more: object = {}, withServer = false) {
  const maker: Who = await signIn("maker"), ana: Who = await signIn("ana"), bo: Who = await signIn("bo");
  const app = (await call("POST", "/v1/apps", { token: maker.token, body: { name: "Turns" } })).json.id as string;
  await release(maker, app, collections, more, withServer);
  for (const u of [ana, bo]) await addMember(maker, app, u);
  return { maker, ana, bo, app };
}
const launch = (u: Who, app: string) => call("POST", `/v1/apps/${app}/launch`, { token: u.token, body: {} });
const open = async (u: Who, app: string) => (await launch(u, app)).json.appToken as string;
const agree = async (u: Who, app: string) => {
  const { error } = (await launch(u, app)).json;
  expect((await call("POST", `/v1/apps/${app}/agree`, { token: u.token, body: { deploymentId: error.deploymentId } })).status).toBe(204);
};
const add = (t: string, c: string, text: string) => call("POST", `/v1/data/${c}`, { token: t, body: { text } });
const list = async (t: string, c: string) => ((await call("POST", `/v1/data/${c}/query`, { token: t, body: {} })).json.items as { text: string }[]).map((d) => d.text).sort();
const ask = async (t: string, app: string, method: string, ...args: unknown[]) => (await raw("POST", `/v1/server/${app}/x`, { token: t, body: JSON.stringify({ method, args }) })).json<{ ok?: any; error?: string }>();

describe("running an app doesn't show you what's in it (ADR-053)", () => {
  it("the data viewer, the download and the list of people say nothing private about anyone", async () => {
    const { maker, ana, app } = await world({ notes: { access: "private" }, chores: { access: "shared" } });
    const a = await open(ana, app);
    await add(a, "notes", "secret thought");
    await add(a, "chores", "dishes");
    await add(await open(maker, app), "notes", "my own");

    const seen = await Promise.all([`data`, `data/notes`, `data/chores`, `export`, `members`, `people`, `activity`, `errors`].map((p) => call("GET", `/v1/apps/${app}/${p}`, { token: maker.token })));
    const text = JSON.stringify(seen.map((r) => r.json));
    expect(seen.every((r) => r.status === 200)).toBe(true);
    expect(text).not.toContain("secret thought");
    expect(text).not.toContain(ana.email);
    expect(text).not.toContain('"ana');
    expect(text).toContain("dishes"); // she shared that
    expect(text).toContain("my own");
    expect(seen[3]!.json.hidden).toEqual({ notes: 1 });
    // Hers to take, whoever runs it.
    const mine = await call("GET", `/v1/apps/${app}/my-data`, { token: ana.token });
    expect(Object.keys(mine.json.data).sort()).toEqual(["chores", "notes"]);
    expect(JSON.stringify(mine.json)).not.toContain("my own");
  });

  it("groups the maker isn't in stay closed to them", async () => {
    const { maker, ana, app } = await world({ chores: { access: "shared" } }, { sharing: "groups" });
    const space = (await call("POST", `/v1/apps/${app}/spaces`, { token: ana.token, body: { name: "Ana's" } })).json;
    const t = (await call("POST", `/v1/apps/${app}/launch`, { token: ana.token, body: { spaceId: space.id } })).json.appToken;
    await add(t, "chores", "at Ana's");
    expect(JSON.stringify((await call("GET", `/v1/apps/${app}/data/chores`, { token: maker.token })).json)).not.toContain("at Ana's");
    expect(JSON.stringify((await call("GET", `/v1/apps/${app}/export`, { token: maker.token })).json)).not.toContain("at Ana's");
  });

  it("being removed counts at once, not when the token runs out", async () => {
    const { maker, ana, app } = await world({ chores: { access: "shared" } });
    const t = await open(ana, app);
    expect((await call("POST", "/v1/data/chores/query", { token: t, body: {} })).status).toBe(200);
    await call("DELETE", `/v1/apps/${app}/members/${ana.accountId}`, { token: maker.token });
    expect((await call("POST", "/v1/data/chores/query", { token: t, body: {} })).status).toBe(401);
  });

  it("an app with no way out can't use error reports as one", async () => {
    const { maker, ana, app } = await world({ notes: { access: "private" } });
    expect((await call("GET", `/v1/apps/${app}`, { token: ana.token })).json.privacy.sealed).toBe(true);
    await call("POST", "/v1/errors", { token: await open(ana, app), body: { message: "secret thought", stack: "secret stack", context: { surface: "secret" } } });
    const { json } = await call("GET", `/v1/apps/${app}/errors`, { token: maker.token });
    expect(json.errors).toHaveLength(1);
    expect(JSON.stringify(json)).not.toMatch(/secret/);
  });
});

describe("an update can't open what's already there", () => {
  it("asks each person first, and keeps old items as they were", async () => {
    const { maker, ana, bo, app } = await world({ notes: { access: "private" } });
    const old = await open(ana, app);
    await add(old, "notes", "before");
    await release(maker, app, { notes: { access: "shared" } });

    const stopped = await launch(ana, app);
    expect([stopped.status, stopped.json.error.code, stopped.json.error.details]).toEqual([409, "privacy_changed", ["What you add to notes can be seen by everyone in the app"]]);
    expect((await call("POST", `/v1/apps/${app}/token`, { token: ana.token, body: {} })).status).toBe(409);
    expect((await call("GET", "/v1/cards?date=2026-12-30", { token: ana.token })).json.cards).toEqual([]);
    // A session from before still follows the rules it was opened under.
    await add(old, "notes", "still before");

    await agree(ana, app);
    await agree(bo, app);
    const a = await open(ana, app), b = await open(bo, app), m = await open(maker, app);
    await add(a, "notes", "after");
    expect(await list(a, "notes")).toEqual(["after", "before", "still before"]);
    expect(await list(b, "notes")).toEqual(["after"]);
    expect(await list(m, "notes")).toEqual(["after"]);
    expect((await call("GET", `/v1/apps/${app}/data/notes`, { token: maker.token })).json.items).toHaveLength(1);
    // Changing an old one doesn't open it either.
    const { items } = (await call("POST", "/v1/data/notes/query", { token: a, body: { where: { text: "before" } } })).json;
    await call("PATCH", `/v1/data/notes/${items[0].id}`, { token: a, body: { text: "edited" } });
    expect(await list(b, "notes")).toEqual(["after"]);
  });

  it("nothing is asked when nothing gets wider, or of someone who joined since", async () => {
    const { maker, ana, app } = await world({ notes: { access: "private" }, chores: { access: "shared" } });
    await release(maker, app, { notes: { access: "private" }, chores: { access: "private" } });
    expect((await launch(ana, app)).status).toBe(200);
    await release(maker, app, { notes: { access: "shared" }, chores: { access: "shared" } });
    const cy: Who = await signIn("cy");
    await addMember(maker, app, cy);
    expect((await launch(cy, app)).status).toBe(200);
    expect((await launch(ana, app)).status).toBe(409);
    expect((await launch(maker, app)).status).toBe(200); // it's theirs
  });
});

describe("an app's server reads private things only if lineform.json says so", () => {
  const NOTES = { notes: { access: "private" }, chores: { access: "shared" } };
  it("otherwise it gets its caller's, and nobody else's by any route", async () => {
    const { ana, bo, app } = await world(NOTES, {}, true);
    const a = await open(ana, app), b = await open(bo, app);
    const note = (await add(a, "notes", "secret thought")).json;
    for (const [method, ...args] of [
      ["query", "notes"], ["count", "notes"], ["aggregate", "notes", { groupBy: "text" }], ["get", "notes", note.id], ["query", "notes", {}, ana.accountId],
      ["update", "notes", note.id, { text: "x" }], ["set", "notes", note.id, { text: "x" }], ["increment", "notes", note.id, { n: 1 }], ["remove", "notes", note.id],
    ] as [string, ...unknown[]][]) {
      const r = await ask(b, app, method, ...args);
      expect(r.error, method).toContain("serverReads");
      expect(JSON.stringify(r)).not.toContain("secret thought");
    }
    expect((await ask(a, app, "query", "notes", {}, ana.accountId)).ok.items).toHaveLength(1);
    expect((await ask(a, app, "get", "notes", note.id)).ok.text).toBe("secret thought");
    expect((await ask(b, app, "count", "chores")).ok).toBe(0);
  });

  it("saying so later covers only what's added after people agreed", async () => {
    const { maker, ana, bo, app } = await world(NOTES, {}, true);
    await add(await open(ana, app), "notes", "before");
    await release(maker, app, { ...NOTES, notes: { access: "private", serverReads: true } }, {}, true);
    expect((await launch(ana, app)).json.error.details).toEqual(["The app's server can read everyone's notes"]);
    await agree(ana, app);
    await agree(bo, app);
    await add(await open(ana, app), "notes", "after");
    const b = await open(bo, app);
    expect((await ask(b, app, "query", "notes")).ok.items.map((d: { text: string }) => d.text)).toEqual(["after"]);
    expect(await list(b, "notes")).toEqual([]); // the server may; the people still don't
  });

  it("versions from before keep working, and say what they read", async () => {
    const { ana, bo, app } = await world(NOTES, {}, true);
    await env.DB.prepare("update deployments set asks_server_reads = 0 where app_id = ?").bind(app).run();
    await add(await open(ana, app), "notes", "hi");
    expect((await ask(await open(bo, app), app, "count", "notes")).ok).toBe(1);
    expect((await call("GET", `/v1/apps/${app}`, { token: bo.token })).json.privacy.lines.join()).toContain("reads everyone's: notes");
  });
});

describe("giving someone their own copy", () => {
  it("is theirs alone: the maker can't see it, what's in it, or that they took it", async () => {
    const { maker, app } = await world({ notes: { access: "shared" } });
    await add(await open(maker, app), "notes", "maker's things");
    const kid: Who = await signIn("kid");
    const { json: link } = await call("POST", `/v1/apps/${app}/copy-links`, { token: maker.token, body: {} });
    const token = link.url.split("/").at(-1);
    expect((await call("GET", `/v1/copies/${token}`, { token: kid.token })).json).toMatchObject({ from: expect.stringMatching(/^maker/), app: { name: "Turns" }, needsKeys: [] });
    const copy = (await call("POST", `/v1/copies/${token}`, { token: kid.token })).json;
    expect(copy).toMatchObject({ role: "owner", name: "Turns", copy: { update: null }, onProfiles: false });
    const opened = (await launch(kid, copy.id)).json;
    expect(await list(opened.appToken, "notes")).toEqual([]);
    await add(opened.appToken, "notes", "kid's things");
    expect((await raw("GET", `${opened.bundle.baseUrl}index.html`)).status).toBe(200);

    for (const p of ["", "/data/notes", "/members", "/export", "/activity"]) expect((await call("GET", `/v1/apps/${copy.id}${p}`, { token: maker.token })).status, p).toBe(404);
    const all = await Promise.all(["", "/members", "/people", "/activity", "/copy-links", "/export"].map((p) => call("GET", `/v1/apps/${app}${p}`, { token: maker.token })));
    expect(JSON.stringify(all.map((r) => r.json))).not.toMatch(new RegExp(`kid|${copy.id}|${kid.accountId}`));

    // A new version waits for them, and says what it could do.
    const next = await release(maker, app, { notes: { access: "shared" } }, { connects: ["example.com"] });
    expect((await call("GET", `/v1/apps/${copy.id}`, { token: kid.token })).json.copy.update).toMatchObject({ deploymentId: next, changes: ["The app can send data to example.com"] });
    expect((await launch(kid, copy.id)).json.capabilities.connects).toEqual([]);
    // What either of them ticked is in it adds up (ADR-054).
    await call("POST", "/v1/me/age", { token: kid.token, body: { born: "1990-05" } });
    await call("PATCH", `/v1/apps/${copy.id}`, { token: kid.token, body: { contains: ["mature"] } });
    await call("PATCH", `/v1/apps/${app}`, { token: maker.token, body: { contains: ["medical", "mature"] } });
    const taken = (await call("POST", `/v1/apps/${copy.id}/copy-update`, { token: kid.token, body: { deploymentId: next } })).json;
    expect(taken.copy.update).toBeNull();
    expect(taken.content.here.sort()).toEqual(["mature", "medical"]);
    const again = (await launch(kid, copy.id)).json;
    expect(again.capabilities.connects).toEqual(["example.com"]);
    expect(await list(again.appToken, "notes")).toEqual(["kid's things"]);

    // It outlives the original.
    await call("DELETE", `/v1/apps/${app}`, { token: maker.token });
    await new Promise((r) => setTimeout(r, 200));
    const last = (await launch(kid, copy.id)).json;
    expect((await raw("GET", `${last.bundle.baseUrl}index.html`)).status).toBe(200);
    expect((await call("GET", `/v1/copies/${token}`, { token: kid.token })).status).toBe(404);
    // The files go with the last app that uses them.
    await call("DELETE", `/v1/apps/${copy.id}`, { token: kid.token });
    await expect.poll(async () => (await env.FILES.list({ prefix: `bundle:${next}:` })).keys.length).toBe(0);
  });

  it("taking the original down takes down copies of its code, and only admins make links", async () => {
    const { maker, ana, app } = await world({ notes: { access: "private" } });
    expect((await call("POST", `/v1/apps/${app}/copy-links`, { token: ana.token, body: {} })).status).toBe(403);
    const { json: link } = await call("POST", `/v1/apps/${app}/copy-links`, { token: maker.token, body: {} });
    await call("DELETE", `/v1/apps/${app}/copy-links/${link.id}`, { token: maker.token });
    expect((await call("POST", `/v1/copies/${link.url.split("/").at(-1)}`, { token: ana.token })).status).toBe(404);
  });
});

describe("the pages of an app", () => {
  it("start with the guard in a browser, and are the file itself for the iPhone app, which checks its hash", async () => {
    const { ana, app } = await world({ notes: { access: "private" } });
    const { bundle } = (await launch(ana, app)).json;
    const get = async (accept?: string) => {
      const { exports } = await import("cloudflare:workers");
      return exports.default.fetch(new Request(`${bundle.baseUrl}index.html`, { headers: accept ? { Accept: accept } : {} }));
    };
    const page = await (await get("text/html,application/xhtml+xml")).text();
    const src = /^<!doctype html><script src="([^"]+_guard\.js)"><\/script>/.exec(page)?.[1];
    expect(await (await raw("GET", new URL(src!, bundle.baseUrl).href)).text()).toContain("RTCPeerConnection");
    const file = await (await get()).arrayBuffer();
    expect(await sha256Hex(file)).toBe(bundle.files.find((f: { path: string }) => f.path === "index.html").sha256);
  });
});

it("what the people who run an app do is there for everyone in it", async () => {
  const { maker, ana, bo, app } = await world({ notes: { access: "private" } });
  await call("PATCH", `/v1/apps/${app}/members/${bo.accountId}`, { token: maker.token, body: { role: "admin" } });
  await call("GET", `/v1/apps/${app}/export`, { token: bo.token });
  const { activity } = (await call("GET", `/v1/apps/${app}/activity`, { token: ana.token })).json;
  expect(activity.map((a: { kind: string }) => a.kind)).toEqual(["download", "admin", "live"]);
  expect(activity[0].by).toBe("Someone"); // Bo doesn't share a name with this app
  expect(activity[1].by).toMatch(/^maker/);
  const stranger = await signIn("stranger");
  expect((await call("GET", `/v1/apps/${app}/activity`, { token: stranger.token })).status).toBe(404);
});
