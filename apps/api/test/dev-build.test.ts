import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { call, signIn } from "./helpers";

const b64 = (s: string) => btoa(s);
const MANIFEST = { name: "Preview", collections: { notes: { access: "private" } } };
const files = (label: string) => [
  { path: "index.html", base64: b64(`<!doctype html><script type="module" src="assets/m-${label}.js"></script>`) },
  { path: `assets/m-${label}.js`, base64: b64(`console.log("${label}")`) },
];

describe("live preview builds (phone)", () => {
  it("counts builds up, serves the latest with a preview token, and shows in the app list", async () => {
    const owner = await signIn("owner");
    const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Preview" } })).json;
    expect((await call("GET", `/v1/apps/${app.id}/dev-build/status`, { token: owner.token })).status).toBe(404);

    const first = await call("PUT", `/v1/apps/${app.id}/dev-build`, { token: owner.token, body: { manifest: MANIFEST, files: files("a") } });
    expect(first.json.build).toBe(1);
    const second = await call("PUT", `/v1/apps/${app.id}/dev-build`, { token: owner.token, body: { manifest: MANIFEST, files: files("b") } });
    expect(second.json.build).toBe(2);
    expect((await call("GET", `/v1/apps/${app.id}/dev-build/status`, { token: owner.token })).json.build).toBe(2);
    expect((await call("GET", `/v1/apps/${app.id}/dev-build/status?token=1`, { token: owner.token })).json.appToken).toBeTruthy();

    const got = await call("GET", `/v1/apps/${app.id}/dev-build`, { token: owner.token });
    expect(got.json.files.map((f: { path: string }) => f.path)).toEqual(["index.html", "assets/m-b.js"]);
    expect(got.json.files[1].contentType).toMatch(/javascript/);
    expect(got.json.files[1].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(got.json.env).toBe("preview");

    // The token is a dev session: preview data, rules from the uploaded lineform.json.
    const saved = await call("POST", "/v1/data/notes", { token: got.json.appToken, body: { text: "from the phone" } });
    expect(saved.status).toBe(201);
    const stored = await env.DB.prepare("select env from documents where id = ?").bind(saved.json.id).first<{ env: string }>();
    expect(stored!.env).toBe("preview");

    const listed = (await call("GET", "/v1/apps", { token: owner.token })).json.owned.find((a: { id: string }) => a.id === app.id);
    expect(listed.devBuild.build).toBe(2);

    expect((await call("DELETE", `/v1/apps/${app.id}/dev-build`, { token: owner.token })).status).toBe(204);
    expect((await call("GET", `/v1/apps/${app.id}/dev-build/status`, { token: owner.token })).status).toBe(404);
  });

  it("keeps big files out of the database row, writes each once, and gives them back whole (ADR-051)", async () => {
    const owner = await signIn("owner");
    const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Reader" } })).json;
    const big = { path: "assets/engine-1.wasm", base64: b64("w".repeat(4_000_000)) };
    const put = (label: string, extra = [big]) => call("PUT", `/v1/apps/${app.id}/dev-build`, { token: owner.token, body: { manifest: MANIFEST, files: [...files(label), ...extra] } });
    const stored = async () => (await env.DB.prepare("select files from dev_builds where app_id = ?").bind(app.id).first<{ files: string }>())!.files;
    expect((await put("a")).status).toBe(200);
    const row = await stored();
    expect(row.length).toBeLessThan(5000);
    const kept = JSON.parse(row).find((f: { path: string }) => f.path === big.path).kept;
    expect((await put("b")).json.build).toBe(2);
    expect(JSON.parse(await stored()).find((f: { path: string }) => f.path === big.path).kept).toBe(kept); // not written again
    expect((await env.FILES.list({ prefix: `dev:${app.id}:` })).keys).toHaveLength(1);
    const got = (await call("GET", `/v1/apps/${app.id}/dev-build`, { token: owner.token })).json.files;
    expect(got.find((f: { path: string }) => f.path === big.path)).toEqual({ ...big, contentType: "application/wasm", sha256: expect.any(String) });
    expect(got.find((f: { path: string }) => f.path === "assets/m-b.js").base64).toBe(files("b")[1]!.base64);
    expect((await put("c", [big, { path: "assets/more.bin", base64: b64("x".repeat(7_000_000)) }])).status).toBe(413);
  });

  it("is for admins only and rejects bad files", async () => {
    const owner = await signIn("owner");
    const member = await signIn("member");
    const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Preview" } })).json;
    await env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, 'member')").bind(app.id, member.accountId).run();
    expect((await call("PUT", `/v1/apps/${app.id}/dev-build`, { token: member.token, body: { manifest: MANIFEST, files: files("a") } })).status).toBe(403);
    const traversal = await call("PUT", `/v1/apps/${app.id}/dev-build`, {
      token: owner.token,
      body: { manifest: MANIFEST, files: [...files("a"), { path: "../evil.js", base64: b64("x") }] },
    });
    expect(traversal.status).toBe(400);
    const noIndex = await call("PUT", `/v1/apps/${app.id}/dev-build`, { token: owner.token, body: { manifest: MANIFEST, files: files("a").slice(1) } });
    expect(noIndex.status).toBe(400);
  });
});

describe("preview console and recorded errors", () => {
  it("keeps the phone's console lines and returns what's new", async () => {
    const owner = await signIn("owner");
    const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Console" } })).json;
    await call("PUT", `/v1/apps/${app.id}/dev-build`, { token: owner.token, body: { manifest: MANIFEST, files: files("a") } });
    const at = new Date().toISOString();
    await call("POST", `/v1/apps/${app.id}/dev-build/console`, { token: owner.token, body: { lines: [{ level: "log", text: "one", at }, { level: "warn", text: "two", at }] } });
    const all = await call("GET", `/v1/apps/${app.id}/dev-build/console`, { token: owner.token });
    expect(all.json.lines.map((l: { text: string }) => l.text)).toEqual(["one", "two"]);
    await call("POST", `/v1/apps/${app.id}/dev-build/console`, { token: owner.token, body: { lines: [{ level: "error", text: "three", at }] } });
    const newer = await call("GET", `/v1/apps/${app.id}/dev-build/console?after=${all.json.seq}`, { token: owner.token });
    expect(newer.json.lines).toEqual([expect.objectContaining({ text: "three", level: "error", seq: 3 })]);
  });

  it("groups recorded errors by message", async () => {
    const { fakeBundle, uploadBundle } = await import("./helpers");
    const owner = await signIn("owner");
    const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Errors" } })).json;
    const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token: owner.token, body: { files: { "lineform.json": JSON.stringify(MANIFEST), "src/main.tsx": "" } } })).json;
    await uploadBundle(owner.token, dep.id, await fakeBundle());
    await call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId: dep.id } });
    const token = (await call("POST", `/v1/apps/${app.id}/launch`, { token: owner.token, body: {} })).json.appToken;
    for (const m of ["boom", "boom", "other"]) await call("POST", "/v1/errors", { token, body: { message: m, stack: "at x", context: { surface: "ios" } } });
    const errors = (await call("GET", `/v1/apps/${app.id}/errors`, { token: owner.token })).json.errors;
    const boom = errors.find((e: { message: string }) => e.message === "boom");
    expect(boom).toMatchObject({ count: 2, people: 1, versions: [1], surface: "ios", stack: "at x" });
    expect(errors).toHaveLength(2);
  });
});
