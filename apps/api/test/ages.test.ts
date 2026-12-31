import { env } from "cloudflare:workers";
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ageGroup, blocked, yearsSince } from "../src/ages";
import { tidyAges } from "../src/my-age";
import { call, signIn } from "./helpers";
import { accept, CARD, link, makeApp, SNAPS, type Json, type User } from "./sharing-helpers";

// Age ratings and how old people are (ADR-052).
const now = new Date();
/** The birth month of someone who turned this age a few months ago. */
const aged = (years: number) => new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth() - 3, 1)).toISOString().slice(0, 7);
const say = (u: User, born: string) => call("POST", "/v1/me/age", { token: u.token, body: { born } });
const launch = (u: User, app: string, body: Json = {}) => call("POST", `/v1/apps/${app}/launch`, { token: u.token, body });
const person = async (name: string, years?: number) => {
  const u = await signIn(name);
  if (years) expect((await say(u, aged(years))).status).toBe(200);
  return u;
};
const app = (owner: User, contains?: string[], extra: Json = {}) => makeApp(owner, "everyone", SNAPS, { ...(contains && { contains }), ...extra });
const moderator = async () => (await call("POST", "/v1/auth/dev-login", { body: { email: "mod@lineform.test", surface: "ios" } })).json as User;

describe("how old someone is", () => {
  it("counts a year once the birth month is over", () => {
    expect(yearsSince("2010-05", new Date("2026-05-31T12:00:00Z"))).toBe(15);
    expect(yearsSince("2010-05", new Date("2026-06-01T12:00:00Z"))).toBe(16);
    expect(yearsSince("2009-12", new Date("2026-01-01T00:00:00Z"))).toBe(16);
    expect(ageGroup("2010-05", new Date("2028-06-01T00:00:00Z"))).toBe(18);
  });

  it("is asked once, and a grown-up's birth month isn't kept", async () => {
    const u = await person("ann");
    expect((await call("GET", "/v1/me", { token: u.token })).json.ageGroup).toBe(null);
    expect((await say(u, "2999-01")).status).toBe(400);
    expect((await say(u, "1990-13")).status).toBe(400);
    expect((await say(u, "1990-05")).json).toEqual({ open: true, ageGroup: 18 });
    expect((await call("GET", "/v1/me", { token: u.token })).json).toMatchObject({ ageGroup: 18 });
    expect((await call("GET", "/v1/me", { token: u.token })).json).not.toHaveProperty("born");
    expect(await env.DB.prepare("select born from accounts where id = ?").bind(u.accountId).first("born")).toBe("adult");
    expect((await say(u, aged(14))).status).toBe(409);
  });

  it("under 13: signed out, can't come back, nothing kept about it, and deleted two weeks later", async () => {
    const u = await signIn("kid");
    const theirs = await app(u, []);
    expect((await say(u, aged(10))).json).toEqual({ open: false });
    expect((await call("GET", "/v1/me", { token: u.token })).status).toBe(401);
    expect(await env.DB.prepare("select born from accounts where id = ?").bind(u.accountId).first("born")).toBe(null);
    const again = await call("POST", "/v1/auth/dev-login", { body: { email: u.email, surface: "ios" } });
    expect([again.status, again.json.error.message]).toEqual([403, "You need to be 13 or older to use Lineform"]);
    const later = async (days: number) => {
      const ctx = createExecutionContext();
      await tidyAges(env as never, ctx, new Date(Date.now() + days * 86400_000));
      await waitOnExecutionContext(ctx);
      return env.DB.prepare("select (select count(*) from accounts where id = ?) + (select count(*) from apps where id = ?) as n").bind(u.accountId, theirs).first("n");
    };
    expect(await later(13)).toBe(2);
    expect(await later(15)).toBe(0);
  });

  it("the daily job forgets a birth month when they turn 18", async () => {
    const u = await person("teen", 17);
    const run = async (at: Date) => (await tidyAges(env as never, createExecutionContext(), at), env.DB.prepare("select born from accounts where id = ?").bind(u.accountId).first("born"));
    expect(await run(now)).toBe(aged(17));
    expect(await run(new Date(now.getTime() + 366 * 86400_000))).toBe("adult");
  });

  it("a moderator can let someone answer again, or undo a closed account", async () => {
    const u = await person("typo", 14);
    const mod = await moderator();
    expect((await call("POST", "/v1/moderation/age", { token: u.token, body: { email: u.email } })).status).toBe(404);
    expect((await call("POST", "/v1/moderation/age", { token: mod.token, body: { email: u.email } })).status).toBe(200);
    expect((await say(u, aged(10))).json.open).toBe(false);
    expect((await call("GET", "/v1/moderation", { token: mod.token })).json.accounts).toContainEqual(expect.objectContaining({ id: u.accountId, why: "age" }));
    await call("POST", "/v1/moderation/restore", { token: mod.token, body: { accountId: u.accountId } });
    expect((await call("POST", "/v1/auth/dev-login", { body: { email: u.email, surface: "ios" } })).status).toBe(200);
  });
});

describe("who can open what", () => {
  it("follows the rating, and an app that doesn't say is closed to minors who don't own it", () => {
    const row = (rating: 13 | 16 | 18 | null, role: "owner" | "member" = "member") => ([null, 13, 16, 18] as const).map((group) => blocked(rating, role, group));
    expect(row(13)).toEqual([null, null, null, null]);
    expect(row(16)).toEqual(["age_needed", "too_young", null, null]);
    expect(row(18)).toEqual(["age_needed", "too_young", "too_young", null]);
    expect(row(18, "owner")).toEqual(row(18));
    expect(row(null)).toEqual([null, "too_young", "too_young", null]);
    expect(row(null, "owner")).toEqual([null, null, null, null]);
  });

  it("is checked when joining by link, by invitation, opening, refreshing and on cards", async () => {
    const joe = await person("joe", 40);
    const [teen, adult, unknown] = [await person("teen", 16), await person("adult", 30), await person("unknown")];
    const bar = await app(joe, ["alcohol"], CARD);
    const token = await link(joe, bar);
    const invite = (await call("GET", `/v1/invites/${token}`, { token: teen.token })).json;
    expect(invite).toMatchObject({ ageRating: 18, contains: ["alcohol, tobacco or drugs"], blocked: "too_young" });
    expect((await accept(teen, token)).json.error.code).toBe("too_young");
    expect((await accept(unknown, token)).json.error.code).toBe("age_needed");
    expect((await accept(adult, token)).status).toBe(201);
    expect((await launch(adult, bar)).status).toBe(200);

    await call("POST", `/v1/apps/${bar}/members`, { token: joe.token, body: { email: teen.email, role: "member" } });
    const waiting = (await call("GET", "/v1/invitations", { token: teen.token })).json.incoming[0];
    expect(waiting.ageRating).toBe(18);
    expect((await call("POST", `/v1/invitations/${waiting.id}`, { token: teen.token, body: { accept: true } })).json.error.code).toBe("too_young");

    // Already in when it changed: they keep it in their library, closed, and nothing from it is shown.
    await env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, 'member')").bind(bar, teen.accountId).run();
    expect((await launch(teen, bar)).json.error).toMatchObject({ code: "too_young", message: "Snaps is for people 18 and over" });
    expect((await call("POST", `/v1/apps/${bar}/token`, { token: teen.token, body: {} })).status).toBe(403);
    expect((await call("GET", "/v1/apps", { token: teen.token })).json.shared[0]).toMatchObject({ ageRating: 18, blocked: "too_young", hasCard: false });
    const day = now.toISOString().slice(0, 10);
    expect((await call("GET", `/v1/cards?date=${day}`, { token: teen.token })).json.cards).toEqual([]);
    const cards = (await call("GET", `/v1/cards?date=${day}`, { token: adult.token })).json.cards;
    expect(cards).toHaveLength(1);
    expect((await call("GET", `/v1/cards/${cards[0].deploymentId}/card.html`, { token: teen.token })).status).toBe(404);
  });

  it("an app that doesn't say what's in it still opens for people we haven't asked, so nothing from before breaks", async () => {
    const joe = await person("joe");
    const old = await app(joe);
    const [unknown, teen] = [await person("unknown"), await person("teen", 15)];
    expect((await accept(unknown, await link(joe, old))).status).toBe(201);
    expect((await launch(unknown, old)).status).toBe(200);
    expect((await accept(teen, await link(joe, old))).json.error.message).toContain("its maker hasn't said what's in it yet");
    expect((await launch(teen, await app(teen))).status).toBe(200); // their own
  });

  it("guests can't open 16+ or 18+ apps, since nobody knows their age", async () => {
    const joe = await person("joe", 40);
    const open = { photos: { access: "shared", guests: { see: true } } };
    const fine = await makeApp(joe, "everyone", open, { contains: [] });
    const made = await call("POST", `/v1/apps/${fine}/guest-links`, { token: joe.token, body: { name: "Blog" } });
    const token = made.json.url.split("/g/")[1];
    expect((await call("POST", "/v1/guest/open", { body: { token } })).status).toBe(200);
    await env.DB.prepare("update apps set min_age = 16 where id = ?").bind(fine).run();
    expect((await call("POST", "/v1/guest/open", { body: { token } })).status).toBe(403);
    const bar = await makeApp(joe, "everyone", open, { contains: ["alcohol"] });
    expect((await call("POST", `/v1/apps/${bar}/guest-links`, { token: joe.token, body: { name: "Blog" } })).status).toBe(409);
  });
});

it("a report can raise an app's rating, by a moderator only, and it can be put back", async () => {
  const joe = await person("joe", 40);
  const [teen, mod] = [await person("teen", 15), await moderator()];
  const id = await app(joe, []);
  await accept(teen, await link(joe, id));
  expect((await launch(teen, id)).status).toBe(200);
  expect((await call("POST", `/v1/apps/${id}/reports`, { token: teen.token, body: { app: true, reason: "age" } })).status).toBe(201);
  const report = ((await call("GET", "/v1/reports", { token: mod.token })).json.reports as Json[]).find((r) => r.app?.id === id)!;
  expect(report.item.data.ageRating).toBe("13+");
  expect((await call("POST", `/v1/reports/${report.id}`, { token: joe.token, body: { action: "rate_18" } })).status).not.toBe(200);
  expect((await call("POST", `/v1/reports/${report.id}`, { token: mod.token, body: { action: "rate_18" } })).json).toEqual({ status: "rated" });
  expect((await call("GET", `/v1/apps/${id}`, { token: joe.token })).json).toMatchObject({ ageRating: 18, contains: [], raised: true });
  expect((await launch(teen, id)).json.error.code).toBe("too_young");
  expect((await call("GET", "/v1/moderation", { token: mod.token })).json.rated).toContainEqual(expect.objectContaining({ id, age: 18 }));
  await call("POST", "/v1/moderation/restore", { token: mod.token, body: { ratedAppId: id } });
  expect((await call("GET", `/v1/apps/${id}`, { token: joe.token })).json).toMatchObject({ ageRating: 13, raised: false });
  expect((await launch(teen, id)).status).toBe(200);
});

it("the people who run an app can say what's in it on its page, and its code counts too (ADR-054)", async () => {
  const joe = await person("joe", 40);
  const [teen, amy] = [await person("teen", 15), await person("amy", 40)];
  const tick = (u: User, id: string, contains: unknown) => call("PATCH", `/v1/apps/${id}`, { token: u.token, body: { contains } });
  const see = async (u: User, id: string) => (await call("GET", `/v1/apps/${id}`, { token: u.token })).json;
  const id = await app(joe); // its code doesn't say
  expect((await accept(teen, await link(joe, id))).json.error.code).toBe("too_young");
  expect((await tick(joe, id, [])).json).toMatchObject({ ageRating: 13, contains: [], content: { code: null, here: [] } });
  expect((await accept(teen, await link(joe, id))).status).toBe(201);
  expect((await launch(teen, id)).status).toBe(200);
  expect(await see(teen, id)).not.toHaveProperty("content");
  expect((await tick(teen, id, [])).status).toBe(403);
  expect((await tick(joe, id, ["cards"])).status).toBe(400);
  expect((await tick(joe, id, ["alcohol"])).json).toMatchObject({ ageRating: 18, contains: ["alcohol, tobacco or drugs"], raised: false });
  expect((await launch(teen, id)).json.error.code).toBe("too_young");
  await call("PATCH", `/v1/apps/${id}`, { token: joe.token, body: { name: "Bar" } }); // other changes leave it
  expect((await see(joe, id)).ageRating).toBe(18);

  // Unticking doesn't take away what the code says, and a moderator's rating stays.
  const med = await app(joe, ["medical"]);
  expect((await tick(joe, med, [])).json).toMatchObject({ ageRating: 16, content: { code: ["medical"], here: [] } });
  await env.DB.prepare("update apps set min_age = 18 where id = ?").bind(med).run();
  expect((await tick(joe, med, [])).json).toMatchObject({ ageRating: 18, raised: true });

  // Guests and copies go by it too.
  const open = await makeApp(joe, "everyone", { photos: { access: "shared", guests: { see: true } } });
  const made = await call("POST", `/v1/apps/${open}/guest-links`, { token: joe.token, body: { name: "Blog" } });
  await tick(joe, open, ["dating"]);
  expect((await call("POST", "/v1/guest/open", { body: { token: made.json.url.split("/g/")[1] } })).status).toBe(403);
  const copy = (await call("POST", `/v1/apps/${id}/copy-links`, { token: joe.token, body: {} })).json.url.split("/copy/")[1];
  expect((await call("POST", `/v1/copies/${copy}`, { token: amy.token })).json).toMatchObject({ ageRating: 18, content: { here: ["alcohol"] } });
});
