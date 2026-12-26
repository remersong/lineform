import { describe, expect, it } from "vitest";
import { answer, call, signIn } from "./helpers";
import { accept, add, CARD, link, list, makeApp, open, patch, server, SNAPS, type Json, type User } from "./sharing-helpers";

// Finding people, being introduced, blocking and reporting (ADR-035).
const names = async (token: string) => ((await call("GET", "/v1/members", { token })).json.members as Json[]).filter((m) => !m.isYou).map((m) => m.name.split("-")[0]).sort();
const member = async (token: string, id: string) => ((await call("GET", "/v1/members", { token })).json.members as Json[]).find((m) => m.id === id);
const ask = (u: User, to: User, appId: string) => call("POST", "/v1/connections/requests", { token: u.token, body: { to: to.accountId, appId } });
const block = (u: User, who: User) => call("POST", "/v1/blocks", { token: u.token, body: { personId: who.accountId } });
const cards = async (u: User, app: string) => (await call("GET", "/v1/cards?date=2026-12-26", { token: u.token })).json.cards.find((c: Json) => c.appId === app).data;

/** Joe made it and shared it with you and Eva. You and Eva aren't connected. */
async function trio(sharing: unknown = "connections", extra: Json = {}, collections: Json = SNAPS) {
  const [you, joe, eva] = [await signIn("you"), await signIn("joe"), await signIn("eva")];
  const app = await makeApp(joe, sharing, collections, { ...CARD, ...extra });
  await accept(you, await link(joe, app));
  await accept(eva, await link(joe, app));
  return { app, you, joe, eva, y: await open(you, app), j: await open(joe, app), e: await open(eva, app) };
}

describe("finding people", () => {
  it("connections apps list only your connections, and you can't ask someone you can't find", async () => {
    const { app, you, eva, y, j, e } = await trio();
    expect(await names(y)).toEqual(["joe"]);
    expect(await names(j)).toEqual(["eva", "you"]);
    expect(((await call("GET", `/v1/apps/${app}/people`, { token: you.token })).json.people as Json[]).map((p) => p.id)).not.toContain(eva.accountId);
    expect((await ask(you, eva, app)).status).toBe(404);
    // Eva turns up once she's behind something you can see.
    const photo = (await add(j, "photos", { text: "bike" })).json;
    await add(e, "comments", { text: "nice", _on: photo.id });
    expect(await names(y)).toEqual(["eva", "joe"]);
    expect(await names(e)).toEqual(["joe"]);
    expect((await ask(you, eva, app)).json.status).toBe("requested");
    expect(await names(e)).toEqual(["joe", "you"]); // she can see who's asking
  });

  it("suggestions and the whole list are the developer's choice", async () => {
    const a = await trio("connections", { findPeople: "suggestions" });
    expect(await member(a.y, a.eva.accountId)).toMatchObject({ connection: "none", mutual: 1 });
    const lone = await signIn("lone");
    await accept(lone, await link(a.joe, a.app, { connectUs: false }));
    expect(await names(a.y)).toEqual(["eva", "joe"]); // no friends in common with lone
    expect(await names(await open(lone, a.app))).toEqual([]);

    const b = await trio("connections", { findPeople: "everyone" });
    expect(await names(b.y)).toEqual(["eva", "joe"]);
    const old = await trio("circles");
    expect(await names(old.y)).toEqual(["eva", "joe"]); // as it was when they were made
  });

  it("everyone apps can turn the list off", async () => {
    const { y, e } = await trio("everyone", { findPeople: "none" });
    expect(await names(y)).toEqual([]);
    await add(e, "photos", { text: "hi" });
    expect(await names(y)).toEqual(["eva"]);
  });

  it("cards' people lists follow the same rule", async () => {
    const { app, you } = await trio("connections", { card: { data: { people: { members: true } } } });
    expect((await cards(you, app)).people.map((p: Json) => p.name.split("-")[0]).sort()).toEqual(["joe", "you"]);
  });
});

describe("introduced by an app", () => {
  it("tells both people once, and either can undo it", async () => {
    const { app, you, eva, y } = await trio();
    await server(y, app, "peopleConnect", you.accountId, eva.accountId);
    const told = async (u: User) => (await call("GET", "/v1/connections/introductions", { token: u.token })).json.introductions as Json[];
    expect(await told(you)).toMatchObject([{ appId: app, app: "Snaps", id: eva.accountId }]);
    expect(await told(eva)).toMatchObject([{ id: you.accountId }]);
    await call("DELETE", `/v1/connections/introductions/${app}/${eva.accountId}`, { token: you.token });
    expect(await told(you)).toEqual([]);
    expect(await told(eva)).toHaveLength(1);
    await server(y, app, "peopleConnect", you.accountId, eva.accountId); // already connected: nothing new to say
    expect(await told(you)).toEqual([]);
    await call("DELETE", `/v1/connections/${you.accountId}/apps/${app}`, { token: eva.token });
    expect(await told(eva)).toEqual([]);
  });
});

describe("blocking", () => {
  it("friends: hides both people from each other by every route, comments and likes on them included", async () => {
    const { app, you, joe, eva, y, j, e } = await trio();
    const photo = (await add(j, "photos", { text: "bike" })).json;
    const hers = (await add(e, "comments", { text: "eva says", _on: photo.id })).json;
    await add(y, "comments", { text: "you say", _on: photo.id });
    await add(j, "likes", { text: "joe likes it", _on: hers.id });
    const chat = (await add(j, "chats", { text: "trip", _to: [you.accountId, eva.accountId] })).json;
    await add(e, "messages", { text: "eva here", _on: chat.id });
    expect(await list(y, "messages")).toEqual(["eva here"]);

    expect((await block(you, eva)).status).toBe(201);
    expect(await list(y, "comments")).toEqual(["you say"]);
    expect(await list(e, "comments")).toEqual(["eva says"]);
    expect(await list(j, "comments")).toEqual(["eva says", "you say"]);
    expect(await list(y, "likes")).toEqual([]); // Joe's like was on her comment
    expect(await list(e, "likes")).toEqual(["joe likes it"]);
    expect(await list(y, "messages")).toEqual([]);
    expect((await call("GET", `/v1/data/comments/${hers.id}`, { token: y })).status).toBe(404);
    expect((await add(y, "likes", { text: "x", _on: hers.id })).status).toBe(404);
    expect((await cards(you, app)).comments.map((c: Json) => c.text)).toEqual(["you say"]);
    expect(await server(y, app, "count", "comments", {}, you.accountId)).toBe(1);
    expect(await server(y, app, "peopleBlocked", you.accountId)).toEqual([eva.accountId]);
    expect(await names(y)).toEqual(["joe"]);
    expect(await names(e)).toEqual(["joe"]);

    // Nothing connects them: asking, an app's server, or a link. She gets the same answer as for a stranger.
    expect((await ask(eva, you, app)).json.error.message).toBe((await ask(eva, await signIn("stranger"), app)).json.error.message);
    await server(y, app, "peopleConnect", you.accountId, eva.accountId);
    expect((await call("GET", `/v1/invites/${await link(eva, app)}`, { token: you.token })).json.connectUs).toBe(false);
    expect((await call("GET", `/v1/connections/introductions`, { token: eva.token })).json.introductions).toEqual([]);

    // Unblocking shows shared places again, without reconnecting anyone.
    expect((await call("GET", "/v1/blocks", { token: you.token })).json.blocked).toHaveLength(1);
    expect((await call("GET", "/v1/blocks", { token: eva.token })).json.blocked).toEqual([]);
    expect((await call("DELETE", `/v1/blocks/${you.accountId}`, { token: eva.token })).status).toBe(404);
    expect((await call("DELETE", `/v1/blocks/${eva.accountId}`, { token: you.token })).status).toBe(204);
    expect(await list(y, "comments")).toEqual(["eva says", "you say"]);
    expect(joe.accountId).toBeTruthy();
  });

  it("ends connections in every app", async () => {
    const { app, you, joe, y, j } = await trio();
    const other = await makeApp(you, "connections", SNAPS);
    await accept(joe, await link(you, other));
    await add(await open(joe, other), "photos", { text: "in the other app" });
    await add(j, "photos", { text: "bike" });
    await block(joe, you);
    expect(await list(y, "photos")).toEqual([]);
    expect(await list(await open(you, other), "photos")).toEqual([]);
    expect((await call("GET", "/v1/connections", { token: you.token })).json.connections).toEqual([]);
    await call("DELETE", `/v1/blocks/${you.accountId}`, { token: joe.token });
    expect(await list(y, "photos")).toEqual([]);
    expect(app).toBeTruthy();
  });

  it("everyone apps hide it too, but a group's list stays whole", async () => {
    const a = await trio("everyone");
    await add(a.e, "photos", { text: "hers" });
    await add(a.y, "photos", { text: "yours" });
    await block(a.you, a.eva);
    expect([await list(a.y, "photos"), await list(a.e, "photos"), await list(a.j, "photos")]).toEqual([["yours"], ["hers"], ["hers", "yours"]]);
    expect((await add(a.e, "chats", { text: "hi", _to: [a.you.accountId] })).status).toBe(403);

    const g = await trio("groups", { card: undefined });
    const chore = (await add(g.e, "albums", { text: "dishes" })).json;
    await add(g.e, "chats", { text: "psst", _to: [g.you.accountId] });
    await block(g.you, g.eva);
    expect(await list(g.y, "albums")).toEqual(["dishes"]);
    expect((await patch(g.y, "albums", chore.id, { done: true })).status).toBe(200);
    expect(await names(g.y)).toEqual(["eva", "joe"]);
    expect(await list(g.y, "chats")).toEqual([]); // messages are between people, not the group's
  });

  it("only people you share something with, and adding by email doesn't get around it", async () => {
    const [you, joe] = [await signIn("you"), await signIn("joe")];
    expect((await block(you, joe)).status).toBe(404);
    expect((await block(you, you)).status).toBe(400);
    const app = await makeApp(joe, "connections", SNAPS);
    await accept(you, await link(joe, app));
    await block(you, joe);
    const other = await makeApp(joe, "connections", SNAPS);
    expect((await call("POST", `/v1/apps/${other}/members`, { token: joe.token, body: { email: you.email, role: "member" } })).status).toBe(404);
  });
});

describe("reporting", () => {
  const report = (u: User, app: string, body: Json) => call("POST", `/v1/apps/${app}/reports`, { token: u.token, body: { reason: "spam", ...body } });
  const inbox = async (u: User) => (await call("GET", "/v1/reports", { token: u.token })).json as { moderator: boolean; reports: Json[] };
  const act = (u: User, id: string, action: string) => call("POST", `/v1/reports/${id}`, { token: u.token, body: { action } });
  const moderator = async () => {
    const r = await call("POST", "/v1/auth/dev-login", { body: { email: "mod@lineform.test", surface: "ios" } });
    return { token: r.json.token, accountId: r.json.accountId, email: "mod@lineform.test" } as User;
  };

  it("goes to the app's owner without your name, and to Lineform; the owner can remove the item", async () => {
    const { app, you, joe, eva, y, j, e } = await trio();
    const photo = (await add(j, "photos", { text: "bike" })).json;
    const c = (await add(e, "comments", { text: "rude", _on: photo.id })).json;
    expect((await report(you, app, { personId: eva.accountId, item: { collection: "comments", id: c.id }, details: "Not OK" })).status).toBe(201);
    await patch(e, "comments", c.id, { text: "innocent" }); // too late: the report has a copy

    const [mine] = (await inbox(joe)).reports;
    expect(mine).toMatchObject({ app: { id: app }, person: { id: eva.accountId }, reason: "spam", details: "Not OK", item: { collection: "comments", data: { text: "rude" } } });
    expect(JSON.stringify(mine)).not.toContain(you.accountId);
    expect(mine).not.toHaveProperty("reportedBy");
    expect((await inbox(eva)).reports).toEqual([]);
    expect((await inbox(you)).reports).toEqual([]);
    expect((await act(you, mine!.id, "remove_item")).status).toBe(404);

    expect((await act(joe, mine!.id, "remove_item")).status).toBe(200);
    expect(await list(j, "comments")).toEqual([]);
    expect((await inbox(joe)).reports).toEqual([]);
    const mod = await moderator();
    const theirs = (await inbox(mod)).reports.find((r) => r.id === mine!.id);
    expect(theirs).toMatchObject({ status: "item_removed", reportedBy: you.email.split("@")[0] });
    await act(mod, mine!.id, "dismiss");
    expect((await inbox(mod)).reports.some((r) => r.id === mine!.id)).toBe(false);
    expect(y).toBeTruthy();
  });

  it("removing someone keeps links from letting them back in; an admin can", async () => {
    const { app, you, joe, eva } = await trio();
    const invite = await link(joe, app);
    await report(you, app, { personId: joe.accountId }); // about the maker: only Lineform sees it
    expect((await inbox(joe)).reports).toEqual([]);
    const mod = await moderator();
    const about = (await inbox(mod)).reports.find((r) => r.app.id === app)!;
    expect(about).toMatchObject({ aboutMakers: true });
    expect((await act(mod, about.id, "remove_person")).status).toBe(403); // they own it

    const list = await report(joe, app, { personId: eva.accountId, reason: "harassment" });
    expect(list.status).toBe(201);
    const r = (await inbox(joe)).reports[0]!;
    expect((await act(joe, r.id, "remove_item")).status).toBe(400);
    expect((await act(joe, r.id, "remove_person")).status).toBe(200);
    expect((await call("POST", `/v1/apps/${app}/launch`, { token: eva.token, body: {} })).status).toBe(404);
    expect((await accept(eva, invite)).status).toBe(403);
    expect((await call("POST", `/v1/apps/${app}/members`, { token: joe.token, body: { email: eva.email, role: "member" } })).status).toBe(201);
    expect((await answer(eva, app)).status).toBe(200);
    expect((await call("POST", `/v1/apps/${app}/launch`, { token: eva.token, body: {} })).status).toBe(200);
  });

  it("you can only report what you can see", async () => {
    const { app, you, eva, e } = await trio();
    const hidden = (await add(e, "photos", { text: "private-ish" })).json;
    expect((await report(you, app, { personId: eva.accountId, item: { collection: "photos", id: hidden.id } })).status).toBe(404);
    expect((await report(await signIn("outsider"), app, { personId: eva.accountId })).status).toBe(404);
    expect((await report(you, app, { personId: you.accountId })).status).toBe(400);
  });
});
