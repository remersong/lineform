import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { findOrCreateAccount } from "../src/auth";
import { bundleKey } from "../src/bundles";
import { STARTERS } from "../src/generated/starters";
import { addStarters } from "../src/starters";
import { call, raw, signIn } from "./helpers";

const on = { DB: env.DB, STARTERS: "1" };
const names = ["Good Dog", "Window Seat", "Pedalboard", "Freezer"];

/** A new account with the demo apps, their files in storage, and its library. */
async function newcomer() {
  for (const s of STARTERS) {
    await env.FILES.put(`src:${s.key}`, JSON.stringify({ "lineform.json": JSON.stringify(s.manifest), "src/main.tsx": "console.log('hi')" }));
    for (const f of s.files) await env.FILES.put(`bundle:${s.key}:${f.path}`, `${s.slug} ${f.path}`);
  }
  const email = `starter-${crypto.randomUUID()}@example.com`;
  const accountId = await findOrCreateAccount(on, email);
  const { json } = await call("POST", "/v1/auth/dev-login", { body: { email, surface: "ios" } });
  expect(json.accountId).toBe(accountId);
  const apps = (await call("GET", "/v1/apps", { token: json.token })).json.owned as Record<string, any>[];
  return { token: json.token as string, accountId, email, apps };
}

describe("demo apps for new accounts", () => {
  it("a new account owns all four, live, with a card, in order; signing in again adds nothing", async () => {
    const me = await newcomer();
    expect(me.apps.map((a) => a.name)).toEqual(names);
    for (const a of me.apps) expect(a).toMatchObject({ role: "owner", ownerId: me.accountId, hasCard: true, liveDeploymentNumber: 1, liveNote: null, onProfiles: false });
    await findOrCreateAccount(on, me.email);
    expect((await call("GET", "/v1/apps", { token: me.token })).json.owned).toHaveLength(4);
  });

  it("they open, with things in them, and serve their files", async () => {
    const me = await newcomer();
    const first: Record<string, [string, number]> = { "good-dog": ["log", 6], "window-seat": ["flights", 1], pedalboard: ["pedals", 5], freezer: ["items", 7] };
    for (const a of me.apps) {
      const launch = await call("POST", `/v1/apps/${a.id}/launch`, { token: me.token, body: {} });
      expect(launch.status).toBe(200);
      const page = await raw("GET", launch.json.bundle.baseUrl + "index.html");
      expect(await page.text()).toBe(`${a.slug} index.html`);
      const [collection, n] = first[a.slug]!;
      const { json } = await call("POST", `/v1/data/${collection}/query`, { token: launch.json.appToken?.token ?? launch.json.appToken, body: {} });
      expect(json.items).toHaveLength(n);
      const card = await raw("GET", `/v1/cards/${a.liveDeploymentId}/card.html`, { token: me.token });
      expect(card.status).toBe(200);
    }
  });

  it("the code can be changed, starting from the demo's", async () => {
    const me = await newcomer();
    const a = me.apps[0]!;
    const made = await call("POST", `/v1/apps/${a.id}/deployments`, { token: me.token, body: { baseDeploymentId: a.liveDeploymentId, files: { "src/extra.ts": "export {}" } } });
    expect(made.json).toMatchObject({ number: 2, status: "source_only" });
    expect(made.json.id).not.toContain("starter");
    const source = await call("GET", `/v1/deployments/${made.json.id}/source`, { token: me.token });
    expect(Object.keys(source.json.files).sort()).toEqual(["lineform.json", "src/extra.ts", "src/main.tsx"]);
  });

  it("deleting one, or the account, leaves everyone else's working", async () => {
    const [me, other] = [await newcomer(), await newcomer()];
    expect((await call("DELETE", `/v1/apps/${me.apps[0]!.id}`, { token: me.token })).status).toBe(204);
    expect((await call("DELETE", "/v1/me", { token: me.token, body: { email: me.email } })).status).toBe(204);
    for (const a of other.apps) {
      expect(await env.FILES.get(bundleKey(a.liveDeploymentId, "index.html"))).toBe(`${a.slug} index.html`);
      expect((await call("GET", `/v1/deployments/${a.liveDeploymentId}/source`, { token: other.token })).json.files["src/main.tsx"]).toBeTruthy();
    }
  });

  it("strangers can't open someone's copy", async () => {
    const [me, stranger] = [await newcomer(), await signIn("stranger")];
    const a = me.apps[0]!;
    expect((await call("POST", `/v1/apps/${a.id}/launch`, { token: stranger.token, body: {} })).status).toBe(404);
    expect((await raw("GET", `/v1/cards/${a.liveDeploymentId}/card.html`, { token: stranger.token })).status).toBe(404);
  });

  it("is off unless the server turns it on, and never stops someone signing up", async () => {
    const plain = await signIn("plain");
    expect((await call("GET", "/v1/apps", { token: plain.token })).json.owned).toEqual([]);
    await addStarters(on, "no-such-account");
  });
});
