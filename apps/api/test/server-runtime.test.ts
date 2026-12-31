import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { hostAllowed } from "../src/server-runtime";
import { BASE, MANIFEST, addMember, call, fakeBundle, raw, signIn, uploadBundle } from "./helpers";

// A backend as the builder would produce it (serve() from @lineform/server does this dispatch in real apps).
const SERVER = `export default {
  async fetch(req, env) {
    const user = JSON.parse(req.headers.get("x-lineform-user"));
    const path = new URL(req.url).pathname;
    if (path === "/add") return Response.json(await env.LINEFORM.insert("doses", { n: 1 }, { as: user.id }));
    if (path === "/add-as-app") return Response.json(await env.LINEFORM.insert("doses", { n: 2 }));
    if (path === "/count") return Response.json({
      n: await env.LINEFORM.count("doses"), user, kind: req.headers.get("x-lineform-kind"),
      sawAuth: req.headers.has("authorization"), spoof: req.headers.get("x-lineform-evil"), me: await env.LINEFORM.whoami(),
    });
    if (path === "/undeclared") return Response.json(await env.LINEFORM.count("secrets"));
    if (path === "/outside") return new Response(String((await fetch("https://evil.example.org/")).status));
    if (path === "/service") { const r = await fetch("https://api.example-movies.com/v1/search?q=dune"); return new Response(r.status + " " + (await r.text())); }
    return new Response("nope", { status: 404 });
  },
};`;

const WITH_SERVICE = JSON.stringify({ ...JSON.parse(MANIFEST), services: { movies: { url: "https://api.example-movies.com/v1", key: { query: "apikey" } } } });

// Its server counts everyone's private things, so it says so (ADR-053).
const READS = JSON.stringify({ name: "Meds", collections: { doses: { access: "private", serverReads: true } } });

async function world(withServer = true, manifest = READS, code = SERVER) {
  const owner = await signIn("owner");
  const alice = await signIn("alice");
  const bob = await signIn("bob");
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Server test" } })).json;
  const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token: owner.token, body: { files: { "lineform.json": manifest, "src/main.tsx": "" } } })).json;
  const bundle = await fakeBundle();
  if (withServer) {
    const { sha256Hex } = await import("@lineform/contracts");
    const bytes = new TextEncoder().encode(code);
    bundle.files["server/index.js"] = code;
    bundle.filesJson.push({ path: "server/index.js", sha256: await sha256Hex(bytes), size: bytes.byteLength, contentType: "ignored" });
  }
  expect((await uploadBundle(owner.token, dep.id, bundle)).status).toBe(200);
  await call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId: dep.id } });
  for (const u of [alice, bob]) await addMember(owner, app.id, u);
  const launch = async (u: { token: string }) => (await call("POST", `/v1/apps/${app.id}/launch`, { token: u.token, body: {} })).json;
  return { owner, alice, bob, app, launch };
}

const server = (appId: string, path: string, token: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  exports.default.fetch(new Request(`${BASE}/v1/server/${appId}${path}`, { method: init.method ?? "GET", headers: { Authorization: `Bearer ${token}`, ...init.headers } }));

describe("app backends (ADR-031)", () => {
  it("matches declared hosts", () => {
    expect(hostAllowed("example.com", ["example.com"])).toBe(true);
    expect(hostAllowed("a.tile.example.com", ["*.example.com"])).toBe(true);
    expect(hostAllowed("example.com", ["*.example.com"])).toBe(false);
    expect(hostAllowed("badexample.com", ["*.example.com"])).toBe(false);
    expect(hostAllowed("evil.com", ["example.com"])).toBe(false);
  });

  it("runs the app's server as the app, with the verified caller and nothing spoofable", async () => {
    const { alice, bob, app, launch } = await world();
    const a = (await launch(alice)).appToken;
    const b = (await launch(bob)).appToken;

    // Written on Alice's behalf: hers, so private rules apply to it in the app.
    const added = await (await server(app.id, "/add", a, { method: "POST" })).json<{ ownerId: string }>();
    expect(added.ownerId).toBe(alice.accountId);

    // The server sees every document (Bob can't see Alice's private dose, but the server counts it).
    const seen = await (await server(app.id, "/count", b, { headers: { "x-lineform-evil": "1", "x-lineform-user": '{"id":"forged"}' } })).json<Record<string, unknown>>();
    expect(seen).toMatchObject({ n: 1, kind: "request", sawAuth: false, spoof: null, me: { appId: app.id, env: "prod" } });
    expect((seen.user as { id: string }).id).toBe(bob.accountId);

    // Collections still have to be declared; other sites are refused.
    expect((await server(app.id, "/undeclared", b)).status).toBe(502);
    expect(await (await server(app.id, "/outside", b)).text()).toBe("403");
  });

  it("calls declared services with the owner's key, and says so when it's missing", async () => {
    const { alice, app, launch } = await world(true, WITH_SERVICE);
    const text = await (await server(app.id, "/service", (await launch(alice)).appToken)).text();
    expect(text).toMatch(/^409 .*missing_key/);
  });

  it("writes without `as` belong to the app's owner", async () => {
    const { owner, alice, app, launch } = await world();
    const doc = await (await server(app.id, "/add-as-app", (await launch(alice)).appToken, { method: "POST" })).json<{ ownerId: string }>();
    expect(doc.ownerId).toBe(owner.accountId);
  });

  it("never serves the server's code to devices, and checks the token's app", async () => {
    const { alice, app, launch } = await world();
    const l = await launch(alice);
    // Not in the list devices download (the iPhone hub fetches every listed file), and not served if asked for.
    expect(l.bundle.files.map((f: { path: string }) => f.path)).not.toContain("server/index.js");
    expect((await raw("GET", `${l.bundle.baseUrl}server/index.js`)).status).toBe(404);
    const other = await world();
    expect((await server(other.app.id, "/count", l.appToken)).status).toBe(403);
  });

  it("says so when a version has no server", async () => {
    const { alice, app, launch } = await world(false);
    const res = await server(app.id, "/count", (await launch(alice)).appToken);
    expect(res.status).toBe(404);
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe("no_server");
  });
});

// The sharing toolkit (ADR-033 P5): an app with its own rules (join with a code and approval, a space per project).
const TOOLKIT = `export default {
  async fetch(req, env) {
    const e = env.LINEFORM;
    const url = new URL(req.url);
    const q = (k) => url.searchParams.get(k);
    try {
      if (url.pathname === "/invite") return Response.json(await e.invitesCreate({ code: true, needsApproval: true, spaceId: null }));
      if (url.pathname === "/requests") return Response.json(await e.invitesRequests());
      if (url.pathname === "/approve") return Response.json(await e.invitesAnswer(q("id"), true));
      if (url.pathname === "/members") return Response.json(await e.members(q("space") ?? undefined));
      if (url.pathname === "/project") { const s = await e.spacesCreate("Project X"); await e.spacesAdd(s.id, q("who")); return Response.json(s); }
      if (url.pathname === "/connect") { await e.peopleConnect(q("a"), q("b")); return new Response("ok"); }
      if (url.pathname === "/spaces") return Response.json(await e.spacesList());
    } catch (err) { return new Response(err.message, { status: 400 }); }
    return new Response("nope", { status: 404 });
  },
};`;

describe("server sharing toolkit (ADR-033)", () => {
  const SPACES = JSON.stringify({ ...JSON.parse(MANIFEST), sharing: "spaces" });

  it("codes with approval, a space per project, and connecting people, without the app's own tables", async () => {
    const { owner, alice, bob, app, launch } = await world(true, SPACES, TOOLKIT);
    const o = (await launch(owner)).appToken;
    const made = (await (await server(app.id, "/invite", o)).json()) as { code: string; url: string };
    expect(made.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(made.url).toContain("/invite/lf_inv_");

    // A newcomer types the code in Lineform; the app's server lets them in.
    const carol = await signIn("carol");
    expect((await call("POST", `/v1/invites/code/${made.code}/accept`, { token: carol.token })).status).toBe(202);
    const [req] = (await (await server(app.id, "/requests", o)).json()) as { id: string; person: { id: string } }[];
    expect(req!.person.id).toBe(carol.accountId);
    await server(app.id, `/approve?id=${req!.id}`, o);
    const c = await launch(carol);
    expect(c.space).toBeTruthy(); // in the app, with a space of their own

    // A space per project, with Alice in it; the owner's server can't pull in someone who isn't in the app.
    const project = (await (await server(app.id, `/project?who=${alice.accountId}`, o)).json()) as { id: string };
    const inProject = (await (await server(app.id, `/members?space=${project.id}`, o)).json()) as { id: string }[];
    expect(inProject.map((m) => m.id).sort()).toEqual([owner.accountId, alice.accountId].sort());
    const stranger = await signIn("stranger");
    expect((await server(app.id, `/project?who=${stranger.accountId}`, o)).status).toBe(400);

    // Connecting two people in the app.
    await server(app.id, `/connect?a=${alice.accountId}&b=${bob.accountId}`, o);
    const aliceConnections = (await call("GET", "/v1/connections/introductions", { token: alice.token })).json.introductions.map((x: { id: string }) => x.id);
    expect(aliceConnections).toContain(bob.accountId);
    expect((await server(app.id, `/connect?a=${alice.accountId}&b=${stranger.accountId}`, o)).status).toBe(400);
  });
});
