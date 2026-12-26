import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { call, signIn } from "./helpers";

describe("apps", () => {
  it("creates an app owned by the caller", async () => {
    const { token, accountId } = await signIn();
    const res = await call("POST", "/v1/apps", { token, body: { name: "Meds", icon: "pill", color: "#0f766e" } });
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ name: "Meds", slug: "meds", icon: "pill", ownerType: "account", ownerId: accountId, role: "owner" });
  });

  it("lists owned apps", async () => {
    const { token } = await signIn();
    await call("POST", "/v1/apps", { token, body: { name: "Feedback" } });
    const res = await call("GET", "/v1/apps", { token });
    expect(res.json.owned.map((a: { name: string }) => a.name)).toEqual(["Feedback"]);
    expect(res.json.shared).toEqual([]);
  });

  it("picks a free slug when the name repeats", async () => {
    const { token } = await signIn();
    const slugs = [];
    for (let i = 0; i < 3; i++) slugs.push((await call("POST", "/v1/apps", { token, body: { name: "Gym Tracker" } })).json.slug);
    expect(slugs).toEqual(["gym-tracker", "gym-tracker-2", "gym-tracker-3"]);
  });

  it("rejects an explicit slug that's taken", async () => {
    const { token } = await signIn();
    await call("POST", "/v1/apps", { token, body: { name: "A", slug: "same" } });
    const res = await call("POST", "/v1/apps", { token, body: { name: "B", slug: "same" } });
    expect(res.status).toBe(400);
  });

  it("hides apps from non-members with 404", async () => {
    const owner = await signIn("owner");
    const stranger = await signIn("stranger");
    const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Private" } })).json;
    expect((await call("GET", `/v1/apps/${app.id}`, { token: stranger.token })).status).toBe(404);
    expect((await call("PATCH", `/v1/apps/${app.id}`, { token: stranger.token, body: { name: "x" } })).status).toBe(404);
    expect((await call("DELETE", `/v1/apps/${app.id}`, { token: stranger.token })).status).toBe(404);
  });

  it("lets members see but not edit or delete; shows the app under shared", async () => {
    const owner = await signIn("owner");
    const member = await signIn("member");
    const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Team" } })).json;
    await env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, 'member')")
      .bind(app.id, member.accountId)
      .run();
    expect((await call("GET", `/v1/apps/${app.id}`, { token: member.token })).json.role).toBe("member");
    expect((await call("GET", "/v1/apps", { token: member.token })).json.shared[0].id).toBe(app.id);
    expect((await call("PATCH", `/v1/apps/${app.id}`, { token: member.token, body: { name: "x" } })).status).toBe(403);
    expect((await call("DELETE", `/v1/apps/${app.id}`, { token: member.token })).status).toBe(403);
  });

  it("updates name, icon and color, and can clear them", async () => {
    const { token } = await signIn();
    const app = (await call("POST", "/v1/apps", { token, body: { name: "Old", icon: "x", color: "#000000" } })).json;
    const renamed = await call("PATCH", `/v1/apps/${app.id}`, { token, body: { name: "New", icon: null } });
    expect(renamed.json).toMatchObject({ name: "New", icon: null, color: "#000000" });
  });

  it("deletes an app and its memberships", async () => {
    const { token } = await signIn();
    const app = (await call("POST", "/v1/apps", { token, body: { name: "Doomed" } })).json;
    expect((await call("DELETE", `/v1/apps/${app.id}`, { token })).status).toBe(204);
    expect((await call("GET", `/v1/apps/${app.id}`, { token })).status).toBe(404);
    const members = await env.DB.prepare("select count(*) as n from app_members where app_id = ?").bind(app.id).first<{ n: number }>();
    expect(members!.n).toBe(0);
  });

  it("validates input", async () => {
    const { token } = await signIn();
    expect((await call("POST", "/v1/apps", { token, body: { name: "" } })).status).toBe(400);
    expect((await call("POST", "/v1/apps", { token, body: { name: "x", color: "red" } })).status).toBe(400);
    expect((await call("PATCH", "/v1/apps/whatever", { token, body: { bogus: 1 } })).status).toBe(404);
  });

  it("shows admins a pending (never-live) version and the live number; hides drafts from members", async () => {
    const { token } = await signIn();
    const app = (await call("POST", "/v1/apps", { token, body: { name: "Versions" } })).json;
    expect((await call("GET", `/v1/apps/${app.id}`, { token })).json).toMatchObject({ pendingDeployment: null, liveDeploymentNumber: null });
    const files = { "lineform.json": JSON.stringify({ name: "V", collections: {} }), "src/main.tsx": "" };
    await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files, message: "try this" } });
    const got = (await call("GET", `/v1/apps/${app.id}`, { token })).json;
    expect(got.pendingDeployment).toMatchObject({ number: 1, status: "source_only", message: "try this" });

    const member = await signIn("member");
    await env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, 'member')").bind(app.id, member.accountId).run();
    expect((await call("GET", `/v1/apps/${app.id}`, { token: member.token })).json.pendingDeployment).toBeNull();
  });
});

