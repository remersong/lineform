// Invitations to someone with an account (ADR-037): seen, answered, taken back, and possible again after leaving.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { addMember, answer, call, invitations, signIn } from "./helpers";
import { accept, add, link, list, makeApp, open, SNAPS, type Json, type User } from "./sharing-helpers";

const invite = (by: User, app: string, to: User, more: Json = {}) => call("POST", `/v1/apps/${app}/members`, { token: by.token, body: { email: to.email, role: "member", ...more } });
const leave = (u: User, app: string) => call("DELETE", `/v1/apps/${app}/members/me`, { token: u.token });
const has = async (u: User, app: string) => ((await call("GET", "/v1/apps", { token: u.token })).json.shared as Json[]).some((a) => a.id === app);
const trio = async () => [await signIn("joe"), await signIn("you"), await signIn("eva")] as const;

describe("invitations", () => {
  it("shows who's asking and which app, and only accepting puts you in", async () => {
    const [joe, you, eva] = await trio();
    const app = await makeApp(joe, "everyone", { notes: { access: "shared" } });
    await invite(joe, app, you);
    await invite(joe, app, you, { role: "admin" }); // again: still one, now as an admin
    const { incoming } = await invitations(you);
    expect(incoming).toMatchObject([{ app: { id: app, name: "Snaps" }, role: "admin", from: { id: joe.accountId }, alreadyIn: false }]);
    expect(JSON.stringify(incoming)).not.toContain("@");
    expect((await invitations(joe)).outgoing).toMatchObject([{ to: { id: you.accountId } }]);
    expect(await has(you, app)).toBe(false);
    expect((await call("POST", `/v1/apps/${app}/launch`, { token: you.token, body: {} })).status).toBe(404);
    expect((await call("POST", `/v1/invitations/${incoming[0]!.id}`, { token: eva.token, body: { accept: true } })).status).toBe(404); // not theirs
    expect((await answer(you, app)).json).toEqual({ joined: true, appId: app });
    expect(await has(you, app)).toBe(true);
    expect((await invitations(you)).incoming).toEqual([]);
    expect((await invite(joe, app, you)).status).toBe(409);
  });

  it("can be declined or taken back, and sent again", async () => {
    const [joe, you, eva] = await trio();
    const app = await makeApp(joe, "everyone", { notes: { access: "shared" } });
    await invite(joe, app, you);
    expect((await answer(you, app, false)).json).toEqual({ joined: false });
    expect(await has(you, app)).toBe(false);
    expect((await invite(joe, app, you)).status).toBe(201);
    const waiting = (await call("GET", `/v1/apps/${app}/invitations`, { token: joe.token })).json.invitations as Json[];
    expect(waiting).toHaveLength(1);
    expect((await call("DELETE", `/v1/invitations/${waiting[0]!.id}`, { token: eva.token })).status).toBe(404);
    expect((await call("DELETE", `/v1/invitations/${waiting[0]!.id}`, { token: joe.token })).status).toBe(204);
    expect((await invitations(you)).incoming).toEqual([]);
    await invite(joe, app, you);
    await answer(you, app);
    expect(await has(you, app)).toBe(true);
  });

  it("after leaving, you can be invited again and find your things, connected again", async () => {
    const [joe, you] = await trio();
    const app = await makeApp(joe, "connections", SNAPS);
    await addMember(joe, app, you);
    await add(await open(joe, app), "photos", { text: "bike" });
    await add(await open(you, app), "photos", { text: "mine" });
    expect((await leave(you, app)).status).toBe(204);
    expect(await has(you, app)).toBe(false);
    expect((await call("GET", `/v1/apps/${app}/people`, { token: joe.token })).json.people).toHaveLength(1);
    expect((await leave(joe, app)).status).toBe(403); // the owner deletes it instead
    // Even having disconnected from each other everywhere doesn't stop a new invitation.
    await call("DELETE", `/v1/connections/${joe.accountId}`, { token: you.token });
    expect((await invite(joe, app, you)).status).toBe(201);
    await answer(you, app);
    expect(await list(await open(you, app), "photos")).toEqual(["bike", "mine"]);
  });

  it("works for groups too: leaving the app leaves them", async () => {
    const [joe, you] = await trio();
    const app = await makeApp(joe, "groups", { notes: { access: "shared" } });
    const group = (await call("POST", `/v1/apps/${app}/launch`, { token: joe.token, body: {} })).json.space;
    const ask = () => invite(joe, app, you, { spaceId: group.id });
    await ask();
    expect((await invitations(you)).incoming).toMatchObject([{ space: group.name }]);
    expect((await answer(you, app)).json).toEqual({ joined: true, appId: app, spaceId: group.id });
    expect((await ask()).status).toBe(409);
    const own = (await call("POST", `/v1/apps/${app}/spaces`, { token: you.token, body: { name: "Mine" } })).json;
    await leave(you, app);
    expect((await call("GET", `/v1/apps/${app}/people?space=${group.id}`, { token: joe.token })).json.people).toHaveLength(1);
    expect((await ask()).status).toBe(201);
    await answer(you, app);
    // Their own group waited for them.
    expect(((await call("GET", `/v1/apps/${app}/spaces`, { token: you.token })).json.spaces as Json[]).map((s) => s.id).sort()).toEqual([group.id, own.id].sort());
  });

  it("stops counting when whoever sent it leaves or can't add people any more", async () => {
    const [joe, you, eva] = await trio();
    const app = await makeApp(joe, "everyone", { notes: { access: "shared" } });
    await addMember(joe, app, you, "admin");
    await invite(you, app, eva, { role: "admin" });
    await call("PATCH", `/v1/apps/${app}/members/${you.accountId}`, { token: joe.token, body: { role: "member" } });
    expect((await answer(eva, app)).status).toBe(403);
    await leave(you, app);
    expect((await invitations(eva)).incoming).toEqual([]);
  });

  it("blocking ends it, also when you only know them from the invitation", async () => {
    const [joe, you] = await trio();
    const app = await makeApp(joe, "everyone", { notes: { access: "shared" } });
    await invite(joe, app, you);
    expect((await call("GET", `/v1/profiles/${joe.accountId}`, { token: you.token })).status).toBe(200);
    expect((await call("POST", "/v1/blocks", { token: you.token, body: { personId: joe.accountId } })).status).toBe(201);
    expect((await invitations(you)).incoming).toEqual([]);
    expect((await invite(joe, app, you)).status).toBe(404);
  });

  it("a member's invitation can't undo a removal over a report", async () => {
    const [joe, you, eva] = await trio();
    const app = await makeApp(joe, "everyone", { notes: { access: "shared" } });
    await accept(eva, await link(joe, app));
    await invite(eva, app, you);
    await env.DB.prepare("insert into app_bans (app_id, account_id) values (?, ?)").bind(app, you.accountId).run();
    expect((await answer(you, app)).status).toBe(403);
    await invite(joe, app, you);
    expect((await answer(you, app)).status).toBe(200);
  });
});
