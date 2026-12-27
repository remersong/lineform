import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { runDueSchedules } from "../src/server";
import { BASE, call, fakeBundle, signIn, uploadBundle } from "./helpers";

// Webhooks, secrets, scheduled jobs, logs and live-preview servers (ADR-044).
const CODE = `export default { async fetch(req, env) {
  const kind = req.headers.get("x-lineform-kind"), path = new URL(req.url).pathname, L = env.LINEFORM;
  console.log(kind, path, { n: 1 });
  if (path === "/slow") { await new Promise((r) => setTimeout(r, 20)); console.warn("after " + new URL(req.url).searchParams.get("n")); return new Response("ok"); }
  if (path === "/throw") throw new Error("Broken on purpose");
  if (kind === "schedule") { await L.insert("notes", { job: req.headers.get("x-lineform-schedule") }); return new Response(null, { status: 204 }); }
  if (path === "/dishwasher") {
    if (req.headers.get("authorization") !== "Key " + (await L.secret("dishwasher_key"))) return new Response("No", { status: 401 });
    await L.insert("notes", await req.json());
    return new Response("<script>alert(1)</script>", { headers: { "content-type": "text/html", "set-cookie": "a=b", "x-saw-cookie": String(req.headers.has("cookie")) } });
  }
  if (path === "/away") return Response.redirect("https://evil.example.org/", 302);
  if (path === "/undeclared") return new Response(await L.secret("other").catch((e) => e.message));
  return Response.json({ count: await L.count("notes"), who: await L.whoami() });
} };`;
const MANIFEST = { name: "Turns", collections: { notes: { access: "shared" } }, secrets: ["dishwasher_key"], schedules: { weekly: "0 9 * * 1" } };

async function world() {
  const owner = await signIn("owner");
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Turns" } })).json;
  const { sha256Hex } = await import("@lineform/contracts");
  const save = async (manifest: object = MANIFEST) => {
    const made = await call("POST", `/v1/apps/${app.id}/deployments`, { token: owner.token, body: { files: { "lineform.json": JSON.stringify(manifest), "src/main.tsx": `// ${Math.random()}` } } });
    const bundle = await fakeBundle();
    const bytes = new TextEncoder().encode(CODE);
    bundle.files["server/index.js"] = CODE;
    bundle.filesJson.push({ path: "server/index.js", sha256: await sha256Hex(bytes), size: bytes.byteLength, contentType: "ignored" });
    expect((await uploadBundle(owner.token, made.json.id, bundle)).status).toBe(200);
    return made.json.id as string;
  };
  const live = (deploymentId: string) => call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId } });
  const dep = await save();
  await live(dep);
  const hook = (path: string, init: RequestInit = {}) => exports.default.fetch(new Request(`${BASE}/hooks/${app.id}${path}`, init));
  /** Records are written after the answer. */
  const calls = async (n: number, which = "prod") => {
    for (let i = 0; ; i++) {
      const { json } = await call("GET", `/v1/apps/${app.id}/server/calls?env=${which}`, { token: owner.token });
      if (json.calls.length >= n || i > 50) return json.calls;
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  return { owner, app, dep, save, live, hook, calls };
}

describe("webhooks and secrets", () => {
  it("runs the live version, with a secret only the server can read, and never acts as a page here", async () => {
    const { owner, app, hook, calls } = await world();
    const send = () => hook("/dishwasher", { method: "POST", headers: { authorization: "Key abc", cookie: "lf_session=x", "x-lineform-user": "{}" }, body: JSON.stringify({ by: "dishwasher" }) });
    expect((await send()).status).toBe(502); // no value yet
    expect((await call("PUT", `/v1/apps/${app.id}/secrets/secret:dishwasher_key`, { token: owner.token, body: { value: "abc" } })).status).toBe(204);
    expect((await hook("/dishwasher", { method: "POST", body: "{}" })).status).toBe(401);
    const res = await send();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(res.headers.get("x-saw-cookie")).toBeNull();
    const away = await hook("/away");
    expect([away.status, away.headers.get("location")]).toEqual([204, null]);
    expect(await (await hook("/undeclared")).text()).toContain('"secrets"');
    expect(await (await hook("/count")).json()).toMatchObject({ count: 1, who: { env: "prod", space: null } });

    const log = await calls(6);
    expect(log[0]).toMatchObject({ kind: "hook", name: "GET /count", status: 200, version: 1 });
    expect(log.at(-1)).toMatchObject({ status: 0, error: expect.stringContaining("hasn't set the secret") });
    // The secret's value never comes back out.
    const listed = await call("GET", `/v1/apps/${app.id}/secrets`, { token: owner.token });
    expect(listed.json.keys).toEqual([{ service: "secret:dishwasher_key", updatedAt: expect.any(String) }]);
  });

  it("answers 404 for an app that doesn't exist, has nothing live, or has no server", async () => {
    const owner = await signIn("owner");
    const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Empty" } })).json;
    for (const id of ["nope", app.id]) expect((await exports.default.fetch(new Request(`${BASE}/hooks/${id}/x`))).status).toBe(404);
  });
});

describe("logs", () => {
  it("keeps each call's lines apart, records errors as problems, and shows them only to the app's admins", async () => {
    const { owner, app, hook, calls } = await world();
    await Promise.all(Array.from({ length: 8 }, (_, n) => hook(`/slow?n=${n}`)));
    const log = (await calls(8)) as { lines: { level: string; text: string }[] }[];
    expect(log.map((c) => c.lines.length)).toEqual(Array(8).fill(2));
    expect(log[0]!.lines[0]).toMatchObject({ level: "log", text: 'hook /slow {"n":1}' });
    expect(new Set(log.map((c) => c.lines[1]!.text)).size).toBe(8);

    expect((await hook("/throw")).status).toBe(502);
    expect((await calls(9))[0]).toMatchObject({ error: "Broken on purpose" });
    const problems = (await call("GET", `/v1/apps/${app.id}/errors`, { token: owner.token })).json.errors;
    expect(problems[0]).toMatchObject({ message: "Broken on purpose", surface: "server", versions: [1] });
    expect(problems[0].stack).toContain("Broken on purpose");

    const stranger = await signIn("stranger");
    for (const p of ["server", "server/calls"]) expect((await call("GET", `/v1/apps/${app.id}/${p}`, { token: stranger.token })).status).toBeGreaterThanOrEqual(403);
  });
});

describe("scheduled jobs", () => {
  it("run once when due, move to the next time, and follow the live version", async () => {
    const { owner, app, save, live, calls } = await world();
    const info = async () => (await call("GET", `/v1/apps/${app.id}/server`, { token: owner.token })).json;
    const [job] = (await info()).schedules;
    expect(job).toMatchObject({ name: "weekly", cron: "0 9 * * 1", timezone: "UTC" });
    const tick = async (at: Date) => {
      const ctx = createExecutionContext();
      await Promise.all([runDueSchedules(env as unknown as Env, ctx, at), runDueSchedules(env as unknown as Env, ctx, at)]); // overlapping
      await waitOnExecutionContext(ctx);
    };
    const due = new Date(job.nextAt);
    await tick(new Date(due.getTime() - 60_000));
    expect(await calls(0)).toHaveLength(0);
    await tick(due);
    expect(await calls(1)).toEqual([expect.objectContaining({ kind: "schedule", name: "weekly", status: 204, error: null })]);
    expect(Date.parse((await info()).schedules[0].nextAt) - due.getTime()).toBe(7 * 86_400_000);

    // A draft's job runs by hand, on test data; when a version without jobs goes live, none are left.
    const draft = await save();
    expect((await call("POST", `/v1/apps/${app.id}/server/schedules/weekly/run`, { token: owner.token, body: { deploymentId: draft } })).json).toEqual({ ok: true, error: null });
    expect(await calls(1, "preview")).toHaveLength(1);
    expect((await call("POST", `/v1/apps/${app.id}/server/schedules/nope/run`, { token: owner.token, body: {} })).status).toBe(404);
    await live(await save({ ...MANIFEST, schedules: undefined }));
    expect((await info()).schedules).toEqual([]);
  });
});

describe("live previews", () => {
  it("run the server being written, on test data, until it changes or goes", async () => {
    const { owner, app } = await world();
    const session = async (server?: string | null) => (await call("POST", `/v1/apps/${app.id}/dev-token`, { token: owner.token, body: { manifest: MANIFEST, server } })).json.appToken;
    const ask = (token: string) => exports.default.fetch(new Request(`${BASE}/v1/server/${app.id}/x`, { headers: { Authorization: `Bearer ${token}` } }));
    expect((await ask(await session())).status).toBe(404);
    expect(await (await ask(await session(CODE))).json()).toMatchObject({ who: { env: "preview" } });
    expect((await ask(await session())).status).toBe(200); // just a new token
    const edited = `export default { fetch: () => new Response("edited") };`;
    expect(await (await ask(await session(edited))).text()).toBe("edited");
    expect((await ask(await session(null))).status).toBe(404);

    // The phone's preview build carries its server too, and never downloads it.
    const files = [["index.html", "<p>hi</p>"], ["server/index.js", edited]].map(([path, text]) => ({ path, base64: btoa(text!) }));
    await call("PUT", `/v1/apps/${app.id}/dev-build`, { token: owner.token, body: { manifest: MANIFEST, files } });
    const build = (await call("GET", `/v1/apps/${app.id}/dev-build`, { token: owner.token })).json;
    expect(build.files.map((f: { path: string }) => f.path)).toEqual(["index.html"]);
    expect(await (await ask(build.appToken)).text()).toBe("edited");
  });
});
