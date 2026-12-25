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

    // The token is a dev session: preview data, rules from the uploaded euclid.json.
    const saved = await call("POST", "/v1/data/notes", { token: got.json.appToken, body: { text: "from the phone" } });
    expect(saved.status).toBe(201);
    const stored = await env.DB.prepare("select env from documents where id = ?").bind(saved.json.id).first<{ env: string }>();
    expect(stored!.env).toBe("preview");

    const listed = (await call("GET", "/v1/apps", { token: owner.token })).json.owned.find((a: { id: string }) => a.id === app.id);
    expect(listed.devBuild.build).toBe(2);

    expect((await call("DELETE", `/v1/apps/${app.id}/dev-build`, { token: owner.token })).status).toBe(204);
    expect((await call("GET", `/v1/apps/${app.id}/dev-build/status`, { token: owner.token })).status).toBe(404);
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
