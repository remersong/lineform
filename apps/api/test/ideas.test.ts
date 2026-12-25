import { describe, expect, it } from "vitest";
import { call, signIn } from "./helpers";

describe("ideas", () => {
  it("keeps each person's ideas private to them", async () => {
    const me = await signIn("thinker");
    const other = await signIn("other");
    const saved = await call("POST", "/v1/ideas", { token: me.token, body: { text: "  A tracker for what we lent to friends " } });
    expect(saved.status).toBe(201);
    expect(saved.json.text).toBe("A tracker for what we lent to friends");
    expect((await call("POST", "/v1/ideas", { token: me.token, body: { text: " " } })).status).toBe(400);

    expect((await call("GET", "/v1/ideas", { token: me.token })).json.ideas.map((i: { id: string }) => i.id)).toEqual([saved.json.id]);
    expect((await call("GET", "/v1/ideas", { token: other.token })).json.ideas).toEqual([]);
    expect((await call("DELETE", `/v1/ideas/${saved.json.id}`, { token: other.token })).status).toBe(404);

    expect((await call("DELETE", `/v1/ideas/${saved.json.id}`, { token: me.token })).status).toBe(204);
    expect((await call("GET", "/v1/ideas", { token: me.token })).json.ideas).toEqual([]);
  });

  it("says who made an app shared with you", async () => {
    const owner = await signIn("maker");
    const friend = await signIn("pal");
    const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Chores" } })).json;
    await call("POST", `/v1/apps/${app.id}/members`, { token: owner.token, body: { email: friend.email, role: "member" } });
    const shared = (await call("GET", "/v1/apps", { token: friend.token })).json.shared;
    expect(shared[0].ownerName).toBe(owner.email.split("@")[0]);
  });

  it("serves the template with its guide", async () => {
    const me = await signIn("starter");
    const { files } = (await call("GET", "/v1/template", { token: me.token })).json;
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["euclid.json", "index.html", "src/App.tsx", "CLAUDE.md"]));
    expect((await call("GET", "/v1/template")).status).toBe(401);
  });
});
