import { describe, expect, it } from "vitest";
import { answer, call, invitations, signIn } from "./helpers";
import { accept, add, CARD, del, link, list, makeApp, open, patch, server, SNAPS, type Json, type User } from "./sharing-helpers";

// Sharing kinds, "on", "sent", "edit" and "Connect us" (ADR-034, docs/people.md). You and Joe are connected, Joe
// and Eva are, you and Eva aren't.
/** Joe made the app and shared it with you and with Eva. */
async function friends(collections: Json = SNAPS, extra: Json = CARD) {
  const [you, joe, eva] = [await signIn("you"), await signIn("joe"), await signIn("eva")];
  const app = await makeApp(joe, "connections", collections, extra);
  await accept(you, await link(joe, app));
  await accept(eva, await link(joe, app));
  return { app, you, joe, eva, y: await open(you, app), j: await open(joe, app), e: await open(eva, app) };
}

describe("friends: comments (on)", () => {
  it("whoever sees the photo sees everything on it, and nobody else does", async () => {
    const { y, j, e } = await friends();
    const joes = (await add(j, "photos", { text: "bike" })).json;
    const evas = (await add(e, "photos", { text: "sunset" })).json;
    expect(await list(y, "photos")).toEqual(["bike"]);

    const comment = await add(e, "comments", { text: "jealous", _on: joes.id });
    expect(comment.status).toBe(201);
    expect(comment.json.on).toBe(joes.id);
    await add(j, "comments", { text: "nice sunset", _on: evas.id });
    // You and Eva aren't connected, but you both see Joe's photo. You can't see Eva's, so nor Joe's comment on it.
    expect(await list(y, "comments")).toEqual(["jealous"]);
    expect(await list(y, "comments", { where: { on: joes.id } })).toEqual(["jealous"]);
    expect(await list(y, "comments", { where: { on: evas.id } })).toEqual([]);
    expect(await list(j, "comments")).toEqual(["jealous", "nice sunset"]);

    // A step further: a like on the comment follows the photo too.
    expect((await add(y, "likes", { text: "like", _on: comment.json.id })).status).toBe(201);
    expect(await list(e, "likes")).toEqual(["like"]);
  });

  it("you can't comment on what you can't see, or move or misplace a comment", async () => {
    const { y, j, e } = await friends();
    const evas = (await add(e, "photos", { text: "sunset" })).json;
    const joes = (await add(j, "photos", { text: "bike" })).json;
    expect((await add(y, "comments", { text: "hi", _on: evas.id })).status).toBe(404);
    expect((await call("PUT", "/v1/data/comments/mine", { token: y, body: { text: "hi", _on: evas.id } })).status).toBe(404);
    expect((await add(y, "comments", { text: "hi" })).status).toBe(400);
    expect((await add(y, "comments", { text: "hi", on: joes.id })).status).toBe(400);
    expect((await add(y, "photos", { text: "hi", _on: joes.id })).status).toBe(400);
    const mine = (await add(y, "comments", { text: "hi", _on: joes.id })).json;
    expect((await patch(y, "comments", mine.id, { _on: evas.id })).status).toBe(400);
    expect((await patch(y, "comments", mine.id, { text: "hello" })).json).toMatchObject({ text: "hello", on: joes.id });
  });

  it("the author changes a comment; the photo's author can delete it; deleting the photo deletes what's on it", async () => {
    const { app, y, j, e } = await friends();
    const photo = (await add(j, "photos", { text: "bike" })).json;
    const c = (await add(e, "comments", { text: "jealous", _on: photo.id })).json;
    await add(j, "likes", { text: "like", _on: c.id });
    expect((await patch(j, "comments", c.id, { text: "changed" })).status).toBe(403);
    expect((await del(y, "comments", c.id)).status).toBe(403);
    expect((await del(j, "comments", c.id)).status).toBe(204);
    expect(await server(j, app, "count", "likes")).toBe(0);

    await add(e, "comments", { text: "again", _on: photo.id });
    await del(j, "photos", photo.id);
    expect(await server(j, app, "count", "comments")).toBe(0);
  });

  it("disconnecting hides things both ways at once, comments included", async () => {
    const { app, you, joe, y, j } = await friends();
    const photo = (await add(j, "photos", { text: "bike" })).json;
    await add(j, "comments", { text: "mine", _on: photo.id });
    await add(y, "photos", { text: "lake" });
    expect((await call("DELETE", `/v1/connections/${joe.accountId}/apps/${app}`, { token: you.token })).status).toBe(204);
    expect(await list(y, "photos")).toEqual(["lake"]);
    expect(await list(y, "comments")).toEqual([]);
    expect(await list(j, "photos")).toEqual(["bike"]);
  });
});

describe("friends: messages (sent)", () => {
  it("only the people it's sent to see it, by any route", async () => {
    const { app, you, joe, eva, y, j, e } = await friends();
    const chat = (await add(y, "chats", { text: "trip", _to: [joe.accountId] })).json;
    expect(chat.to).toEqual([joe.accountId]);
    const msg = (await add(j, "messages", { text: "I'll drive", _on: chat.id })).json;
    expect(await list(y, "messages")).toEqual(["I'll drive"]);

    // Eva is Joe's friend, but it wasn't sent to her.
    expect(await list(e, "chats")).toEqual([]);
    expect(await list(e, "messages")).toEqual([]);
    expect(await list(e, "messages", { where: { on: chat.id } })).toEqual([]);
    expect((await call("GET", `/v1/data/chats/${chat.id}`, { token: e })).status).toBe(404);
    expect((await call("GET", `/v1/data/messages/${msg.id}`, { token: e })).status).toBe(404);
    expect((await add(e, "messages", { text: "me too", _on: chat.id })).status).toBe(404);
    expect((await patch(e, "chats", chat.id, { _to: [joe.accountId, eva.accountId] })).status).toBe(404);
    expect((await call("PUT", `/v1/data/chats/${chat.id}`, { token: e, body: { text: "x" } })).status).toBe(403);
    expect((await del(e, "messages", msg.id)).status).toBe(404);

    // Library cards and a server's per-person view follow the same rule; the server itself sees everything.
    const card = async (u: User) => (await call("GET", "/v1/cards?date=2026-12-26", { token: u.token })).json.cards.find((c: Json) => c.appId === app).data;
    expect((await card(eva)).messages).toEqual([]);
    expect((await card(eva)).chats).toEqual([]);
    expect((await card(joe)).messages.map((m: Json) => m.text)).toEqual(["I'll drive"]);
    expect((await server(e, app, "query", "messages", {}, eva.accountId)).items).toEqual([]);
    expect(await server(e, app, "get", "chats", chat.id, eva.accountId)).toBeNull();
    expect(await server(e, app, "count", "messages", {}, eva.accountId)).toBe(0);
    expect(await server(e, app, "count", "messages", {}, you.accountId)).toBe(1);
    expect(await server(e, app, "count", "messages")).toBe(1);
  });

  it("goes only to friends, and only the sender changes who; others can take themselves off", async () => {
    const { app, you, joe, eva, y, j, e } = await friends();
    expect((await add(y, "chats", { text: "hi", _to: [eva.accountId] })).status).toBe(403); // not connected
    const stranger = await signIn("stranger");
    expect((await add(y, "chats", { text: "hi", _to: [stranger.accountId] })).status).toBe(403);
    expect((await add(y, "photos", { text: "hi", _to: [joe.accountId] })).status).toBe(400);
    expect((await add(y, "chats", { text: "hi", to: [joe.accountId] })).status).toBe(400);

    // Joe knows both. Anyone he adds sees what's already there.
    const chat = (await add(j, "chats", { text: "trip", _to: [you.accountId] })).json;
    await add(y, "messages", { text: "hey", _on: chat.id });
    expect((await patch(y, "chats", chat.id, { _to: [you.accountId, eva.accountId] })).status).toBe(403);
    expect((await patch(y, "chats", chat.id, { text: "renamed" })).status).toBe(403);
    expect((await patch(j, "chats", chat.id, { _to: [you.accountId, eva.accountId] })).json.to.sort()).toEqual([you.accountId, eva.accountId].sort());
    expect(await list(e, "messages")).toEqual(["hey"]);

    // You leave: you can't take Eva with you, and you stop seeing it.
    expect((await patch(y, "chats", chat.id, { _to: [] })).status).toBe(403);
    expect((await patch(y, "chats", chat.id, { _to: [eva.accountId] })).status).toBe(200);
    expect(await list(y, "chats")).toEqual([]);
    expect(await list(y, "messages")).toEqual([]);

    // Disconnecting doesn't take back a chat, but nothing new can be sent.
    await call("DELETE", `/v1/connections/${eva.accountId}/apps/${app}`, { token: joe.token });
    expect(await list(e, "chats")).toEqual(["trip"]);
    expect((await patch(j, "chats", chat.id, { text: "still here", _to: [eva.accountId] })).status).toBe(200);
    expect((await add(j, "chats", { text: "new", _to: [eva.accountId] })).status).toBe(403);
  });
});

describe('"edit": "anyone"', () => {
  it("lets anyone who sees an item change it, and nobody else", async () => {
    const { y, j, e } = await friends();
    const album = (await add(j, "albums", { text: "trip" })).json;
    expect((await patch(y, "albums", album.id, { text: "lake trip" })).json).toMatchObject({ text: "lake trip", ownerId: album.ownerId });
    const evas = (await add(e, "albums", { text: "eva" })).json;
    expect((await patch(y, "albums", evas.id, { text: "x" })).status).toBe(404);
    expect((await del(y, "albums", evas.id)).status).toBe(404);
    expect((await del(y, "albums", album.id)).status).toBe(204);
    // Without it, only whoever added it, and in a connections app not even the app's owner.
    const photo = (await add(y, "photos", { text: "mine" })).json;
    expect((await patch(j, "photos", photo.id, { text: "x" })).status).toBe(403);
  });

  it("groups: roommates change each other's chores; another household can't see them", async () => {
    const [you, joe, eva] = [await signIn("you"), await signIn("joe"), await signIn("eva")];
    const app = await makeApp(you, "groups", { chores: { access: "shared", edit: "anyone" }, notes: { access: "sent" } });
    const y = await open(you, app);
    await accept(joe, await link(you, app));
    await accept(eva, await link(you, app, { ownSpace: true }));
    const [j, e] = [await open(joe, app), await open(eva, app)];
    const chore = (await add(y, "chores", { text: "dishes" })).json;
    expect((await patch(j, "chores", chore.id, { done: true })).status).toBe(200);
    expect(await list(e, "chores")).toEqual([]);
    expect((await patch(e, "chores", chore.id, { done: false })).status).toBe(404);
    // Sending works within the group only.
    expect((await add(y, "notes", { text: "psst", _to: [joe.accountId] })).status).toBe(201);
    expect((await add(y, "notes", { text: "psst", _to: [eva.accountId] })).status).toBe(403);
    // Roommates know each other on Lineform, but there's nothing to connect in the app.
    const people = (await call("GET", `/v1/apps/${app}/people`, { token: joe.token })).json;
    expect(people).toMatchObject({ connections: false, connectUs: false });
  });
});

describe("Connect us", () => {
  it("either person can turn it off", async () => {
    const [you, joe, eva, max] = [await signIn("you"), await signIn("joe"), await signIn("eva"), await signIn("max")];
    const app = await makeApp(joe, "connections", SNAPS);
    await add(await open(joe, app), "photos", { text: "bike" });

    const on = await link(joe, app);
    expect((await call("GET", `/v1/invites/${on}`, { token: you.token })).json).toMatchObject({ connectUs: true });
    await accept(you, on);
    expect(await list(await open(you, app), "photos")).toEqual(["bike"]);

    await accept(eva, on, { connectUs: false }); // the joiner says no
    expect(await list(await open(eva, app), "photos")).toEqual([]);

    const off = await link(joe, app, { connectUs: false }); // the sharer says no
    expect((await call("GET", `/v1/invites/${off}`, { token: max.token })).json).toMatchObject({ connectUs: false });
    await accept(max, off, { connectUs: true });
    expect(await list(await open(max, app), "photos")).toEqual([]);
  });

  it("a link connects someone who already has the app", async () => {
    const { app, you, eva, y } = await friends();
    const evas = await link(eva, app);
    expect((await call("GET", `/v1/invites/${evas}`, { token: you.token })).json).toMatchObject({ alreadyIn: "member", connectUs: true });
    expect((await accept(you, evas)).json).toMatchObject({ alreadyIn: true, connected: true });
    await add(await open(eva, app), "photos", { text: "sunset" });
    expect(await list(y, "photos")).toEqual(["sunset"]);
    expect((await accept(you, evas)).json).toMatchObject({ alreadyIn: true }); // again: nothing more to do
    // Your own link does nothing for you.
    expect((await call("GET", `/v1/invites/${evas}`, { token: eva.token })).json.connectUs).toBe(false);
  });

  it("accepting an invitation connects you, unless either of you leaves that off", async () => {
    const [joe, max, ann, ben] = [await signIn("joe"), await signIn("max"), await signIn("ann"), await signIn("ben")];
    const app = await makeApp(joe, "connections", SNAPS);
    await add(await open(joe, app), "photos", { text: "bike" });
    const ask = (u: User, connectUs = true) => call("POST", `/v1/apps/${app}/members`, { token: joe.token, body: { email: u.email, role: "member", connectUs } });
    await ask(max);
    expect((await invitations(max)).incoming).toMatchObject([{ connectUs: true, alreadyIn: false }]);
    await answer(max, app);
    expect(await list(await open(max, app), "photos")).toEqual(["bike"]);
    await ask(ann);
    await answer(ann, app, true, { connectUs: false });
    expect(await list(await open(ann, app), "photos")).toEqual([]);
    await ask(ben, false);
    expect((await invitations(ben)).incoming).toMatchObject([{ connectUs: false }]);
    await answer(ben, app);
    expect(await list(await open(ben, app), "photos")).toEqual([]);
  });

  it("requests count in one app only", async () => {
    const [joe, a, b] = [await signIn("joe"), await signIn("ann"), await signIn("ben")];
    const apps = [await makeApp(joe, "connections", SNAPS, { findPeople: "everyone" }), await makeApp(joe, "connections", SNAPS, { findPeople: "everyone" })];
    for (const app of apps) for (const u of [a, b]) await accept(u, await link(joe, app));
    for (const app of apps) expect((await call("POST", "/v1/connections/requests", { token: a.token, body: { to: b.accountId, appId: app } })).json.status).toBe("requested");
    const status = async (app: string) => ((await call("GET", `/v1/apps/${app}/people`, { token: b.token })).json.people as Json[]).find((p) => p.id === a.accountId)!.connection;
    await call("POST", `/v1/connections/requests/${a.accountId}/accept?app=${apps[0]}`, { token: b.token });
    expect([await status(apps[0]!), await status(apps[1]!)]).toEqual(["connected", "incoming"]);
  });
});

describe("the app's server", () => {
  it("writes on and to, and sees as a person only by that person's role", async () => {
    const { app, you, joe, y, e } = await friends();
    const photo = await server(y, app, "insert", "photos", { text: "auto" }, { as: joe.accountId });
    expect(await server(y, app, "insert", "comments", { text: "bot" }, { on: photo.id, as: joe.accountId })).toMatchObject({ on: photo.id });
    expect(await list(e, "comments")).toEqual(["bot"]);
    expect((await server(y, app, "insert", "comments", { text: "bot" })).failed).toMatch(/belong to one in "photos"/);
    const chat = await server(y, app, "insert", "chats", { text: "match" }, { as: joe.accountId, to: [you.accountId] });
    expect(chat.to).toEqual([you.accountId]);
    expect(await list(y, "chats")).toEqual(["match"]);
    expect((await server(y, app, "query", "photos", {}, "nobody")).failed).toMatch(/isn't in this app/);
  });
});

describe("old sharing names", () => {
  it("still work", async () => {
    const [joe, you] = [await signIn("joe"), await signIn("you")];
    for (const [old, now] of [["friends", { connections: true, connectUs: true }], ["circles", { connections: true, connectUs: true }], ["together", { connections: false }], ["pairs", { connections: true, connectUs: false }]] as const) {
      const app = await makeApp(joe, old, SNAPS);
      await accept(you, await link(joe, app));
      expect((await call("GET", `/v1/apps/${app}/people`, { token: you.token })).json).toMatchObject(now);
    }
  });
});
