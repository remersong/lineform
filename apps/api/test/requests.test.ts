import { describe, expect, it } from "vitest";
import { call, signIn } from "./helpers";

async function setup() {
  const owner = await signIn("owner");
  const friend = await signIn("friend");
  const stranger = await signIn("stranger");
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Meds" } })).json;
  await call("POST", `/v1/apps/${app.id}/members`, { token: owner.token, body: { email: friend.email, role: "member" } });
  return { owner, friend, stranger, app };
}

describe("requests", () => {
  it("lets anyone in the app ask, everyone see, and the makers decide", async () => {
    const { owner, friend, stranger, app } = await setup();
    const asked = await call("POST", `/v1/apps/${app.id}/requests`, { token: friend.token, body: { text: "  Add a weekly summary " } });
    expect(asked.status).toBe(201);
    expect(asked.json).toMatchObject({ text: "Add a weekly summary", status: "open", appName: "Meds", author: { isYou: true } });

    // Everyone in the app sees it; outsiders can't tell the app exists.
    const seen = (await call("GET", `/v1/apps/${app.id}/requests`, { token: owner.token })).json.requests;
    expect(seen).toHaveLength(1);
    expect(seen[0].author.isYou).toBe(false);
    expect((await call("GET", `/v1/apps/${app.id}/requests`, { token: stranger.token })).status).toBe(404);
    expect((await call("POST", `/v1/apps/${app.id}/requests`, { token: stranger.token, body: { text: "hi" } })).status).toBe(404);
    expect((await call("POST", `/v1/apps/${app.id}/requests`, { token: friend.token, body: { text: "" } })).status).toBe(400);

    // Across apps: the open ones.
    expect((await call("GET", "/v1/requests", { token: owner.token })).json.requests.map((r: { id: string }) => r.id)).toEqual([asked.json.id]);

    // Members can't decide; they can withdraw their own. Makers mark it done.
    expect((await call("PATCH", `/v1/apps/${app.id}/requests/${asked.json.id}`, { token: friend.token, body: { status: "done" } })).status).toBe(403);
    expect((await call("PATCH", `/v1/apps/${app.id}/requests/${asked.json.id}`, { token: owner.token, body: { status: "done" } })).json.status).toBe("done");
    expect((await call("GET", "/v1/requests", { token: owner.token })).json.requests).toEqual([]);
    expect((await call("GET", "/v1/requests?status=done", { token: friend.token })).json.requests).toHaveLength(1);

    const second = (await call("POST", `/v1/apps/${app.id}/requests`, { token: friend.token, body: { text: "Dark mode" } })).json;
    expect((await call("PATCH", `/v1/apps/${app.id}/requests/${second.id}`, { token: friend.token, body: { status: "dismissed" } })).json.status).toBe("dismissed");
  });
});
