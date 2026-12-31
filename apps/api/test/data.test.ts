import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { call, fakeBundle, signIn, uploadBundle } from "./helpers";

const MANIFEST = JSON.stringify({
  name: "Data test",
  collections: {
    notes: { access: "private" },
    board: { access: "shared" },
    quotes: { access: "collect" },
    prices: { access: "readonly" },
  },
});

type User = Awaited<ReturnType<typeof signIn>>;

/** An app with all four access modes, a live deployment, and an owner, an admin and two members. */
async function world() {
  const owner = await signIn("owner");
  const admin = await signIn("admin");
  const alice = await signIn("alice");
  const bob = await signIn("bob");
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Data test" } })).json;
  const dep = (
    await call("POST", `/v1/apps/${app.id}/deployments`, {
      token: owner.token,
      body: { files: { "lineform.json": MANIFEST, "src/main.tsx": "" } },
    })
  ).json;
  await uploadBundle(owner.token, dep.id, await fakeBundle());
  await call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId: dep.id } });
  for (const [u, role] of [[admin, "admin"], [alice, "member"], [bob, "member"]] as const) {
    await env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, ?)").bind(app.id, u.accountId, role).run();
  }
  const tokenFor = async (u: User, body: object = {}) => (await call("POST", `/v1/apps/${app.id}/launch`, { token: u.token, body })).json.appToken as string;
  return {
    app,
    dep,
    owner: { ...owner, app: await tokenFor(owner) },
    admin: { ...admin, app: await tokenFor(admin) },
    alice: { ...alice, app: await tokenFor(alice) },
    bob: { ...bob, app: await tokenFor(bob) },
    tokenFor,
  };
}

let w: Awaited<ReturnType<typeof world>>;
beforeAll(async () => {
  w = await world();
});

const add = (token: string, collection: string, body: object) => call("POST", `/v1/data/${collection}`, { token, body });
const query = (token: string, collection: string, body: object = {}) => call("POST", `/v1/data/${collection}/query`, { token, body });

describe("data: auth and CORS", () => {
  it("requires an app token and refuses account credentials", async () => {
    expect((await call("POST", "/v1/data/notes/query", { body: {} })).status).toBe(401);
    expect((await call("POST", "/v1/data/notes/query", { token: w.owner.token, body: {} })).status).toBe(403);
  });

  it("answers CORS preflights for any origin, including opaque (null) origins", async () => {
    const pre = await exports.default.fetch(
      new Request("https://api.test/v1/data/notes/query", {
        method: "OPTIONS",
        headers: { Origin: "null", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type" },
      }),
    );
    expect(pre.status).toBeLessThan(300);
    expect(pre.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(pre.headers.get("Access-Control-Allow-Headers")?.toLowerCase()).toContain("authorization");
  });

  it("rejects collections not declared in the manifest", async () => {
    const res = await add(w.owner.app, "secrets", { x: 1 });
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe("unknown_collection");
  });
});

describe("data: documents", () => {
  it("creates, reads, patches, replaces and deletes", async () => {
    const created = await add(w.alice.app, "notes", { text: "hi", tags: ["a"] });
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({ text: "hi", ownerId: w.alice.accountId });
    const id = created.json.id;
    expect(id).toMatch(/^[0-9A-Z]{26}$/);

    expect((await call("GET", `/v1/data/notes/${id}`, { token: w.alice.app })).json.text).toBe("hi");
    const patched = await call("PATCH", `/v1/data/notes/${id}`, { token: w.alice.app, body: { done: true } });
    expect(patched.json).toMatchObject({ text: "hi", done: true });
    const replaced = await call("PUT", `/v1/data/notes/${id}`, { token: w.alice.app, body: { text: "bye" } });
    expect(replaced.json.text).toBe("bye");
    expect(replaced.json.done).toBeUndefined();
    expect((await call("DELETE", `/v1/data/notes/${id}`, { token: w.alice.app })).status).toBe(204);
    expect((await call("GET", `/v1/data/notes/${id}`, { token: w.alice.app })).status).toBe(404);
  });

  it("PUT with a caller-chosen id is idempotent (one dose per date)", async () => {
    const first = await call("PUT", "/v1/data/notes/2026-12-24", { token: w.bob.app, body: { takenAt: "09:00" } });
    const second = await call("PUT", "/v1/data/notes/2026-12-24", { token: w.bob.app, body: { takenAt: "09:05" } });
    expect([first.status, second.status]).toEqual([201, 200]);
    const all = await query(w.bob.app, "notes", { where: { id: "2026-12-24" } });
    expect(all.json.items).toHaveLength(1);
    expect(all.json.items[0].takenAt).toBe("09:05");
  });

  it("rejects reserved fields, bad ids and oversized documents", async () => {
    expect((await add(w.alice.app, "notes", { id: "x" })).status).toBe(400);
    expect((await add(w.alice.app, "notes", { _secret: 1 })).status).toBe(400);
    expect((await call("PUT", "/v1/data/notes/bad id!", { token: w.alice.app, body: {} })).status).toBe(400);
    const big = await add(w.alice.app, "notes", { text: "x".repeat(65 * 1024) });
    expect(big.status).toBe(413);
    expect(big.json.error.code).toBe("doc_too_large");
  });
});

describe("data: access modes", () => {
  it("private: only the owner sees or changes a document", async () => {
    const note = (await add(w.alice.app, "notes", { text: "mine" })).json;
    expect((await call("GET", `/v1/data/notes/${note.id}`, { token: w.bob.app })).status).toBe(404);
    expect((await call("GET", `/v1/data/notes/${note.id}`, { token: w.owner.app })).status).toBe(404); // even the app owner
    expect((await call("PATCH", `/v1/data/notes/${note.id}`, { token: w.bob.app, body: { text: "x" } })).status).toBe(404);
    expect((await call("PUT", `/v1/data/notes/${note.id}`, { token: w.bob.app, body: { text: "x" } })).status).toBe(403);
    const bobs = await query(w.bob.app, "notes");
    expect(bobs.json.items.find((d: { id: string }) => d.id === note.id)).toBeUndefined();
  });

  it("shared: everyone reads; members change only their own; admins change anything", async () => {
    const post = (await add(w.alice.app, "board", { text: "hello" })).json;
    expect((await call("GET", `/v1/data/board/${post.id}`, { token: w.bob.app })).status).toBe(200);
    expect((await call("PATCH", `/v1/data/board/${post.id}`, { token: w.bob.app, body: { text: "x" } })).status).toBe(403);
    expect((await call("PATCH", `/v1/data/board/${post.id}`, { token: w.admin.app, body: { pinned: true } })).status).toBe(200);
    expect((await call("DELETE", `/v1/data/board/${post.id}`, { token: w.bob.app })).status).toBe(403);
    expect((await call("DELETE", `/v1/data/board/${post.id}`, { token: w.alice.app })).status).toBe(204);
  });

  it("collect: members see only their own; admins see everything (the quote tool)", async () => {
    await add(w.alice.app, "quotes", { total: 100 });
    await add(w.bob.app, "quotes", { total: 200 });
    const alices = await query(w.alice.app, "quotes");
    expect(alices.json.items.map((q: { total: number }) => q.total)).toEqual([100]);
    const all = await query(w.owner.app, "quotes", { orderBy: "total" });
    expect(all.json.items.map((q: { total: number }) => q.total)).toEqual([100, 200]);
    const bobsQuote = (await query(w.bob.app, "quotes")).json.items[0];
    expect((await call("GET", `/v1/data/quotes/${bobsQuote.id}`, { token: w.alice.app })).status).toBe(404);
    expect((await call("PATCH", `/v1/data/quotes/${bobsQuote.id}`, { token: w.admin.app, body: { status: "sent" } })).status).toBe(200);
  });

  it("readonly: everyone reads; only admins write", async () => {
    expect((await add(w.alice.app, "prices", { item: "duct", cents: 5000 })).status).toBe(403);
    expect((await call("PUT", "/v1/data/prices/duct", { token: w.alice.app, body: { cents: 1 } })).status).toBe(403);
    const price = await add(w.admin.app, "prices", { item: "duct", cents: 5000 });
    expect(price.status).toBe(201);
    expect((await call("GET", `/v1/data/prices/${price.json.id}`, { token: w.bob.app })).json.cents).toBe(5000);
    expect((await call("PATCH", `/v1/data/prices/${price.json.id}`, { token: w.bob.app, body: { cents: 1 } })).status).toBe(403);
  });
});

describe("data: isolation", () => {
  it("keeps preview data separate from prod", async () => {
    await add(w.owner.app, "board", { text: "prod only" });
    const preview = await w.tokenFor(w.owner, { deploymentId: w.dep.id });
    const items = (await query(preview, "board")).json.items;
    expect(items.find((d: { text: string }) => d.text === "prod only")).toBeUndefined();
    await add(preview, "board", { text: "preview only" });
    const prodItems = (await query(w.owner.app, "board")).json.items;
    expect(prodItems.find((d: { text: string }) => d.text === "preview only")).toBeUndefined();
  });

  it("keeps apps separate: another app's token never sees this app's documents", async () => {
    const other = await world();
    await add(other.owner.app, "board", { text: "other app" });
    const mine = (await query(w.owner.app, "board")).json.items;
    expect(mine.find((d: { text: string }) => d.text === "other app")).toBeUndefined();
  });
});

describe("data: queries", () => {
  it("filters with eq/ne/gt/gte/lt/lte/in and null", async () => {
    // A fresh world keeps counts exact.
    const fresh = await world();
    for (const [n, kind] of [[1, "a"], [2, "b"], [3, "a"], [4, null]] as const) await add(fresh.alice.app, "notes", { n, kind });
    const q = async (where: object) => (await query(fresh.alice.app, "notes", { where, orderBy: "n" })).json.items.map((d: { n: number }) => d.n);
    expect(await q({ kind: "a" })).toEqual([1, 3]);
    expect(await q({ n: { gt: 1, lte: 3 } })).toEqual([2, 3]);
    expect(await q({ kind: { in: ["a", "b"] } })).toEqual([1, 2, 3]);
    expect(await q({ kind: null })).toEqual([4]);
    expect(await q({ kind: { ne: null } })).toEqual([1, 2, 3]);
    expect(await q({ n: { in: [] } })).toEqual([]);
    expect((await query(fresh.alice.app, "notes", { where: { "bad-field": 1 } })).status).toBe(400);
  });

  it("paginates without duplicates or gaps, newest first by default", async () => {
    const fresh = await world();
    for (let i = 0; i < 25; i++) await add(fresh.bob.app, "notes", { i });
    const seen: number[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = (await query(fresh.bob.app, "notes", { limit: 10, ...(cursor && { cursor }) })).json;
      seen.push(...page.items.map((d: { i: number }) => d.i));
      cursor = page.nextCursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual([...Array(25).keys()].reverse());
  });
});

describe("runtime errors", () => {
  it("records errors against the app and deployment from the token", async () => {
    const res = await call("POST", "/v1/errors", { token: w.alice.app, body: { message: "TypeError: x is undefined", stack: "at App" } });
    expect(res.status).toBe(202);
    const row = await env.DB.prepare("select app_id, deployment_id, account_id, message from runtime_errors order by id desc limit 1").first();
    expect(row).toMatchObject({ app_id: w.app.id, deployment_id: w.dep.id, account_id: w.alice.accountId, message: "TypeError: x is undefined" });
    expect((await call("POST", "/v1/errors", { token: w.alice.token, body: { message: "x" } })).status).toBe(403);
  });
});

describe("export", () => {
  it("returns the live source and the prod documents this person sees (never preview), admins only", async () => {
    const fresh = await world();
    await add(fresh.alice.app, "notes", { text: "alice private" });
    await add(fresh.bob.app, "quotes", { total: 5 });
    const preview = await fresh.tokenFor(fresh.owner, { deploymentId: fresh.dep.id });
    await add(preview, "board", { text: "preview only" });

    const res = await call("GET", `/v1/apps/${fresh.app.id}/export`, { token: fresh.owner.token });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toMatch(/attachment; filename=".+-export\.json"/);
    expect(res.json.liveVersion.source["lineform.json"]).toContain("Data test");
    expect(res.json.data.notes).toBeUndefined(); // Alice's, and only counted (ADR-053)
    expect(res.json.hidden).toEqual({ notes: 1 });
    expect(res.json.data.quotes[0].total).toBe(5);
    expect(res.json.data.board).toBeUndefined();
    expect((await call("GET", `/v1/apps/${fresh.app.id}/export`, { token: fresh.alice.token })).status).toBe(403);
  });
});

describe("live preview (dev sessions)", () => {
  it("uses the local manifest, writes preview data only, and is admin-only", async () => {
    const fresh = await world();
    const manifest = { name: "Local", collections: { notes: { access: "private" }, drafts: { access: "shared" } } };
    const dev = await call("POST", `/v1/apps/${fresh.app.id}/dev-token`, { token: fresh.owner.token, body: { manifest } });
    expect(dev.status).toBe(200);
    expect(dev.json.env).toBe("preview");
    // "drafts" exists only in the local manifest, and works in the preview.
    expect((await add(dev.json.appToken, "drafts", { text: "unpushed collection" })).status).toBe(201);
    expect((await query(fresh.owner.app, "drafts")).status).toBe(400); // prod's manifest doesn't have it
    // Preview data, never prod.
    await add(dev.json.appToken, "notes", { text: "dev note" });
    expect((await query(fresh.owner.app, "notes")).json.items.find((d: { text: string }) => d.text === "dev note")).toBeUndefined();
    // Members can't open dev sessions; invalid manifests are rejected.
    expect((await call("POST", `/v1/apps/${fresh.app.id}/dev-token`, { token: fresh.alice.token, body: { manifest } })).status).toBe(403);
    expect((await call("POST", `/v1/apps/${fresh.app.id}/dev-token`, { token: fresh.owner.token, body: { manifest: { name: "x" } } })).status).toBe(400);
    // Errors from previews are accepted but not filed under a deployment.
    expect((await call("POST", "/v1/errors", { token: dev.json.appToken, body: { message: "boom" } })).status).toBe(202);
  });
});

