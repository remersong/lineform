// Deleting an account (ADR-039).
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { addMember, call, signIn } from "./helpers";
import { accept, add, link, list, makeApp, open, type Json, type User } from "./sharing-helpers";

const remove = (u: User, email = u.email) => call("DELETE", "/v1/me", { token: u.token, body: { email } });
const count = async (sql: string, ...args: string[]) => (await env.DB.prepare(sql).bind(...args).first<{ n: number }>())!.n;

describe("deleting your account", () => {
  it("needs your email, and isn't open to the command line", async () => {
    const you = await signIn("you");
    expect((await remove(you, "someone@example.com")).status).toBe(400);
    const cli = (await call("POST", "/v1/tokens", { token: you.token, body: { label: "cli" } })).json.token;
    expect((await call("DELETE", "/v1/me", { token: cli, body: { email: you.email } })).status).toBe(403);
    expect((await call("GET", "/v1/me", { token: you.token })).status).toBe(200);
  });

  it("takes your apps for everyone, your sign-in and your things in other apps, and leaves the rest", async () => {
    const [you, joe] = [await signIn("you"), await signIn("joe")];
    const rules = { notes: { access: "shared" }, comments: { on: "notes" } };
    const [mine, theirs] = [await makeApp(you, "everyone", rules), await makeApp(joe, "everyone", rules)];
    await addMember(you, mine, joe);
    await addMember(joe, theirs, you, "admin");
    // Made as an admin of Joe's app: a version and a link. Neither may block deleting the account.
    const version = await call("POST", `/v1/apps/${theirs}/deployments`, { token: you.token, body: { files: { "src/extra.ts": "" }, force: true } });
    expect(version.status).toBe(201);
    const invite = await link(you, theirs);
    const [y, j] = [await open(you, theirs), await open(joe, theirs)];
    const note = (await add(y, "notes", { text: "mine" })).json;
    await add(j, "notes", { text: "joe's" });
    await call("POST", "/v1/data/comments", { token: j, body: { text: "on yours", on: note.id } });

    expect((await remove(you, ` ${you.email.toUpperCase()} `)).status).toBe(204);
    expect((await call("GET", "/v1/me", { token: you.token })).status).toBe(401);
    expect((await call("GET", `/v1/apps/${mine}`, { token: joe.token })).status).toBe(404);
    expect(await list(j, "notes")).toEqual(["joe's"]);
    expect(await count("select count(*) as n from documents where app_id = ? and collection = 'comments'", theirs)).toBe(0);
    expect((await call("GET", `/v1/apps/${theirs}/deployments`, { token: joe.token })).json.map((d: Json) => d.id)).toContain(version.json.id);
    expect((await accept(await signIn("eva"), invite)).status).toBe(404);
    expect(await count("select count(*) as n from accounts where id = ?", you.accountId)).toBe(0);
    // Signing in with the same address starts fresh.
    const again = await call("POST", "/v1/auth/dev-login", { body: { email: you.email, surface: "ios" } });
    expect(again.json.accountId).not.toBe(you.accountId);
    expect((await call("GET", "/v1/apps", { token: again.json.token })).json).toEqual({ owned: [], shared: [] });
  });

  it("hands a shared group to someone else, and deletes one only you were in", async () => {
    const [you, joe] = [await signIn("you"), await signIn("joe")];
    const app = await makeApp(joe, "groups", { notes: { access: "shared" } });
    await addMember(joe, app, you);
    const make = async (name: string) => (await call("POST", `/v1/apps/${app}/spaces`, { token: you.token, body: { name } })).json.id as string;
    const [shared, alone] = [await make("Home"), await make("Mine")];
    const token = (await call("POST", `/v1/apps/${app}/invites`, { token: you.token, body: { role: "member", spaceId: shared } })).json.url.split("/invite/")[1];
    await accept(joe, token);
    expect((await remove(you)).status).toBe(204);
    expect((await call("GET", `/v1/apps/${app}/spaces`, { token: joe.token })).json.spaces.find((s: Json) => s.id === shared).role).toBe("owner");
    expect(await count("select count(*) as n from spaces where id = ?", alone)).toBe(0);
  });

  it("the copy to keep has code that was never made live", async () => {
    const you = await signIn("you");
    const app = (await call("POST", "/v1/apps", { token: you.token, body: { name: "Draft" } })).json;
    await call("POST", `/v1/apps/${app.id}/deployments`, { token: you.token, body: { files: { "lineform.json": JSON.stringify({ name: "Draft", collections: {} }), "src/main.tsx": "draft" } } });
    const copy = (await call("GET", `/v1/apps/${app.id}/export`, { token: you.token })).json;
    expect(copy.liveVersion).toBe(null);
    expect(copy.newestVersion).toMatchObject({ number: 1, source: { "src/main.tsx": "draft" } });
  });
});
