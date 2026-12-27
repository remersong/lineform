import { sha256Hex } from "@lineform/contracts";
import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { addMember, BASE, call, fakeBundle, signIn, uploadBundle } from "./helpers";

// Writing when people act at once, and collections only the app's server changes (ADR-045).
const MANIFEST = JSON.stringify({
  name: "Writes",
  collections: {
    chores: { access: "shared", edit: "anyone" },
    notes: { access: "shared" },
    scores: { access: "shared", write: "server" },
    cheers: { on: "notes", write: "server" },
    votes: { access: "private", write: "server" },
  },
});

// Runs whatever ctx.data call the test sends, as the app.
const SERVER = `export default { async fetch(req, env) {
  const { method, args } = await req.json();
  try { return Response.json({ out: await env.LINEFORM[method](...args) }); } catch (e) { return Response.json({ error: e.message }); }
} };`;

type Person = Awaited<ReturnType<typeof signIn>> & { app: string };
let owner: Person, sam: Person, alex: Person, appId: string;

beforeAll(async () => {
  const [o, s, a] = [await signIn("owner"), await signIn("sam"), await signIn("alex")];
  appId = (await call("POST", "/v1/apps", { token: o.token, body: { name: "Writes" } })).json.id;
  const dep = (await call("POST", `/v1/apps/${appId}/deployments`, { token: o.token, body: { files: { "lineform.json": MANIFEST, "src/main.tsx": "" } } })).json;
  const bundle = await fakeBundle();
  bundle.files["server/index.js"] = SERVER;
  bundle.filesJson.push({ path: "server/index.js", sha256: await sha256Hex(new TextEncoder().encode(SERVER)), size: SERVER.length, contentType: "ignored" });
  expect((await uploadBundle(o.token, dep.id, bundle)).status).toBe(200);
  await call("POST", `/v1/apps/${appId}/promote`, { token: o.token, body: { deploymentId: dep.id } });
  for (const p of [s, a]) await addMember(o, appId, p);
  const open = async (p: typeof o) => ({ ...p, app: (await call("POST", `/v1/apps/${appId}/launch`, { token: p.token, body: {} })).json.appToken as string });
  [owner, sam, alex] = [await open(o), await open(s), await open(a)];
});

const data = (method: string, path: string, who: Person, body?: object) => call(method, `/v1/data/${path}`, { token: who.app, ...(body && { body }) });

const run = async (method: string, ...args: unknown[]) =>
  (await exports.default.fetch(new Request(`${BASE}/v1/server/${appId}/`, { method: "POST", headers: { Authorization: `Bearer ${sam.app}` }, body: JSON.stringify({ method, args }) }))).json() as Promise<{ out?: any; error?: string }>;

describe("two people changing one item", () => {
  it("keeps every change when different fields are changed at the same moment", async () => {
    const { id } = (await data("POST", "chores", owner, { name: "Dishes" })).json;
    const fields = Array.from({ length: 8 }, (_, i) => `f${i}`);
    const results = await Promise.all(fields.map((f, i) => data("PATCH", `chores/${id}`, i % 2 ? sam : alex, { [f]: true })));
    expect(results.map((r) => r.status)).toEqual(Array(8).fill(200));
    expect(Object.keys((await data("GET", `chores/${id}`, owner)).json).filter((k) => /^f\d$/.test(k)).sort()).toEqual(fields);
  });

  it("saves with ifUnchanged for the first person only, and gives a new updatedAt every time", async () => {
    const slot = (await data("POST", "chores", owner, { name: "Last slot" })).json;
    const claims = await Promise.all([sam, alex].map((p) => data("PATCH", `chores/${slot.id}`, p, { by: p.accountId, _ifUnchanged: slot.updatedAt })));
    expect(claims.map((c) => c.status).sort()).toEqual([200, 409]);
    expect(claims.find((c) => c.status === 409)!.json.error.code).toBe("changed");
    let last = slot.updatedAt as string;
    for (let i = 0; i < 5; i++) {
      const next = (await data("PATCH", `chores/${slot.id}`, sam, { i })).json.updatedAt;
      expect(next > last).toBe(true);
      last = next;
    }
    expect((await data("PUT", `chores/${slot.id}`, sam, { name: "Old copy", _ifUnchanged: slot.updatedAt })).status).toBe(409);
  });

  it("creates an id once with ifMissing, and lets plain saves of one new id at the same moment both work", async () => {
    const once = await Promise.all([sam, alex, owner].map((p) => data("PUT", "chores/week-1", p, { who: p.accountId, _ifMissing: true })));
    expect(once.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(once.find((r) => r.status === 409)!.json.error.code).toBe("exists");
    const both = await Promise.all([sam, alex].map((p) => data("PUT", "chores/week-2", p, { who: p.accountId })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
  });

  it("counts every increment, and refuses what isn't a number", async () => {
    const { id } = (await data("POST", "chores", owner, { name: "Dishes", times: 2, last: null })).json;
    const all = await Promise.all(Array.from({ length: 25 }, (_, i) => data("PATCH", `chores/${id}`, i % 2 ? sam : alex, { _add: { times: 1, minutes: 0.5 } })));
    expect(all.every((r) => r.status === 200)).toBe(true);
    expect((await data("GET", `chores/${id}`, sam)).json).toMatchObject({ name: "Dishes", times: 27, minutes: 12.5 });
    expect((await data("PATCH", `chores/${id}`, sam, { _add: { last: -3 } })).json.last).toBe(-3);
    for (const bad of [{ name: 1 }, { ownerId: 1 }, { "a.b": 1 }, { times: "1" }, {}]) expect((await data("PATCH", `chores/${id}`, sam, { _add: bad })).status).toBe(400);
    expect((await data("PATCH", `chores/${id}`, sam, { name: "x", _add: { times: 1 } })).status).toBe(400);
    expect((await data("POST", "chores", sam, { _add: { times: 1 } })).status).toBe(400);
    // The same right as any other change.
    const note = (await data("POST", "notes", owner, { likes: 0 })).json;
    expect((await data("PATCH", `notes/${note.id}`, sam, { _add: { likes: 1 } })).status).toBe(403);
  });
});

describe('"write": "server"', () => {
  it("refuses every write from the app, the owner's too, and still shows items by their access", async () => {
    const { out: score } = await run("set", "scores", "sam", { points: 3 });
    const note = (await data("POST", "notes", sam, { text: "hi" })).json;
    const { out: cheer } = await run("insert", "cheers", { n: 1 }, { on: note.id, as: alex.accountId });
    const { out: vote } = await run("insert", "votes", { pick: "a" }, { as: alex.accountId });
    for (const who of [owner, sam, alex]) {
      expect((await data("GET", `scores/${score.id}`, who)).json.points).toBe(3);
      expect((await data("POST", "scores", who, { points: 1 })).status).toBe(403);
      expect((await data("PUT", "scores/mine", who, { points: 1 })).status).toBe(403);
      expect((await data("PATCH", `scores/${score.id}`, who, { points: 99 })).status).toBe(403);
      expect((await data("PATCH", `scores/${score.id}`, who, { _add: { points: 1 } })).status).toBe(403);
      expect((await data("DELETE", `scores/${score.id}`, who)).status).toBe(403);
      expect((await data("POST", "cheers", who, { _on: note.id })).status).toBe(403);
      expect((await data("DELETE", `votes/${vote.id}`, who)).status).toBe(403);
    }
    expect((await data("GET", `votes/${vote.id}`, sam)).status).toBe(404);
    // Deleting your own note takes what's on it along.
    expect((await data("DELETE", `notes/${note.id}`, sam)).status).toBe(204);
    expect((await run("get", "cheers", cheer.id)).out).toBe(null);
  });
});

describe("ctx.data", () => {
  it("keeps every change and increment made at once", async () => {
    await run("set", "scores", "race", { points: 0 });
    await Promise.all([...Array.from({ length: 6 }, (_, i) => run("update", "scores", "race", { [`f${i}`]: 1 })), ...Array.from({ length: 10 }, () => run("increment", "scores", "race", { points: 5 }))]);
    expect((await run("get", "scores", "race")).out).toMatchObject({ points: 50, f0: 1, f1: 1, f2: 1, f3: 1, f4: 1, f5: 1 });
    expect((await run("increment", "scores", "nobody", { points: 1 })).error).toMatch(/No such document/);
  });

  it("saves a batch whole or not at all", async () => {
    const { out: from } = await run("set", "scores", "from", { points: 10 });
    await run("set", "scores", "to", { points: 0 });
    const move = (n: number, more: object[] = []) => [{ increment: "scores", id: "from", by: { points: -n } }, { increment: "scores", id: "to", by: { points: n } }, ...more];
    const { out } = await run("batch", move(4, [{ insert: "notes", data: { text: "moved" }, as: sam.accountId }, { remove: "scores", id: "race" }]));
    expect(out.map((d: { points?: number } | null) => d && d.points)).toEqual([6, 4, undefined, null]);
    expect(out[2]).toMatchObject({ text: "moved", ownerId: sam.accountId });

    const points = async () => [(await run("get", "scores", "from")).out.points, (await run("get", "scores", "to")).out.points];
    expect((await run("batch", move(1, [{ update: "scores", id: "gone", data: {} }]))).error).toMatch(/No such document/);
    expect((await run("batch", move(1, [{ set: "scores", id: "from2", data: { id: "x" } }]))).error).toMatch(/Reserved/);
    expect((await run("batch", move(1, [{ insert: "nope", data: {} }]))).error).toMatch(/not declared/);
    expect((await run("batch", move(1, move(1)))).error).toMatch(/only once/);
    expect((await run("batch", [{ increment: "scores", id: "to", by: { points: 1 } }, { update: "scores", id: "from", data: {}, ifUnchanged: from.updatedAt }])).out).toMatchObject({ _conflict: "changed" });
    expect((await run("batch", [{ increment: "scores", id: "from", by: { points: 1 } }, { set: "scores", id: "to", data: {}, ifMissing: true }])).out).toMatchObject({ _conflict: "exists" });
    expect((await run("batch", Array(51).fill({ insert: "notes", data: {} }))).error).toMatch(/up to 50/);
    expect(await points()).toEqual([6, 4]);

    // Batches running into each other: every one counts, on both sides.
    await Promise.all(Array.from({ length: 8 }, () => run("batch", [...move(1), { set: "notes", id: "last-move", data: { at: "now" } }])));
    expect(await points()).toEqual([-2, 12]);
  });

  it("adds up everything, not one page", async () => {
    for (let at = 0; at < 130; at += 50) {
      const n = Math.min(50, 130 - at);
      await run("batch", Array.from({ length: n }, (_, i) => ({ insert: "votes", as: (at + i) % 13 < 10 ? sam.accountId : alex.accountId, data: { month: "2026-12", minutes: at + i, big: (at + i) % 2 === 0, odd: i ? "x" : 7 } })));
    }
    const where = { month: "2026-12" };
    const { out } = await run("aggregate", "votes", { where, groupBy: "ownerId", sum: "minutes", min: ["minutes"], max: ["minutes", "createdAt"], avg: "minutes" });
    expect(out.map((r: { by: object; count: number }) => [r.by, r.count])).toEqual([[{ ownerId: sam.accountId }, 100], [{ ownerId: alex.accountId }, 30]]);
    expect(out[0].sum.minutes + out[1].sum.minutes).toBe((129 * 130) / 2);
    expect([out[0].min.minutes, out[1].max.minutes, typeof out[0].max.createdAt]).toEqual([0, 129, "string"]);
    expect((await run("aggregate", "votes", { where, groupBy: ["big", "missing"] })).out).toEqual([{ by: { big: false, missing: null }, count: 65 }, { by: { big: true, missing: null }, count: 65 }]);
    expect((await run("aggregate", "votes", { where, sum: "odd" })).out).toEqual([{ by: {}, count: 130, sum: { odd: 21 } }]);
    expect((await run("aggregate", "votes", { where: { month: "none" }, sum: "minutes", avg: "minutes" })).out).toEqual([{ by: {}, count: 0, sum: { minutes: 0 }, avg: { minutes: null } }]);
    // Through one person's eyes: only their own private votes.
    expect((await run("aggregate", "votes", { where, sum: "minutes" }, alex.accountId)).out[0].count).toBe(30);
    for (const bad of [{ groupBy: "a.b" }, { sum: "createdAt" }, { total: "x" }]) expect((await run("aggregate", "votes", bad)).error).toBeTruthy();
  });
});
