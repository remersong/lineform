import { env, exports } from "cloudflare:workers";
import { parseManifest } from "@lineform/contracts";
import { describe, expect, it } from "vitest";
import { forgetGuests } from "../src/guests";
import { addMember, BASE, call, signIn } from "./helpers";
import { add, del, type Json, makeApp, open, openOnly, patch, server, type User } from "./sharing-helpers";

const ITEMS = {
  items: { access: "shared", guests: { see: true, change: ["low", "count"] } },
  costs: { access: "shared" },
  notes: { access: "private" },
  requests: { access: "collect", guests: { add: true } },
  lists: { access: "private", guests: { add: true } },
  board: { access: "shared", guests: { see: true, add: true } },
  guide: { access: "readonly", guests: { see: true } },
  comments: { on: "board", guests: { see: true, add: true } },
  log: { access: "shared", write: "server", guests: { see: true } },
};
const makeLink = (by: User, appId: string, body: Json = {}) => call("POST", `/v1/apps/${appId}/guest-links`, { token: by.token, body: { name: "Cleaners", ...body } });
const tokenOf = (link: Json) => link.json.url.split("/g/")[1] as string;
const visit = (token: string, key?: string) => call("POST", "/v1/guest/open", { body: { token, ...(key && { key }) } });
const enter = (token: string, body: Json) => call("POST", "/v1/guest/enter", { body: { token, ...body } });
const all = async (t: string, c: string) => call("POST", `/v1/data/${c}/query`, { token: t, body: {} });

async function setUp(collections: Json = ITEMS, extra: Json = {}, code?: string) {
  const owner = await signIn("owner");
  const appId = await makeApp(owner, undefined, collections, extra, code);
  return { owner, appId, o: await open(owner, appId) };
}

describe("lineform.json", () => {
  const problem = (collections: Json, extra: Json = {}) => {
    const r = parseManifest(JSON.stringify({ name: "A", collections, ...extra }));
    return r.ok ? null : r.error;
  };
  it("takes settings that make sense, and says what's wrong with the rest", () => {
    expect(problem(ITEMS)).toBeNull();
    expect(problem({ a: { access: "private", guests: { see: true } } })).toContain("only ever see what they added");
    expect(problem({ a: { access: "shared", guests: { change: ["low"] } } })).toContain('"see": true');
    expect(problem({ a: { access: "sent", guests: { add: true } } })).toContain("people with accounts");
    expect(problem({ a: { access: "readonly", guests: { see: true, add: true } } })).toContain("only admins write");
    expect(problem({ a: { access: "shared", write: "server", guests: { see: true, add: true } } })).toContain("only the server writes");
    expect(problem({ a: { access: "shared", guests: {} } })).toContain("say what they can do");
    expect(problem({ a: { access: "shared" }, b: { on: "a", guests: { see: true } } })).toContain('"a"');
    expect(problem({ a: { access: "shared", guests: { add: true } }, b: { on: "a", guests: { see: true } } })).toContain("can't see");
    expect(problem({ a: { access: "shared", guests: { see: true } } }, { sharing: "connections" })).toContain("connections app");
  });
});

describe("an open link", () => {
  it("lets someone straight in, and remembers them", async () => {
    const { owner, appId } = await setUp();
    const link = await makeLink(owner, appId);
    expect(link.status).toBe(201);
    const first = await visit(tokenOf(link));
    expect(first.json).toMatchObject({ step: "in", app: { name: "Snaps" }, user: { displayName: null }, env: "prod" });
    const again = await visit(tokenOf(link), first.json.key);
    expect(again.json.user.id).toBe(first.json.user.id);
    expect(again.json.key).toBeUndefined();
    expect((await visit(tokenOf(link))).json.user.id).not.toBe(first.json.user.id);
    expect((await exports.default.fetch(new Request(first.json.bundle.baseUrl))).status).toBe(200);
  });

  it("needs an app that's open to guests, and an admin to make it", async () => {
    const { owner, appId } = await setUp({ items: { access: "shared" } });
    expect((await makeLink(owner, appId)).status).toBe(409);
    const open = await setUp();
    const member = await signIn("member");
    await addMember(open.owner, open.appId, member);
    expect((await makeLink(member, open.appId)).status).toBe(403);
    expect((await call("GET", `/v1/apps/${open.appId}/guests`, { token: member.token })).status).toBe(403);
    expect((await makeLink(await signIn("stranger"), open.appId)).status).toBe(404);
    expect((await visit("lf_gln_nothing")).status).toBe(404);
  });
});

describe("what guests can do", () => {
  it("see and change only what the app says", async () => {
    const { owner, appId, o } = await setUp();
    const g = (await visit(tokenOf(await makeLink(owner, appId)))).json;
    const t = g.appToken as string;
    const soap = (await add(o, "items", { text: "Soap", low: false, count: 3 })).json;
    await add(o, "costs", { text: "secret" });

    expect((await all(t, "items")).json.items).toHaveLength(1);
    const low = await patch(t, "items", soap.id, { low: true });
    expect(low.json).toMatchObject({ text: "Soap", low: true, ownerId: owner.accountId, _guest: { id: g.user.id, name: null } });
    expect(low.json._guest.link).toBeUndefined();
    // The people in the app see which link it was, until one of them changes it.
    expect((await all(o, "items")).json.items[0]._guest).toEqual({ id: g.user.id, name: null, link: "Cleaners" });
    expect((await patch(t, "items", soap.id, { _add: { count: 1 } })).json.count).toBe(4);
    expect((await patch(o, "items", soap.id, { low: false })).json._guest).toBeUndefined();

    for (const no of [
      await patch(t, "items", soap.id, { text: "Hacked" }),
      await patch(t, "items", soap.id, { low: true, text: "Hacked" }),
      await patch(t, "items", soap.id, { _add: { price: 1 } }),
      await call("PUT", `/v1/data/items/${soap.id}`, { token: t, body: { low: true } }), // drops the other fields
      await del(t, "items", soap.id),
      await add(t, "items", { text: "Mine" }),
      await all(t, "costs"),
      await add(t, "costs", { text: "x" }),
      await all(t, "notes"),
      await add(t, "guide", { text: "x" }),
      await add(t, "log", { text: "x" }),
    ]) expect(no.status).toBe(403);
    expect((await call("PUT", `/v1/data/items/${soap.id}`, { token: t, body: { text: "Soap", low: true, count: 4 } })).status).toBe(200);
  });

  it("their own things stay theirs, and out of the owner's", async () => {
    const { owner, appId, o } = await setUp();
    const token = tokenOf(await makeLink(owner, appId));
    const [a, b] = [(await visit(token)).json, (await visit(token)).json];
    const mine = (await add(a.appToken, "lists", { text: "a's" })).json;
    expect(mine.ownerId).toBe(a.user.id);
    expect((await all(a.appToken, "lists")).json.items).toHaveLength(1);
    expect((await all(b.appToken, "lists")).json.items).toHaveLength(0);
    expect((await all(o, "lists")).json.items).toHaveLength(0); // not the owner's, though it's kept under their name
    for (const t of [b.appToken, o]) expect((await patch(t, "lists", mine.id, { text: "x" })).status).toBe(404);
    expect((await patch(a.appToken, "lists", mine.id, { text: "changed" })).status).toBe(200);

    // Sent in: guests see their own, admins see all.
    await add(a.appToken, "requests", { text: "from a" });
    expect((await all(b.appToken, "requests")).json.items).toHaveLength(0);
    expect((await all(o, "requests")).json.items).toHaveLength(1);

    // On a board everyone sees: only your own to change or delete.
    const post = (await add(a.appToken, "board", { text: "hi" })).json;
    expect((await patch(b.appToken, "board", post.id, { text: "x" })).status).toBe(403);
    expect((await del(b.appToken, "board", post.id)).status).toBe(403);
    const comment = await add(b.appToken, "comments", { text: "hello", _on: post.id });
    expect(comment.status).toBe(201);
    expect((await all(a.appToken, "comments")).json.items).toHaveLength(1);
    expect((await del(a.appToken, "comments", comment.json.id)).status).toBe(403);
    expect((await call("POST", "/v1/data/board/query", { token: o, body: { where: { ownerId: a.user.id } } })).json.items).toHaveLength(1);
    expect((await del(a.appToken, "board", post.id)).status).toBe(204);
  });

  it("nothing else in Lineform takes a guest", async () => {
    const { owner, appId } = await setUp();
    const g = (await visit(tokenOf(await makeLink(owner, appId)))).json;
    for (const [method, path] of [["GET", "/v1/members"], ["GET", "/v1/spaces"], ["GET", "/v1/services/x/y"], ["POST", `/v1/exports/${appId}/items/query`], ["GET", "/v1/me"], ["GET", "/v1/apps"], ["GET", `/v1/apps/${appId}`]] as const)
      expect((await call(method, path, { token: g.appToken, ...(method === "POST" && { body: {} }) })).status, path).toBe(403);
    for (const key of [g.key, tokenOf(await makeLink(owner, appId))]) expect((await call("GET", "/v1/me", { token: key })).status).toBe(401);
    expect((await call("POST", "/v1/errors", { token: g.appToken, body: { message: "oops" } })).status).toBe(202);
  });
});

describe("shutting people out", () => {
  it("turning off a link works at once, and what they added stays", async () => {
    const { owner, appId, o } = await setUp();
    const [one, two] = [await makeLink(owner, appId), await makeLink(owner, appId, { name: "Beach house" })];
    const [a, b] = [(await visit(tokenOf(one))).json, (await visit(tokenOf(two))).json];
    await add(a.appToken, "board", { text: "stays" });
    expect((await call("DELETE", `/v1/apps/${appId}/guest-links/${one.json.id}`, { token: owner.token })).status).toBe(204);
    const out = await all(a.appToken, "items");
    expect([out.status, out.json.error.code]).toEqual([401, "guest_ended"]);
    expect((await visit(tokenOf(one), a.key)).status).toBe(404);
    expect((await all(b.appToken, "items")).status).toBe(200);
    expect((await all(o, "board")).json.items[0]).toMatchObject({ text: "stays", _guest: { link: "Cleaners" } });
  });

  it("so does removing one guest, or taking the app down", async () => {
    const { owner, appId } = await setUp();
    const token = tokenOf(await makeLink(owner, appId));
    const [a, b] = [(await visit(token)).json, (await visit(token)).json];
    await call("DELETE", `/v1/apps/${appId}/guests/${a.user.id}`, { token: owner.token });
    expect((await all(a.appToken, "items")).status).toBe(401);
    expect((await all(b.appToken, "items")).status).toBe(200);
    await env.DB.prepare("update apps set taken_down = 'app' where id = ?").bind(appId).run();
    expect((await all(b.appToken, "items")).status).toBe(401);
    expect((await visit(token)).status).toBe(404);
  });
});

describe("a code", () => {
  it("is asked for before anything about the app but its name, however it's typed", async () => {
    const { owner, appId } = await setUp();
    const link = await makeLink(owner, appId, { code: "Beach 24" });
    expect(link.json.code).toBe("Beach 24");
    const asked = await visit(tokenOf(link));
    expect(asked.json).toEqual({ app: expect.objectContaining({ name: "Snaps" }), step: "code" });
    expect((await enter(tokenOf(link), { code: "beach25" })).json.error).toMatchObject({ code: "not_let_in" });
    const g = await enter(tokenOf(link), { code: "beach-24" });
    expect(g.json.step).toBe("in");
    expect((await visit(tokenOf(link), g.json.key)).json.step).toBe("in");
    // A new code asks everyone again.
    const changed = await call("PATCH", `/v1/apps/${appId}/guest-links/${link.json.id}`, { token: owner.token, body: { code: "other1" } });
    expect(changed.json.code).toBe("other1");
    expect((await all(g.json.appToken, "items")).status).toBe(401);
    expect((await visit(tokenOf(link), g.json.key)).json.step).toBe("code");
    expect((await makeLink(owner, appId, { code: "12" })).status).toBe(400);
  });

  it("can't be guessed, not even all at once", async () => {
    const { owner, appId } = await setUp();
    const token = tokenOf(await makeLink(owner, appId, { code: "4821" }));
    const tries = await Promise.all(Array.from({ length: 20 }, (_, i) => enter(token, { code: String(1000 + i) })));
    expect(tries.filter((r) => r.status === 403).length).toBeLessThanOrEqual(8);
    expect(tries.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(12);
    expect((await enter(token, { code: "4821" })).status).toBe(429); // even the right one has to wait
  });
});

// Stands in for what serve() from @lineform/server does.
const DOOR = `export default { async fetch(req, env) {
  const kind = req.headers.get("x-lineform-kind");
  if (kind === "guest-enter") {
    const { answers, link } = await req.json();
    if (answers.pin === "broken") return Response.json({ nonsense: true });
    const { items: [c] } = await env.LINEFORM.query("cleaners", { where: { pin: answers.pin ?? "" } });
    return Response.json(c ? { id: c.id, name: c.name, info: { house: c.house, link: link.name }, hours: 12 } : { error: "That PIN isn't right" });
  }
  if (kind === "guest-request") {
    const guest = JSON.parse(decodeURIComponent(req.headers.get("x-lineform-guest")));
    await env.LINEFORM.insert("board", { text: "as them" }, { as: guest.id });
    return Response.json({ guest, sees: (await env.LINEFORM.query("items", {}, guest.id)).items.length, costs: (await env.LINEFORM.query("costs", {}, guest.id)).items.length });
  }
  const { method, args } = await req.json();
  return Response.json({ user: req.headers.get("x-lineform-user"), out: await env.LINEFORM[method](...args) });
} };`;

describe("the app's own way in", () => {
  const collections = { ...ITEMS, cleaners: { access: "private", serverReads: true } };
  it("the server says who someone is, and they're the same person on any phone", async () => {
    const { owner, appId, o } = await setUp(collections, { guests: { enter: "server" } }, DOOR);
    await add(o, "cleaners", { name: "María", pin: "482913", house: "Beach" });
    await add(o, "items", { text: "Soap", low: false });
    await add(o, "costs", { text: "secret" });
    const token = tokenOf(await makeLink(owner, appId));
    const door = (await visit(token)).json;
    expect(door).toMatchObject({ step: "door", user: { id: "" } });
    expect(door.appToken).toBeUndefined();

    const wrong = await enter(token, { answers: { pin: "0" } });
    expect([wrong.status, wrong.json.error.message]).toEqual([403, "That PIN isn't right"]);
    const [phone, tablet] = [(await enter(token, { answers: { pin: "482913" } })).json, (await enter(token, { answers: { pin: "482913" } })).json];
    expect(phone).toMatchObject({ step: "in", user: { displayName: "María" }, info: { house: "Beach", link: "Cleaners" } });
    expect(tablet.user.id).toBe(phone.user.id);
    expect((await enter(token, { answers: { pin: "broken" } })).status).toBe(502);

    // Their name comes from the app, so they can't take another.
    expect((await call("POST", "/v1/guest/name", { body: { token, key: phone.key, name: "The owner" } })).status).toBe(403);

    // The server hears who's calling, as a guest and not as someone with an account.
    const res = await exports.default.fetch(new Request(`${BASE}/v1/server/${appId}/x`, { method: "POST", headers: { Authorization: `Bearer ${phone.appToken}` }, body: "{}" }));
    expect(await res.json()).toEqual({ guest: { id: phone.user.id, name: "María", info: { house: "Beach", link: "Cleaners" }, link: "Cleaners" }, sees: 1, costs: 0 });
    expect((await all(o, "board")).json.items[0].ownerId).toBe(phone.user.id);

    // Removing someone the app knows holds, until they're let back in.
    await call("DELETE", `/v1/apps/${appId}/guests/${phone.user.id}`, { token: owner.token });
    expect((await all(tablet.appToken, "items")).status).toBe(401);
    expect((await enter(token, { answers: { pin: "482913" } })).status).toBe(403);
    expect((await call("GET", `/v1/apps/${appId}/guests`, { token: owner.token })).json.guests).toMatchObject([{ name: "María", known: true, removed: true }]);
    await call("POST", `/v1/apps/${appId}/guests/${phone.user.id}/restore`, { token: owner.token });
    expect((await enter(token, { answers: { pin: "482913" } })).status).toBe(200);
  });

  it("the server can end someone's visit, by its own id for them", async () => {
    const { owner, appId, o } = await setUp(collections, { guests: { enter: "server" } }, DOOR);
    const ana = (await add(o, "cleaners", { name: "Ana", pin: "111222" })).json;
    await add(o, "cleaners", { name: "Bo", pin: "333444" });
    const token = tokenOf(await makeLink(owner, appId));
    const phone = (await enter(token, { answers: { pin: "111222" } })).json;
    const tablet = (await enter(token, { answers: { pin: "111222" } })).json;
    const bo = (await enter(token, { answers: { pin: "333444" } })).json;
    const signOut = (id: string) => exports.default.fetch(new Request(`${BASE}/v1/server/${appId}/x`, { method: "POST", headers: { Authorization: `Bearer ${o}` }, body: JSON.stringify({ method: "guestsSignOut", args: [id] }) }));
    expect((await signOut(ana.id)).status).toBe(200);
    for (const who of [phone, tablet]) expect((await all(who.appToken, "items")).status).toBe(401);
    expect((await all(bo.appToken, "items")).status).toBe(200);
    expect((await visit(token, phone.key)).json.step).toBe("door");
    expect((await enter(token, { answers: { pin: "111222" } })).json.step).toBe("in");
    // Lineform's own id for them works too, and another app's server can't reach them.
    const other = await setUp(collections, { guests: { enter: "server" } }, DOOR);
    await exports.default.fetch(new Request(`${BASE}/v1/server/${other.appId}/x`, { method: "POST", headers: { Authorization: `Bearer ${other.o}` }, body: JSON.stringify({ method: "guestsSignOut", args: [bo.user.id] }) }));
    expect((await all(bo.appToken, "items")).status).toBe(200);
    await signOut(bo.user.id);
    expect((await all(bo.appToken, "items")).status).toBe(401);
  });

  it("can have a code in front", async () => {
    const { owner, appId, o } = await setUp(collections, { guests: { enter: "server" } }, DOOR);
    await add(o, "cleaners", { name: "Ana", pin: "777777" });
    const token = tokenOf(await makeLink(owner, appId, { code: "HOUSE" }));
    expect((await visit(token)).json.step).toBe("code");
    expect((await enter(token, { answers: { pin: "777777" } })).status).toBe(403);
    expect((await enter(token, { code: "house" })).json.step).toBe("door");
    expect((await enter(token, { code: "house", answers: { pin: "777777" } })).json.step).toBe("in");
  });
});

describe("the rest", () => {
  it("names: anyone's, but not a rude one", async () => {
    const { owner, appId, o } = await setUp();
    const token = tokenOf(await makeLink(owner, appId));
    const g = (await visit(token)).json;
    expect((await call("POST", "/v1/guest/name", { body: { token, key: g.key, name: " Maria " } })).json).toEqual({ name: "Maria" });
    await add(g.appToken, "board", { text: "hi" });
    expect((await all(o, "board")).json.items[0]._guest).toMatchObject({ name: "Maria", link: "Cleaners" });
    expect((await call("GET", `/v1/apps/${appId}/guests`, { token: owner.token })).json.guests).toMatchObject([{ name: "Maria", link: "Cleaners", known: false }]);
    // Coming back brings a new token; leaving ends it.
    expect((await call("POST", "/v1/guest/token", { body: { token, key: g.key } })).json.appToken).toBeTruthy();
    await call("POST", "/v1/guest/leave", { body: { token, key: g.key } });
    expect((await call("POST", "/v1/guest/token", { body: { token, key: g.key } })).json.error.code).toBe("guest_ended");
  });

  it("a link belongs to one group, made by someone in it", async () => {
    const owner = await signIn("owner");
    const appId = await makeApp(owner, "groups", { items: { access: "shared", guests: { see: true, add: true } } });
    const o = await open(owner, appId);
    const spaces = (await call("GET", "/v1/spaces", { token: o })).json.spaces as Json[];
    expect((await makeLink(owner, appId)).status).toBe(400);
    const other = await signIn("other");
    const invite = (await server(o, appId, "invitesCreate", { spaceId: null })) as Json;
    await call("POST", `/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { token: other.token });
    const theirs = await openOnly(other, appId);
    const theirGroup = ((await call("GET", "/v1/spaces", { token: theirs })).json.spaces as Json[])[0]!;
    expect((await makeLink(owner, appId, { spaceId: theirGroup.id })).status).toBe(404);
    const g = (await visit(tokenOf(await makeLink(owner, appId, { spaceId: spaces[0]!.id })))).json;
    await add(o, "items", { text: "ours" });
    await add(theirs, "items", { text: "theirs" });
    expect((await all(g.appToken, "items")).json.items.map((i: Json) => i.text)).toEqual(["ours"]);
  });

  it("a link to a draft uses test data", async () => {
    const { owner, appId, o } = await setUp();
    await add(o, "items", { text: "real" });
    const version = (await call("GET", `/v1/apps/${appId}/deployments`, { token: owner.token })).json;
    const id = (version.deployments ?? version)[0].id;
    const link = await makeLink(owner, appId, { deploymentId: id });
    expect(link.json).toMatchObject({ draft: 1, expiresAt: expect.any(String) });
    const g = (await visit(tokenOf(link))).json;
    expect(g.env).toBe("preview");
    expect((await all(g.appToken, "items")).json.items).toHaveLength(0);
  });

  it("anyone with a link can report the app", async () => {
    const { owner, appId } = await setUp();
    const token = tokenOf(await makeLink(owner, appId));
    expect((await call("POST", "/v1/guest/report", { body: { token, reason: "spam" } })).status).toBe(201);
    expect(await env.DB.prepare("select about_app, reporter_id from reports where app_id = ?").bind(appId).first()).toEqual({ about_app: 1, reporter_id: null });
  });

  it("visitors who left nothing are forgotten once their visit runs out", async () => {
    const { owner, appId, o } = await setUp();
    const token = tokenOf(await makeLink(owner, appId));
    const [idle, busy, active] = [(await visit(token)).json, (await visit(token)).json, (await visit(token)).json];
    await add(busy.appToken, "board", { text: "x" });
    await env.DB.prepare("update guest_sessions set expires_at = '2020-01-01' where guest_id in (?, ?)").bind(idle.user.id, busy.user.id).run();
    expect((await all(busy.appToken, "items")).status).toBe(401);
    await forgetGuests(env.DB);
    const { results } = await env.DB.prepare("select id from app_guests where app_id = ? order by id").bind(appId).all<{ id: string }>();
    expect(results.map((r) => r.id)).toEqual([busy.user.id, active.user.id].sort());
    expect((await all(o, "board")).json.items).toHaveLength(1);
  });
});
