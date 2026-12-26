import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";
import { call, fakeBundle, signIn, uploadBundle } from "./helpers";

async function appWithData() {
  const owner = await signIn("owner");
  const member = await signIn("member");
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Viewer" } })).json;
  const manifest = JSON.stringify({ name: "Viewer", collections: { notes: { access: "private" } } });
  const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token: owner.token, body: { files: { "lineform.json": manifest, "src/main.tsx": "" } } })).json;
  await uploadBundle(owner.token, dep.id, await fakeBundle());
  await call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId: dep.id } });
  await env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, 'member')").bind(app.id, member.accountId).run();
  const live = (await call("POST", `/v1/apps/${app.id}/launch`, { token: member.token, body: {} })).json.appToken;
  await call("POST", "/v1/data/notes", { token: live, body: { text: "real" } });
  const test = (await call("POST", `/v1/apps/${app.id}/launch`, { token: owner.token, body: { deploymentId: dep.id } })).json.appToken;
  await call("POST", "/v1/data/notes", { token: test, body: { text: "test 1" } });
  await call("POST", "/v1/data/notes", { token: test, body: { text: "test 2" } });
  return { owner, member, app };
}

describe("data viewer", () => {
  it("lists collections and documents per env, with who wrote them", async () => {
    const { owner, member, app } = await appWithData();
    const prod = await call("GET", `/v1/apps/${app.id}/data`, { token: owner.token });
    expect(prod.json.collections).toEqual([expect.objectContaining({ name: "notes", count: 1 })]);
    const notes = await call("GET", `/v1/apps/${app.id}/data/notes`, { token: owner.token });
    expect(notes.json.items[0]).toMatchObject({ text: "real", ownerEmail: member.email });
    const test = await call("GET", `/v1/apps/${app.id}/data/notes?env=preview`, { token: owner.token });
    expect(test.json.items.map((d: { text: string }) => d.text).sort()).toEqual(["test 1", "test 2"]);
  });

  it("only lets test data change, and resets it without touching live data", async () => {
    const { owner, app } = await appWithData();
    const real = (await call("GET", `/v1/apps/${app.id}/data/notes`, { token: owner.token })).json.items[0];
    expect((await call("PUT", `/v1/apps/${app.id}/data/notes/${real.id}`, { token: owner.token, body: { text: "edited" } })).status).toBe(403);
    expect((await call("DELETE", `/v1/apps/${app.id}/data/notes/${real.id}`, { token: owner.token })).status).toBe(403);
    expect((await call("DELETE", `/v1/apps/${app.id}/data`, { token: owner.token })).status).toBe(403);

    const edited = await call("PUT", `/v1/apps/${app.id}/data/notes/seed-1?env=preview`, { token: owner.token, body: { text: "seeded" } });
    expect(edited.json).toMatchObject({ id: "seed-1", text: "seeded" });
    const reset = await call("DELETE", `/v1/apps/${app.id}/data?env=preview`, { token: owner.token });
    expect(reset.json.deleted).toBe(3);
    expect((await call("GET", `/v1/apps/${app.id}/data?env=preview`, { token: owner.token })).json.collections).toEqual([]);
    expect((await call("GET", `/v1/apps/${app.id}/data`, { token: owner.token })).json.collections[0].count).toBe(1);
  });

  it("is for owners and admins only", async () => {
    const { member, app } = await appWithData();
    expect((await call("GET", `/v1/apps/${app.id}/data`, { token: member.token })).status).toBe(403);
    expect((await call("GET", `/v1/apps/${app.id}/data`)).status).toBe(401);
  });
});
