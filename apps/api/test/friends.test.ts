import { describe, expect, it } from "vitest";
import { call, raw, signIn } from "./helpers";
import { accept, CARD, link, list, add, makeApp, open, server, SNAPS, type Json, type User } from "./sharing-helpers";

// Friends and profiles (ADR-036).
const get = (u: User, path: string) => call("GET", path, { token: u.token });
const post = (u: User, path: string, body: unknown = {}) => call("POST", path, { token: u.token, body });
const patch = (u: User, path: string, body: unknown) => call("PATCH", path, { token: u.token, body });
const del = (u: User, path: string) => call("DELETE", path, { token: u.token });
const profile = async (u: User, of: User) => (await get(u, `/v1/profiles/${of.accountId}`)) as { status: number; json: Json };
const page = async (u: User) => (await get(u, "/v1/friends")).json as Record<"friends" | "incoming" | "outgoing" | "asks" | "suggestions", Json[]>;
const friendToken = async (u: User) => ((await post(u, "/v1/friends/link")).json.url as string).split("/").pop()!;
async function befriend(a: User, b: User) {
  expect((await post(b, `/v1/friends/link/${await friendToken(a)}`)).json.status).toBe("friends");
}
const appNames = (p: Json) => (p.apps as Json[]).map((a) => a.name);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

describe("becoming friends", () => {
  it("works with a link and no app in common; strangers can't see or ask each other", async () => {
    const [joe, eva] = [await signIn("joe"), await signIn("eva")];
    expect((await profile(eva, joe)).status).toBe(404);
    expect((await post(eva, "/v1/friends/requests", { to: joe.accountId })).status).toBe(404);
    const token = await friendToken(joe);
    expect((await get(eva, `/v1/friends/link/${token}`)).json).toMatchObject({ id: joe.accountId, friend: "none" });
    expect((await page(eva)).friends).toEqual([]); // looking isn't agreeing
    expect((await post(joe, `/v1/friends/link/${token}`)).status).toBe(400);
    await post(eva, `/v1/friends/link/${token}`);
    expect((await page(joe)).friends).toMatchObject([{ id: eva.accountId, isNew: true }]);
    expect((await page(eva)).friends).toMatchObject([{ id: joe.accountId, isNew: false }]);
    await post(joe, "/v1/friends/seen");
    expect((await page(joe)).friends[0]!.isNew).toBe(false);
    await del(joe, "/v1/friends/links");
    expect((await get(await signIn("late"), `/v1/friends/link/${token}`)).status).toBe(404);
  });

  it("sharing an app suggests people, and a request needs a yes", async () => {
    const [joe, eva] = [await signIn("joe"), await signIn("eva")];
    const app = await makeApp(joe, "everyone", SNAPS);
    await accept(eva, await link(joe, app));
    expect((await page(joe)).friends).toEqual([]);
    expect((await page(joe)).suggestions).toMatchObject([{ id: eva.accountId, via: "Snaps" }]);
    expect((await profile(joe, eva)).json).toMatchObject({ friend: "none", canAsk: true, about: null, apps: null });
    expect((await post(joe, "/v1/friends/requests", { to: eva.accountId })).json.status).toBe("requested");
    expect((await page(eva)).incoming).toMatchObject([{ id: joe.accountId }]);
    expect((await post(joe, `/v1/friends/requests/${eva.accountId}/accept`)).status).toBe(404); // not yours to accept
    await post(eva, `/v1/friends/requests/${joe.accountId}/accept`);
    expect((await page(joe)).friends).toMatchObject([{ id: eva.accountId, isNew: true }]);
    // Ending it doesn't take anyone out of the app, or suggest them again.
    await del(eva, `/v1/friends/${joe.accountId}`);
    expect((await page(joe)).friends).toEqual([]);
    expect((await page(joe)).suggestions).toEqual([]);
    expect((await get(eva, `/v1/apps/${app}`)).status).toBe(200);
  });

  it("requests can be turned off, declined and blocked", async () => {
    const [joe, eva] = [await signIn("joe"), await signIn("eva")];
    await accept(eva, await link(joe, await makeApp(joe, "everyone", SNAPS)));
    await patch(eva, "/v1/me", { friendRequests: false });
    expect((await profile(joe, eva)).json.canAsk).toBe(false);
    expect((await post(joe, "/v1/friends/requests", { to: eva.accountId })).status).toBe(403);
    await patch(eva, "/v1/me", { friendRequests: true });
    await post(joe, "/v1/friends/requests", { to: eva.accountId });
    await del(eva, `/v1/friends/requests/${joe.accountId}`);
    expect((await page(joe)).outgoing).toEqual([]);
    await befriend(joe, eva);
    const token = await friendToken(eva);
    await post(eva, "/v1/blocks", { personId: joe.accountId });
    expect((await page(joe)).friends).toEqual([]);
    expect((await profile(joe, eva)).status).toBe(404);
    expect((await get(joe, `/v1/friends/link/${token}`)).status).toBe(404);
    expect((await post(joe, `/v1/friends/link/${token}`)).status).toBe(404);
  });
});

describe("profiles", () => {
  it("name, about and picture; the picture needs no sign-in and goes when it's changed", async () => {
    const [joe, eva] = [await signIn("joe"), await signIn("eva")];
    await befriend(joe, eva);
    expect((await patch(joe, "/v1/me", { displayName: "Joe R", about: "Mostly bikes" })).json).toMatchObject({ displayName: "Joe R", about: "Mostly bikes" });
    expect((await patch(joe, "/v1/me", { displayName: "  " })).status).toBe(400);
    expect((await raw("PUT", "/v1/me/picture", { token: joe.token, body: "<svg onload=alert(1)>" })).status).toBe(400);
    expect((await raw("PUT", "/v1/me/picture", { token: joe.token, body: new Uint8Array(201 * 1024).fill(0xff) })).status).toBe(400);
    const first = ((await (await raw("PUT", "/v1/me/picture", { token: joe.token, body: JPEG })).json()) as Json).picture as string;
    expect((await profile(eva, joe)).json).toMatchObject({ name: "Joe R", about: "Mostly bikes", picture: first });
    const res = await raw("GET", first);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
    await raw("PUT", "/v1/me/picture", { token: joe.token, body: JPEG });
    expect((await raw("GET", first)).status).toBe(404);
    // Apps get pictures with their member lists.
    const app = await makeApp(joe, "everyone", SNAPS);
    expect(((await call("GET", "/v1/members", { token: await open(joe, app) })).json.members as Json[])[0]!.picture).toContain("/v1/pictures/");
  });

  it("apps show only once you choose, one by one or all, and the owner can keep one off everyone's", async () => {
    const [joe, eva, max] = [await signIn("joe"), await signIn("eva"), await signIn("max")];
    await befriend(joe, eva);
    const app = await makeApp(max, "everyone", SNAPS);
    await accept(joe, await link(max, app));
    const mine = await makeApp(joe, "everyone", SNAPS, { ...CARD, name: "Snaps" });
    await patch(joe, `/v1/apps/${mine}`, { name: "Mine" });
    await call("POST", "/v1/apps", { token: joe.token, body: { name: "Draft" } });
    expect((await get(joe, "/v1/me")).json.showApps).toBe(null);
    expect(appNames((await profile(eva, joe)).json)).toEqual([]);
    await patch(joe, "/v1/me", { showApps: true });
    expect(appNames((await profile(eva, joe)).json)).toEqual(["Mine", "Snaps"]); // never the draft
    await patch(joe, `/v1/me/apps/${mine}`, { shown: false });
    expect(appNames((await profile(eva, joe)).json)).toEqual(["Snaps"]);
    expect(appNames((await get(joe, "/v1/profiles/me")).json)).toEqual(["Snaps"]); // you see what they see

    expect((await patch(joe, `/v1/apps/${app}`, { onProfiles: false })).status).toBe(403); // a member
    await patch(max, `/v1/apps/${app}`, { onProfiles: false });
    expect(appNames((await profile(eva, joe)).json)).toEqual([]);
    expect((await get(joe, "/v1/me/apps")).json.apps).toMatchObject([{ name: "Mine", allowed: true, shown: false }, { name: "Snaps", allowed: false, shown: true }]);

    // Hidden everywhere friends would look, not only on the profile.
    await accept(eva, await link(max, app));
    expect((await page(eva)).friends[0]!.apps).toEqual([]);
    expect((await get(eva, "/v1/connections")).json.connections[0].apps).toEqual([]);
  });

  it("asking a friend for an app: they say yes, and nobody's data opens", async () => {
    const [joe, eva] = [await signIn("joe"), await signIn("eva")];
    const app = await makeApp(joe, "connections", SNAPS);
    await add(await open(joe, app), "photos", { text: "bike" });
    expect((await post(eva, "/v1/friends/asks", { personId: joe.accountId, appId: app })).status).toBe(404);
    await befriend(joe, eva);
    expect((await post(eva, "/v1/friends/asks", { personId: joe.accountId, appId: app })).status).toBe(404); // not showing it
    await patch(joe, "/v1/me", { showApps: true });
    expect((await profile(eva, joe)).json.apps).toMatchObject([{ id: app, get: "ask" }]);
    await post(eva, "/v1/friends/asks", { personId: joe.accountId, appId: app });
    expect((await profile(eva, joe)).json.apps[0].get).toBe("asked");
    const [ask] = (await page(joe)).asks;
    expect(ask).toMatchObject({ id: eva.accountId, app: { id: app } });
    expect((await post(eva, `/v1/friends/asks/${ask!.askId}`, { share: true })).status).toBe(404); // not hers to answer
    await post(joe, `/v1/friends/asks/${ask!.askId}`, { share: true });
    expect((await profile(eva, joe)).json.apps[0].get).toBe("have");
    const e = await open(eva, app);
    expect(await list(e, "photos")).toEqual([]);
    expect((await get(eva, "/v1/connections/requests")).json.incoming).toMatchObject([{ id: joe.accountId, appId: app }]);
  });

  it("friends who show the app are easy to find in it, in Lineform's screen only", async () => {
    const [joe, you, eva] = [await signIn("joe"), await signIn("you"), await signIn("eva")];
    const app = await makeApp(joe, "connections", SNAPS);
    for (const u of [you, eva]) await accept(u, await link(joe, app), { connectUs: false });
    await befriend(you, eva);
    const shell = async () => ((await get(you, `/v1/apps/${app}/people`)).json.people as Json[]).map((p) => p.id);
    expect(await shell()).not.toContain(eva.accountId); // she hasn't shown her apps
    const marked = async () => ((await get(you, `/v1/apps/${app}/people`)).json.people as Json[]).filter((p) => p.friend).map((p) => p.id);
    expect(await marked()).toEqual([]);
    // Sharing it with her answers the same as if she didn't have it.
    const again = await post(you, `/v1/apps/${app}/members`, { accountId: eva.accountId, role: "member" });
    expect([again.status, again.json]).toEqual([201, { invited: true }]);
    // For her it's an invitation to connect.
    const waiting = (await get(eva, "/v1/invitations")).json.incoming as Json[];
    expect(waiting).toMatchObject([{ alreadyIn: true, connectUs: true, from: { id: you.accountId } }]);
    await post(eva, `/v1/invitations/${waiting[0]!.id}`, { accept: false });
    await patch(eva, "/v1/me", { showApps: true });
    expect(await shell()).toContain(eva.accountId);
    expect(await marked()).toEqual([eva.accountId]); // the screen lists friends first
    expect(((await call("GET", "/v1/members", { token: await open(you, app) })).json.members as Json[]).map((m) => m.id)).not.toContain(eva.accountId);
    // Even once the app can see her, it isn't told she's a friend.
    await post(you, "/v1/connections/requests", { to: eva.accountId, appId: app });
    await post(eva, `/v1/connections/requests/${you.accountId}/accept?app=${app}`);
    const seen = ((await call("GET", "/v1/members", { token: await open(you, app) })).json.members as Json[]).find((m) => m.id === eva.accountId);
    expect(seen).toMatchObject({ connection: "connected" });
    expect(seen).not.toHaveProperty("friend");
  });

  it("a reported profile goes to Lineform only, which can clear it", async () => {
    const [joe, eva] = [await signIn("joe"), await signIn("eva")];
    await befriend(joe, eva);
    await patch(joe, "/v1/me", { about: "rude" });
    expect((await post(await signIn("stranger"), `/v1/profiles/${joe.accountId}/reports`, { reason: "spam" })).status).toBe(404);
    expect((await post(eva, `/v1/profiles/${joe.accountId}/reports`, { reason: "inappropriate" })).status).toBe(201);
    expect((await get(joe, "/v1/reports")).json.reports).toEqual([]);
    const m = (await call("POST", "/v1/auth/dev-login", { body: { email: "mod@lineform.test", surface: "ios" } })).json;
    const mod = { token: m.token, accountId: m.accountId, email: "" } as User;
    const r = ((await get(mod, "/v1/reports")).json.reports as Json[]).find((x) => x.person.id === joe.accountId)!;
    expect(r).toMatchObject({ app: null, item: { collection: "profile", data: { about: "rude" } } });
    expect((await post(mod, `/v1/reports/${r.id}`, { action: "remove_person" })).status).toBe(400);
    await post(mod, `/v1/reports/${r.id}`, { action: "remove_item" });
    expect((await profile(eva, joe)).json.about).toBe(null);
  });
});
