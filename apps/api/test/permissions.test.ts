import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, signIn } from "./helpers";
import { accept, link, makeApp, openOnly, server, shareName, SNAPS, type Json, type User } from "./sharing-helpers";
import { hasBadWords } from "../src/words";

// What apps get about people (ADR-046), and taking apps and accounts down.
const launch = async (u: User, app: string) => call("POST", `/v1/apps/${app}/launch`, { token: u.token, body: {} });
const permit = (u: User, app: string, body: Json) => call("PATCH", `/v1/apps/${app}/permissions`, { token: u.token, body });
const names = async (token: string) => ((await call("GET", "/v1/members", { token })).json.members as Json[]).map((m) => m.name.split("-")[0]).sort();
const moderator = async () => (await call("POST", "/v1/auth/dev-login", { body: { email: "mod@lineform.test", surface: "ios" } })).json as { token: string; accountId: string };

async function pair(sharing: unknown = "everyone") {
  const [joe, you] = [await signIn("joe"), await signIn("you")];
  await call("PATCH", "/v1/me", { token: you.token, body: { displayName: "you" } });
  const app = await makeApp(joe, sharing, SNAPS);
  await accept(you, await link(joe, app));
  return { joe, you, app };
}

describe("what apps get about you", () => {
  it("nobody's name reaches an app, its server or its people list until they say so, and email never does", async () => {
    const { joe, you, app } = await pair();
    const first = (await launch(you, app)).json;
    expect(first.permissions).toEqual({ profile: null, location: null, reminders: null });
    expect(first.user).toEqual({ id: you.accountId, displayName: null, picture: null });
    const j = await openOnly(joe, app);
    expect(await names(j)).toEqual(["Someone", "joe"]);
    expect(((await server(j, app, "members")) as Json[]).map((m) => m.name.split("-")[0]).sort()).toEqual(["Someone", "joe"]);
    // Lineform's own screens don't say who they are either (ADR-053), until they do or the two know each other.
    const shell = (await call("GET", `/v1/apps/${app}/people`, { token: joe.token })).json.people as Json[];
    expect(shell.find((p) => p.id === you.accountId)).toMatchObject({ name: "Someone", nameHidden: true, picture: null });
    expect(shell.find((p) => p.id === joe.accountId)).not.toHaveProperty("nameHidden");

    expect((await permit(you, app, { profile: true })).json.profile).toBe(true);
    expect((await launch(you, app)).json.user.displayName).toBe("you");
    expect(await names(j)).toEqual(["joe", "you"]);
    expect(((await server(j, app, "members")) as Json[]).map((m) => m.name.split("-")[0]).sort()).toEqual(["joe", "you"]);

    await permit(you, app, { profile: false }); // and it can be taken back
    expect((await launch(you, app)).json).toMatchObject({ permissions: { profile: false }, user: { displayName: null } });
    expect(await names(j)).toEqual(["Someone", "joe"]);
  });

  it("an answer is for one person in one app, and leaving forgets it", async () => {
    const { joe, you, app } = await pair();
    const other = await makeApp(joe, "everyone", SNAPS);
    await accept(you, await link(joe, other));
    await permit(you, app, { profile: true, location: true });
    expect((await launch(you, other)).json.permissions).toEqual({ profile: null, location: null, reminders: null });
    expect((await launch(joe, app)).json.permissions).toEqual({ profile: true, location: null, reminders: null }); // it's Joe's app: no need to ask his name
    const stranger = await signIn("stranger");
    expect((await permit(stranger, app, { profile: true })).status).toBe(404);
    await call("DELETE", `/v1/apps/${app}/members/me`, { token: you.token });
    await accept(you, await link(joe, app));
    expect((await launch(you, app)).json.permissions.profile).toBe(null);
  });

  it("people from before keep their name in the app, and are asked the next time", async () => {
    const { joe, you, app } = await pair();
    await env.DB.prepare("insert into app_permissions (app_id, account_id, permission, allowed, asked) values (?, ?, 'profile', 1, 0)").bind(app, you.accountId).run();
    expect(await names(await openOnly(joe, app))).toEqual(["joe", "you"]);
    expect((await launch(you, app)).json.permissions.profile).toBe(null);
  });

  it("a group made for them gets their name only once they share it, and not if it's been renamed", async () => {
    const [joe, you] = [await signIn("joe"), await signIn("you")];
    const app = await makeApp(joe, "groups", SNAPS);
    await accept(you, await link(joe, app, { ownSpace: true }));
    expect((await launch(you, app)).json.space.name).toBe("My group");
    await shareName(you, app);
    const { space } = (await launch(you, app)).json;
    expect(space.name).toMatch(/^you-.*'s$/);
    await call("PATCH", `/v1/apps/${app}/spaces/${space.id}`, { token: you.token, body: { name: "Flat" } });
    await shareName(you, app);
    expect((await launch(you, app)).json.space.name).toBe("Flat");
  });
});

describe("words", () => {
  it("refuses slurs and lets people keep their real names", async () => {
    for (const bad of ["fuck", "F u c k", "fuuuuck", "n1gger", "big slut", "FUCKFACE", "ѕ sh fučk"]) expect(hasBadWords(bad), bad).toBe(true);
    for (const ok of ["Dick Van Dyke", "Cummings", "Scunthorpe", "Fukuda", "Phuc Nguyen", "Niger", "Nigerian recipes", "Grape", "Raccoon", "Maine Coon log", "Hancock", "Essex", "Spic and span", "Class 4A5", "Peacock", "Therapist", "日本語", "7 days", "Shiitake"])
      expect(hasBadWords(ok), ok).toBe(false);
    const u = await signIn("u");
    expect((await call("PATCH", "/v1/me", { token: u.token, body: { displayName: "Slut" } })).status).toBe(400);
    expect((await call("PATCH", "/v1/me", { token: u.token, body: { about: "you whore" } })).status).toBe(400);
    expect((await call("POST", "/v1/apps", { token: u.token, body: { name: "Fuck" } })).status).toBe(400);
    const app = await makeApp(u, "groups", SNAPS);
    expect((await call("PATCH", `/v1/apps/${app}`, { token: u.token, body: { name: "Fuck" } })).status).toBe(400);
    expect((await call("POST", `/v1/apps/${app}/spaces`, { token: u.token, body: { name: "whores" } })).status).toBe(400);
  });
});

describe("taking things down", () => {
  it("a report about an app goes only to Lineform, and a moderator can take it down and put it back", async () => {
    const { joe, you, app } = await pair();
    const invite = await link(joe, app);
    expect((await call("POST", `/v1/apps/${app}/reports`, { token: joe.token, body: { app: true, reason: "spam" } })).status).toBe(400); // his own
    expect((await call("POST", `/v1/apps/${app}/reports`, { token: you.token, body: { app: true, reason: "spam", details: "asks for my bank login" } })).status).toBe(201);
    expect((await call("GET", "/v1/reports", { token: joe.token })).json.reports).toEqual([]);

    const mod = await moderator();
    const report = ((await call("GET", "/v1/reports", { token: mod.token })).json.reports as Json[]).find((r) => r.app?.id === app)!;
    expect(report).toMatchObject({ aboutApp: true, person: { id: joe.accountId }, details: "asks for my bank login", item: { data: { name: "Snaps", version: 1 } } });
    expect((await call("POST", `/v1/reports/${report.id}`, { token: joe.token, body: { action: "dismiss" } })).status).toBe(404);
    expect((await call("POST", `/v1/reports/${report.id}`, { token: mod.token, body: { action: "take_down_app" } })).json.status).toBe("app_taken_down");

    expect((await launch(you, app)).status).toBe(403);
    expect((await launch(joe, app)).status).toBe(403);
    expect((await call("GET", "/v1/apps", { token: you.token })).json.shared).toEqual([]);
    expect((await call("GET", "/v1/apps", { token: joe.token })).json.owned[0]).toMatchObject({ id: app, takenDown: true });
    expect((await call("GET", `/v1/apps/${app}/export`, { token: joe.token })).status).toBe(200); // he can keep a copy
    expect((await call("GET", `/v1/invites/${invite}`, { token: mod.token })).status).toBe(404);
    expect((await call("POST", `/hooks/${app}/x`, { body: {} })).status).toBe(404);

    expect((await call("GET", "/v1/moderation", { token: joe.token })).status).toBe(404);
    expect((await call("POST", "/v1/moderation/restore", { token: joe.token, body: { appId: app } })).status).toBe(404);
    expect(((await call("GET", "/v1/moderation", { token: mod.token })).json.apps as Json[]).map((a) => a.id)).toContain(app);
    await call("POST", "/v1/moderation/restore", { token: mod.token, body: { appId: app } });
    expect((await launch(you, app)).status).toBe(200);
  });

  it("the people who run an app can't take it down or close accounts through a report about someone in it", async () => {
    const { joe, you, app } = await pair();
    const eva = await signIn("eva");
    await accept(eva, await link(joe, app));
    await call("POST", `/v1/apps/${app}/reports`, { token: eva.token, body: { personId: you.accountId, reason: "spam" } });
    const report = ((await call("GET", "/v1/reports", { token: joe.token })).json.reports as Json[])[0]!;
    for (const action of ["take_down_app", "close_account"]) expect((await call("POST", `/v1/reports/${report.id}`, { token: joe.token, body: { action } })).status).toBe(403);
  });

  it("closing an account signs it out, keeps it out, and takes its apps down until it's undone", async () => {
    const { joe, you, app } = await pair();
    const cli = (await call("POST", "/v1/tokens", { token: joe.token, body: { label: "laptop" } })).json.token;
    await call("POST", `/v1/apps/${app}/reports`, { token: you.token, body: { app: true, reason: "harassment" } });
    const mod = await moderator();
    const report = ((await call("GET", "/v1/reports", { token: mod.token })).json.reports as Json[]).find((r) => r.app?.id === app)!;
    expect((await call("POST", `/v1/reports/${report.id}`, { token: mod.token, body: { action: "close_account" } })).status).toBe(200);
    expect((await call("GET", "/v1/me", { token: joe.token })).status).toBe(401);
    expect((await call("GET", "/v1/me", { token: cli })).status).toBe(401);
    expect((await call("POST", "/v1/auth/dev-login", { body: { email: joe.email, surface: "ios" } })).status).toBe(403);
    expect((await launch(you, app)).status).toBe(403);

    await call("POST", "/v1/moderation/restore", { token: mod.token, body: { accountId: joe.accountId } });
    expect((await call("POST", "/v1/auth/dev-login", { body: { email: joe.email, surface: "ios" } })).status).toBe(200);
    expect((await launch(you, app)).status).toBe(200);
    expect((await call("GET", "/v1/me", { token: cli })).status).toBe(401); // connected tools are connected again by hand
  });
});
