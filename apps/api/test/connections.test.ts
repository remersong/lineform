import { describe, expect, it } from "vitest";
import { call, fakeBundle, signIn, uploadBundle } from "./helpers";

type User = Awaited<ReturnType<typeof signIn>>;

/** An app owned by `owner`, live with this sharing setting (undefined: the default). */
async function appWith(owner: User, sharing?: unknown) {
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Turns" } })).json;
  const manifest = JSON.stringify({ name: "Turns", collections: { chores: { access: "shared" } }, ...(sharing !== undefined && { sharing }) });
  const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token: owner.token, body: { files: { "euclid.json": manifest, "src/main.tsx": "" } } })).json;
  expect(dep.id, JSON.stringify(dep)).toBeTruthy();
  await uploadBundle(owner.token, dep.id, await fakeBundle());
  await call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId: dep.id } });
  return app;
}
const invite = async (by: User, appId: string) => (await call("POST", `/v1/apps/${appId}/invites`, { token: by.token, body: { role: "member" } })).json.url.split("/invite/")[1] as string;
const join = (u: User, token: string) => call("POST", `/v1/invites/${token}/accept`, { token: u.token });
const names = async (u: User) => ((await call("GET", "/v1/connections", { token: u.token })).json.connections as { name: string }[]).map((c) => c.name.split("-")[0]).sort();

describe("connections (ADR-033)", () => {
  it("together: joining connects you with everyone in the app", async () => {
    const [robin, alex, sam] = [await signIn("robin"), await signIn("alex"), await signIn("sam")];
    const app = await appWith(robin);
    expect((await join(alex, await invite(robin, app.id))).status).toBe(201);
    expect((await join(sam, await invite(robin, app.id))).status).toBe(201);
    expect(await names(sam)).toEqual(["alex", "robin"]);
    const list = (await call("GET", "/v1/connections", { token: alex.token })).json.connections;
    expect(list[0].apps.map((a: { name: string }) => a.name)).toEqual(["Turns"]);
    expect(JSON.stringify(list)).not.toContain("@"); // names only, no emails
  });

  it("pairs: joining connects you only with whoever shared it", async () => {
    const [robin, alex, sam] = [await signIn("robin"), await signIn("alex"), await signIn("sam")];
    const app = await appWith(robin, "pairs");
    await call("POST", `/v1/apps/${app.id}/members`, { token: robin.token, body: { email: alex.email, role: "admin" } });
    await join(sam, await invite(alex, app.id)); // Alex shared it with Sam
    expect(await names(sam)).toEqual(["alex"]);
    expect(await names(robin)).toEqual(["alex"]);
  });

  it("solo: the app can't be shared with members", async () => {
    const [robin, alex] = [await signIn("robin"), await signIn("alex")];
    const app = await appWith(robin, "solo");
    const res = await call("POST", `/v1/apps/${app.id}/members`, { token: robin.token, body: { email: alex.email, role: "member" } });
    expect(res.status).toBe(403);
  });

  it("removing a connection sticks, and sharing with a connection is one call", async () => {
    const [robin, alex] = [await signIn("robin"), await signIn("alex")];
    const first = await appWith(robin);
    await join(alex, await invite(robin, first.id));
    const second = await appWith(robin);
    // Share the second app with Alex by connection, no email needed.
    expect((await call("POST", `/v1/apps/${second.id}/members`, { token: robin.token, body: { accountId: alex.accountId, role: "member" } })).status).toBe(201);
    // Strangers can't be added by id.
    const stranger = await signIn("stranger");
    expect((await call("POST", `/v1/apps/${second.id}/members`, { token: robin.token, body: { accountId: stranger.accountId, role: "member" } })).status).toBe(404);
    // Alex removes Robin; a third shared app doesn't reconnect them.
    expect((await call("DELETE", `/v1/connections/${robin.accountId}`, { token: alex.token })).status).toBe(204);
    const third = await appWith(robin);
    await join(alex, await invite(robin, third.id));
    expect(await names(alex)).toEqual([]);
  });

  it("refuses modes that aren't built yet, with a clear message", async () => {
    const robin = await signIn("robin");
    const app = (await call("POST", "/v1/apps", { token: robin.token, body: { name: "Spaces" } })).json;
    const res = await call("POST", `/v1/apps/${app.id}/deployments`, {
      token: robin.token,
      body: { files: { "euclid.json": JSON.stringify({ name: "S", collections: {}, sharing: "spaces" }), "src/main.tsx": "" } },
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.json)).toMatch(/spaces are coming soon/);
  });
});
