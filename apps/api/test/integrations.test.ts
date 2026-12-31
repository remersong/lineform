import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { serviceTarget } from "../src/integrations";
import { call, fakeBundle, raw, signIn, uploadBundle } from "./helpers";

type User = Awaited<ReturnType<typeof signIn>>;

/** Creates an app with a live version using this lineform.json; returns it and a launch for its owner. */
async function liveApp(owner: User, manifest: object) {
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: (manifest as { name: string }).name } })).json;
  const dep = (
    await call("POST", `/v1/apps/${app.id}/deployments`, {
      token: owner.token,
      body: { files: { "lineform.json": JSON.stringify(manifest), "src/main.tsx": "" } },
    })
  ).json;
  expect(dep.id).toBeTruthy();
  await uploadBundle(owner.token, dep.id, await fakeBundle());
  await call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId: dep.id } });
  const launch = (await call("POST", `/v1/apps/${app.id}/launch`, { token: owner.token, body: {} })).json;
  return { app, dep, launch, appToken: launch.appToken as string };
}

describe("declared connections", () => {
  it("adds declared hosts to the app's security policy and shows them as capabilities", async () => {
    const owner = await signIn("owner");
    const { app, launch } = await liveApp(owner, {
      name: "Finder",
      collections: {},
      connects: ["nominatim.openstreetmap.org", "*.tile.openstreetmap.org"],
      device: ["location"],
    });
    const csp = (await raw("GET", launch.bundle.baseUrl)).headers.get("Content-Security-Policy")!;
    expect(csp).toMatch(/connect-src https:\/\/api\.test wss:\/\/api\.test https:\/\/nominatim\.openstreetmap\.org https:\/\/\*\.tile\.openstreetmap\.org/);
    expect(csp).toMatch(/script-src https:\/\/api\.test 'wasm-unsafe-eval';.*img-src https:\/\/api\.test data: blob: https:\/\/api\.test\/v1\/pictures\/ https:\/\/nominatim/);
    // The iPhone app serves the files itself, so its copy of the policy says 'self'. Otherwise they're the same.
    expect(launch.csp).toContain("script-src 'self' 'wasm-unsafe-eval';");
    expect(csp.startsWith(launch.csp.replaceAll("'self'", "https://api.test"))).toBe(true);
    expect(launch.capabilities).toEqual({
      connects: ["nominatim.openstreetmap.org", "*.tile.openstreetmap.org"],
      services: [],
      reads: [],
      device: ["location"],
    });
    const listed = (await call("GET", "/v1/apps", { token: owner.token })).json.owned.find((a: { id: string }) => a.id === app.id);
    expect(listed.capabilities.device).toEqual(["location"]);
  });

  it("rejects IPs, localhost and URLs in connects", async () => {
    const owner = await signIn("owner");
    const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Bad" } })).json;
    for (const host of ["127.0.0.1", "localhost", "https://api.example.org", "router.local", "api.foo.com:8080"]) {
      const res = await call("POST", `/v1/apps/${app.id}/deployments`, {
        token: owner.token,
        body: { files: { "lineform.json": JSON.stringify({ name: "Bad", collections: {}, connects: [host] }), "src/main.tsx": "" } },
      });
      expect(res.status, host).toBe(400);
    }
  });
});

describe("services (key-safe proxy)", () => {
  afterEach(() => vi.restoreAllMocks());

  const MANIFEST = {
    name: "Maps",
    collections: {},
    services: {
      maps: { url: "https://maps.example-api.com/v1", key: { query: "key" } },
      weather: { url: "https://weather.example-api.com", key: { header: "Authorization", prefix: "Bearer " } },
      open: { url: "https://open.example-api.com" },
    },
  };

  it("keeps keys write-only and adds them to calls server-side", async () => {
    const owner = await signIn("owner");
    const { app, appToken } = await liveApp(owner, MANIFEST);

    // No key yet.
    let res = await call("GET", "/v1/services/maps/places?q=liquor", { token: appToken });
    expect(res.status).toBe(409);
    expect(res.json.error.code).toBe("missing_key");

    expect((await call("PUT", `/v1/apps/${app.id}/secrets/maps`, { token: owner.token, body: { value: "sk-maps-123" } })).status).toBe(204);
    expect((await call("PUT", `/v1/apps/${app.id}/secrets/weather`, { token: owner.token, body: { value: "sk-w" } })).status).toBe(204);
    const listed = await call("GET", `/v1/apps/${app.id}/secrets`, { token: owner.token });
    expect(listed.json.keys.map((k: { service: string }) => k.service)).toEqual(["maps", "weather"]);
    expect(JSON.stringify(listed.json)).not.toContain("sk-maps");
    // Stored encrypted.
    const stored = await env.DB.prepare("select ciphertext from app_secrets where app_id = ? and service = 'maps'").bind(app.id).first<{ ciphertext: string }>();
    expect(stored!.ciphertext).not.toContain("sk-maps");

    // Recorded as plain values: request bodies can't be read outside the request that made them.
    const seen: { url: string; headers: Headers; body: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const req = new Request(input as RequestInfo, init);
      seen.push({ url: req.url, headers: req.headers, body: await req.text() });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json", "Set-Cookie": "x=1" } });
    });

    res = await call("GET", "/v1/services/maps/places?q=liquor&key=sneaky", { token: appToken });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ ok: true });
    expect(res.headers.get("Set-Cookie")).toBeNull();
    expect(seen[0]!.url).toBe("https://maps.example-api.com/v1/places?q=liquor&key=sk-maps-123");
    expect(seen[0]!.headers.get("Authorization")).toBeNull(); // the app's token is never forwarded

    res = await call("POST", "/v1/services/weather/forecast", { token: appToken, body: { city: "Austin" } });
    expect(res.status).toBe(200);
    expect(seen[1]!.url).toBe("https://weather.example-api.com/forecast");
    expect(seen[1]!.headers.get("Authorization")).toBe("Bearer sk-w");
    expect(seen[1]!.body).toBe(JSON.stringify({ city: "Austin" }));

    // A service without a key works without one.
    expect((await call("GET", "/v1/services/open/status", { token: appToken })).status).toBe(200);
  });

  it("only reaches declared services, under their URL, and only for app tokens", async () => {
    const owner = await signIn("owner");
    const { appToken } = await liveApp(owner, MANIFEST);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}"));
    expect((await call("GET", "/v1/services/nope/x", { token: appToken })).status).toBe(404);
    expect((await call("GET", "/v1/services/open/x", { token: owner.token })).status).toBe(403);
    expect((await call("GET", "/v1/services/open/x")).status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("can't escape the service's base path", () => {
    expect(serviceTarget("https://a.example-api.com/v1", "/places", "?q=1")!.href).toBe("https://a.example-api.com/v1/places?q=1");
    expect(serviceTarget("https://a.example-api.com/v1", "", "")!.href).toBe("https://a.example-api.com/v1");
    expect(serviceTarget("https://a.example-api.com/v1", "/../admin", "")).toBeNull();
    expect(serviceTarget("https://a.example-api.com/v1", "/%2e%2e/admin", "")).toBeNull();
    expect(serviceTarget("https://a.example-api.com/v1", "/v1x", "")!.pathname).toBe("/v1/v1x");
    expect(serviceTarget("https://a.example-api.com/v1", "//evil.com/x", "")!.host).toBe("a.example-api.com");
  });

  it("only lets admins manage keys", async () => {
    const owner = await signIn("owner");
    const member = await signIn("member");
    const { app } = await liveApp(owner, MANIFEST);
    await env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, 'member')").bind(app.id, member.accountId).run();
    expect((await call("PUT", `/v1/apps/${app.id}/secrets/maps`, { token: member.token, body: { value: "x" } })).status).toBe(403);
    expect((await call("GET", `/v1/apps/${app.id}/secrets`, { token: member.token })).status).toBe(403);
  });
});

describe("reading another app's exports", () => {
  const PROVIDER = {
    name: "Party planner",
    collections: { events: { access: "shared" }, rsvps: { access: "private" }, prices: { access: "readonly" } },
    exports: { events: "read" },
  };

  async function setup() {
    const friend = await signIn("friend");
    const me = await signIn("me");
    const provider = await liveApp(friend, PROVIDER);
    await call("POST", "/v1/data/events", { token: provider.appToken, body: { title: "Rooftop" } });
    await call("POST", "/v1/data/rsvps", { token: provider.appToken, body: { secret: true } });
    const consumer = await liveApp(me, { name: "Weekend", collections: {}, reads: [provider.app.id] });
    const read = (collection: string, token = consumer.appToken) => call("POST", `/v1/exports/${provider.app.id}/${collection}/query`, { token, body: {} });
    return { friend, me, provider, consumer, read };
  }

  it("needs the provider owner's grant for apps owned by someone else", async () => {
    const { friend, provider, consumer, read } = await setup();
    expect((await read("events")).status).toBe(403);

    const grant = await call("POST", `/v1/apps/${provider.app.id}/grants`, { token: friend.token, body: { appId: consumer.app.id } });
    expect(grant.status).toBe(201);
    const res = await read("events");
    expect(res.status).toBe(200);
    expect(res.json.items.map((d: { title: string }) => d.title)).toEqual(["Rooftop"]);
    expect(res.json.items[0].ownerId).toBeUndefined();
    expect((await call("GET", `/v1/apps/${provider.app.id}/grants`, { token: friend.token })).json.grants[0].appId).toBe(consumer.app.id);

    await call("DELETE", `/v1/apps/${provider.app.id}/grants/${consumer.app.id}`, { token: friend.token });
    expect((await read("events")).status).toBe(403);
  });

  it("never exposes collections that aren't exported", async () => {
    const { friend, provider, consumer, read } = await setup();
    await call("POST", `/v1/apps/${provider.app.id}/grants`, { token: friend.token, body: { appId: consumer.app.id } });
    expect((await read("rsvps")).status).toBe(404);
    expect((await read("prices")).status).toBe(404);
  });

  it("needs the reading app to declare it, and lets the same owner's apps read without a grant", async () => {
    const { friend, provider, read } = await setup();
    const undeclared = await liveApp(friend, { name: "Other", collections: {} });
    expect((await read("events", undeclared.appToken)).status).toBe(403);
    const sibling = await liveApp(friend, { name: "Sibling", collections: {}, reads: [provider.app.id] });
    expect((await read("events", sibling.appToken)).status).toBe(200);
  });

  it("refuses to export private or collect collections", async () => {
    const owner = await signIn("owner");
    const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Leaky" } })).json;
    const res = await call("POST", `/v1/apps/${app.id}/deployments`, {
      token: owner.token,
      body: { files: { "lineform.json": JSON.stringify({ name: "Leaky", collections: { notes: { access: "private" } }, exports: { notes: "read" } }), "src/main.tsx": "" } },
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.json)).toMatch(/only shared or readonly/);
  });
});
