import { describe, expect, it } from "vitest";
import { addMember, answer, call, signIn } from "./helpers";

async function setup() {
  const owner = await signIn("owner");
  const friend = await signIn("friend");
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Household" } })).json;
  return { owner, friend, app };
}
const inviteToken = (url: string) => url.split("/invite/")[1]!;

describe("members", () => {
  it("adds, lists, changes and removes people; the owner stays", async () => {
    const { owner, friend, app } = await setup();
    expect((await call("POST", `/v1/apps/${app.id}/members`, { token: owner.token, body: { email: "nobody@example.com", role: "member" } })).status).toBe(404);
    const added = await call("POST", `/v1/apps/${app.id}/members`, { token: owner.token, body: { email: friend.email.toUpperCase(), role: "member" } });
    expect(added.status).toBe(201);
    expect(added.json).toMatchObject({ invited: true, members: [{ role: "owner" }] }); // not in until they accept
    expect((await call("GET", "/v1/apps", { token: friend.token })).json.shared).toEqual([]);
    expect((await answer(friend, app.id)).json).toEqual({ joined: true, appId: app.id });
    expect((await call("GET", "/v1/apps", { token: friend.token })).json.shared.map((a: { id: string }) => a.id)).toEqual([app.id]);
    expect((await call("GET", `/v1/apps/${app.id}/members`, { token: friend.token })).status).toBe(403);

    await call("PATCH", `/v1/apps/${app.id}/members/${friend.accountId}`, { token: owner.token, body: { role: "admin" } });
    expect((await call("GET", `/v1/apps/${app.id}/members`, { token: friend.token })).json.members[1].role).toBe("admin");
    expect((await call("PATCH", `/v1/apps/${app.id}/members/${owner.accountId}`, { token: friend.token, body: { role: "member" } })).status).toBe(403);
    expect((await call("DELETE", `/v1/apps/${app.id}/members/${owner.accountId}`, { token: friend.token })).status).toBe(403);

    // Leaving
    expect((await call("DELETE", `/v1/apps/${app.id}/members/${friend.accountId}`, { token: friend.token })).status).toBe(204);
    expect((await call("GET", "/v1/apps", { token: friend.token })).json.shared).toEqual([]);
  });
});

describe("invite links", () => {
  it("lets someone join with the link's role, once per person, and respects limits", async () => {
    const { owner, friend, app } = await setup();
    const invite = (await call("POST", `/v1/apps/${app.id}/invites`, { token: owner.token, body: { role: "admin", maxUses: 1 } })).json;
    expect(invite.url).toMatch(/\/invite\/eu_inv_/);
    const token = inviteToken(invite.url);

    const preview = await call("GET", `/v1/invites/${token}`, { token: friend.token });
    expect(preview.json).toMatchObject({ app: { name: "Household" }, role: "admin", usable: true, alreadyIn: null });
    const accepted = await call("POST", `/v1/invites/${token}/accept`, { token: friend.token });
    expect(accepted.json).toMatchObject({ appId: app.id, role: "admin", alreadyIn: false });
    // Accepting again is harmless.
    expect((await call("POST", `/v1/invites/${token}/accept`, { token: friend.token })).json.alreadyIn).toBe(true);
    // Used up for anyone else.
    const third = await signIn("third");
    expect((await call("POST", `/v1/invites/${token}/accept`, { token: third.token })).status).toBe(400);
    expect((await call("GET", `/v1/apps/${app.id}/invites`, { token: owner.token })).json.invites).toEqual([]);
  });

  it("can be revoked, and bad links are refused", async () => {
    const { owner, friend, app } = await setup();
    const invite = (await call("POST", `/v1/apps/${app.id}/invites`, { token: owner.token, body: { role: "member" } })).json;
    expect((await call("GET", `/v1/apps/${app.id}/invites`, { token: owner.token })).json.invites).toHaveLength(1);
    await call("DELETE", `/v1/apps/${app.id}/invites/${invite.id}`, { token: owner.token });
    expect((await call("POST", `/v1/invites/${inviteToken(invite.url)}/accept`, { token: friend.token })).status).toBe(404);
    expect((await call("GET", "/v1/invites/eu_inv_nope", { token: friend.token })).status).toBe(404);
    expect((await call("POST", `/v1/apps/${app.id}/invites`, { token: friend.token, body: { role: "member" } })).status).toBe(404);
  });
});

describe("members for apps (app token)", () => {
  it("lists everyone's name and role, marks you, and never shows emails", async () => {
    const { fakeBundle, uploadBundle } = await import("./helpers");
    const { owner, friend, app } = await setup();
    const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token: owner.token, body: { files: { "lineform.json": JSON.stringify({ name: "Household", collections: {} }), "src/main.tsx": "" } } })).json;
    await uploadBundle(owner.token, dep.id, await fakeBundle());
    await call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId: dep.id } });
    await addMember(owner, app.id, friend);
    const token = (await call("POST", `/v1/apps/${app.id}/launch`, { token: friend.token, body: {} })).json.appToken;
    const r = await call("GET", "/v1/members", { token });
    expect(r.json.members.map((m: { role: string; isYou: boolean }) => [m.role, m.isYou])).toEqual([["owner", false], ["member", true]]);
    expect(JSON.stringify(r.json)).not.toContain("@");
    expect((await call("GET", "/v1/members", { token: friend.token })).status).toBe(403); // account tokens aren't app tokens
  });
});
