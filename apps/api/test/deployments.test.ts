import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { verifyAppToken } from "../src/tokens";
import { call, fakeBundle, raw, signIn, SOURCE, uploadBundle } from "./helpers";

async function newApp(token: string) {
  return (await call("POST", "/v1/apps", { token, body: { name: "Meds" } })).json as { id: string };
}

async function addMember(appId: string, accountId: string, role = "member") {
  await env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, ?)").bind(appId, accountId, role).run();
}

describe("deployments", () => {
  it("stores source as a numbered source_only deployment", async () => {
    const { token } = await signIn();
    const app = await newApp(token);
    const res = await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: SOURCE, message: "first" } });
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ number: 1, status: "source_only", message: "first", createdVia: "web", live: false });
    expect(res.json.manifest.collections.doses.access).toBe("private");
  });

  it("merges changed files over the latest deployment and deletes nulls", async () => {
    const { token } = await signIn();
    const app = await newApp(token);
    await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: { ...SOURCE, "src/old.ts": "x" } } });
    const second = await call("POST", `/v1/apps/${app.id}/deployments`, {
      token,
      body: { files: { "src/new.ts": "y", "src/old.ts": null } },
    });
    expect(second.json.number).toBe(2);
    const source = await call("GET", `/v1/deployments/${second.json.id}/source`, { token });
    expect(Object.keys(source.json.files).sort()).toEqual(["lineform.json", "src/main.tsx", "src/new.ts"]);
  });

  it("refuses to save onto a stale base unless forced (ADR-019)", async () => {
    const { token } = await signIn();
    const app = await newApp(token);
    const v1 = (await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: { ...SOURCE, "src/a.ts": "1" } } })).json;
    // Someone else saves version 2 on top of version 1.
    await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { baseDeploymentId: v1.id, files: { "src/b.ts": "web edit" } } });
    // Our laptop still started from version 1.
    const stale = await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { baseDeploymentId: v1.id, files: { "src/a.ts": "2" } } });
    expect(stale.status).toBe(409);
    expect(stale.json.error).toMatchObject({ code: "conflict", latest: { number: 2, createdVia: "web" } });
    // Replacing anyway applies our changes to version 1, dropping version 2's.
    const forced = await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { baseDeploymentId: v1.id, files: { "src/a.ts": "2" }, force: true } });
    expect(forced.json.number).toBe(3);
    const src = (await call("GET", `/v1/deployments/${forced.json.id}/source`, { token })).json.files;
    expect(src["src/a.ts"]).toBe("2");
    expect(src["src/b.ts"]).toBeUndefined();
    // No base means "on top of the newest".
    const onTop = await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: { "src/c.ts": "c" } } });
    expect(onTop.status).toBe(201);
  });

  it("rejects invalid source with details", async () => {
    const { token } = await signIn();
    const app = await newApp(token);
    const res = await call("POST", `/v1/apps/${app.id}/deployments`, {
      token,
      body: { files: { "lineform.json": '{"name":"x"}', "../escape.ts": "" } },
    });
    expect(res.status).toBe(400);
    expect(res.json.error.details.length).toBeGreaterThanOrEqual(3);
  });

  it("records CLI deploys as created via cli", async () => {
    const { token } = await signIn();
    const app = await newApp(token);
    const pat = (await call("POST", "/v1/tokens", { token, body: { label: "cli" } })).json.token;
    const res = await call("POST", `/v1/apps/${app.id}/deployments`, { token: pat, body: { files: SOURCE } });
    expect(res.json.createdVia).toBe("cli");
  });

  it("only lets admins deploy; strangers get 404", async () => {
    const owner = await signIn("owner");
    const member = await signIn("member");
    const stranger = await signIn("stranger");
    const app = await newApp(owner.token);
    await addMember(app.id, member.accountId);
    expect((await call("POST", `/v1/apps/${app.id}/deployments`, { token: member.token, body: { files: SOURCE } })).status).toBe(403);
    expect((await call("POST", `/v1/apps/${app.id}/deployments`, { token: stranger.token, body: { files: SOURCE } })).status).toBe(404);
  });
});

describe("bundles, promote and launch", () => {
  async function readyDeployment() {
    const user = await signIn();
    const app = await newApp(user.token);
    const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token: user.token, body: { files: SOURCE } })).json;
    const bundle = await fakeBundle();
    const done = await uploadBundle(user.token, dep.id, bundle);
    return { ...user, app, dep, bundle, done };
  }

  it("keeps the npm versions a build used with source that came without them (ADR-042)", async () => {
    const { token } = await signIn();
    const app = await newApp(token);
    const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: SOURCE } })).json;
    const bundle = await fakeBundle();
    for (const [p, data] of Object.entries(bundle.files)) await raw("PUT", `/v1/deployments/${dep.id}/bundle/files/${p}`, { token, body: data });
    const lock = '{"version":1,"imports":{},"packages":{}}';
    const complete = () => call("POST", `/v1/deployments/${dep.id}/bundle/complete`, { token, body: { files: bundle.filesJson, lock } });
    expect((await complete()).json.status).toBe("ready");
    const source = (await call("GET", `/v1/deployments/${dep.id}/source`, { token })).json.files;
    expect(source).toEqual({ ...SOURCE, "lineform.lock.json": lock });
    // Never after it's ready.
    expect((await complete()).status).toBe(409);
  });

  it("completes a bundle whose files match files.json", async () => {
    const { done } = await readyDeployment();
    expect(done.status).toBe(200);
    expect(done.json.status).toBe("ready");
  });

  it("rejects a bundle whose files don't match files.json", async () => {
    const { token } = await signIn();
    const app = await newApp(token);
    const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: SOURCE } })).json;
    const bundle = await fakeBundle();
    bundle.filesJson[1]!.sha256 = "0".repeat(64);
    const res = await uploadBundle(token, dep.id, bundle);
    expect(res.status).toBe(400);
    expect(res.json.error.details.join()).toMatch(/doesn't match/);
  });

  it("rejects completing with a file that was never uploaded", async () => {
    const { token } = await signIn();
    const app = await newApp(token);
    const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: SOURCE } })).json;
    const bundle = await fakeBundle();
    const res = await call("POST", `/v1/deployments/${dep.id}/bundle/complete`, { token, body: { files: bundle.filesJson } });
    expect(res.status).toBe(400);
    expect(res.json.error.details.join()).toMatch(/wasn't uploaded/);
  });

  it("rejects disallowed bundle paths and any upload after ready (immutable)", async () => {
    const { token, dep } = await readyDeployment();
    expect((await raw("PUT", `/v1/deployments/${dep.id}/bundle/files/assets/x.js`, { token, body: "x" })).status).toBe(409);
    const other = await signIn();
    const app = await newApp(other.token);
    const fresh = (await call("POST", `/v1/apps/${app.id}/deployments`, { token: other.token, body: { files: SOURCE } })).json;
    expect((await raw("PUT", `/v1/deployments/${fresh.id}/bundle/files/run.sh`, { token: other.token, body: "x" })).status).toBe(400);
  });

  it("records build failures", async () => {
    const { token } = await signIn();
    const app = await newApp(token);
    const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: SOURCE } })).json;
    expect((await call("POST", `/v1/deployments/${dep.id}/bundle/fail`, { token, body: { buildLog: "src/App.tsx:1: boom" } })).status).toBe(204);
    const got = await call("GET", `/v1/deployments/${dep.id}`, { token });
    expect(got.json).toMatchObject({ status: "failed", buildLog: "src/App.tsx:1: boom" });
  });

  it("refuses to promote a deployment that isn't ready", async () => {
    const { token } = await signIn();
    const app = await newApp(token);
    const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: SOURCE } })).json;
    expect((await call("POST", `/v1/apps/${app.id}/promote`, { token, body: { deploymentId: dep.id } })).status).toBe(409);
  });

  it("launches the live version with a scoped app token and a working signed bundle URL", async () => {
    const { token, accountId, app, dep } = await readyDeployment();
    expect((await call("POST", `/v1/apps/${app.id}/launch`, { token, body: {} })).status).toBe(404); // nothing live yet
    expect((await call("POST", `/v1/apps/${app.id}/promote`, { token, body: { deploymentId: dep.id } })).status).toBe(200);

    const launch = await call("POST", `/v1/apps/${app.id}/launch`, { token, body: {} });
    expect(launch.status).toBe(200);
    expect(launch.json).toMatchObject({ env: "prod", role: "owner", deployment: { id: dep.id, number: 1 } });
    expect(launch.json.bundle.files.map((f: { path: string }) => f.path).sort()).toEqual(["assets/main-v1.js", "index.html"]);
    expect(launch.json.bundle.files[0].contentType).not.toBe("ignored");

    const claims = await verifyAppToken(launch.json.appToken, env.APP_TOKEN_SECRET);
    expect(claims).toMatchObject({ sub: accountId, app: app.id, env: "prod", role: "owner", dep: dep.id });

    const index = await raw("GET", launch.json.bundle.baseUrl);
    expect(index.status).toBe(200);
    expect(index.headers.get("Content-Type")).toMatch(/text\/html/);
    expect(index.headers.get("Content-Security-Policy")).toMatch(/connect-src https:\/\/api\.test/);
    expect(await index.text()).toMatch(/main-v1\.js/);
    const asset = await raw("GET", launch.json.bundle.baseUrl + "assets/main-v1.js");
    expect(asset.headers.get("Content-Type")).toMatch(/javascript/);
    expect(asset.headers.get("Access-Control-Allow-Origin")).toBe("*"); // opaque-origin iframes load modules via CORS
    // Client-side route falls back to index.html; a missing asset is a 404.
    expect(await (await raw("GET", launch.json.bundle.baseUrl + "history/week")).text()).toMatch(/main-v1\.js/);
    expect((await raw("GET", launch.json.bundle.baseUrl + "assets/nope.js")).status).toBe(404);
  });

  it("rejects tampered or mismatched bundle signatures", async () => {
    const { token, app, dep } = await readyDeployment();
    await call("POST", `/v1/apps/${app.id}/promote`, { token, body: { deploymentId: dep.id } });
    const { baseUrl } = (await call("POST", `/v1/apps/${app.id}/launch`, { token, body: {} })).json.bundle;
    const segment = new URL(baseUrl).pathname.split("/")[2]!;
    const [exp, account, mac] = segment.split(".");
    expect((await raw("GET", baseUrl.replace(segment, `${Number(exp) + 60}.${account}.${mac}`))).status).toBe(403);
    expect((await raw("GET", baseUrl.replace(dep.id, crypto.randomUUID()))).status).toBe(403);
    expect((await raw("GET", baseUrl.replace(segment, `${Math.floor(Date.now() / 1000) - 10}.${account}.${mac}`))).status).toBe(403);
  });

  it("launches previews for admins only, in the preview env", async () => {
    const { token, app, dep } = await readyDeployment();
    const preview = await call("POST", `/v1/apps/${app.id}/launch`, { token, body: { deploymentId: dep.id } });
    expect(preview.json.env).toBe("preview");
    const member = await signIn("member");
    await addMember(app.id, member.accountId);
    expect((await call("POST", `/v1/apps/${app.id}/launch`, { token: member.token, body: { deploymentId: dep.id } })).status).toBe(403);
  });

  it("lets members launch the live version with their own role", async () => {
    const { token, app, dep } = await readyDeployment();
    await call("POST", `/v1/apps/${app.id}/promote`, { token, body: { deploymentId: dep.id } });
    const member = await signIn("member");
    await addMember(app.id, member.accountId);
    const launch = await call("POST", `/v1/apps/${app.id}/launch`, { token: member.token, body: {} });
    expect(launch.json).toMatchObject({ env: "prod", role: "member" });
    expect((await call("GET", `/v1/apps/${app.id}/deployments`, { token: member.token })).status).toBe(403);
  });

  it("lists deployments newest first with the live flag", async () => {
    const { token, app, dep } = await readyDeployment();
    await call("POST", `/v1/apps/${app.id}/promote`, { token, body: { deploymentId: dep.id } });
    await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: { "src/b.ts": "b" } } });
    const list = await call("GET", `/v1/apps/${app.id}/deployments`, { token });
    expect(list.json.map((d: { number: number; live: boolean }) => [d.number, d.live])).toEqual([
      [2, false],
      [1, true],
    ]);
  });

  it("refreshes prod tokens against the current live deployment, never an older one", async () => {
    const { token, app, dep } = await readyDeployment();
    await call("POST", `/v1/apps/${app.id}/promote`, { token, body: { deploymentId: dep.id } });
    const second = (await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: { "src/b.ts": "b" } } })).json;
    await uploadBundle(token, second.id, await fakeBundle("v2"));
    await call("POST", `/v1/apps/${app.id}/promote`, { token, body: { deploymentId: second.id } });

    const refreshed = await call("POST", `/v1/apps/${app.id}/token`, { token, body: {} });
    expect(refreshed.json).toMatchObject({ env: "prod", deployment: { id: second.id } });
    expect((await verifyAppToken(refreshed.json.appToken, env.APP_TOKEN_SECRET))!.dep).toBe(second.id);

    // A member can't pin a token to the old deployment (that's preview, admin-only).
    const member = await signIn("member");
    await addMember(app.id, member.accountId);
    expect((await call("POST", `/v1/apps/${app.id}/token`, { token: member.token, body: { deploymentId: dep.id } })).status).toBe(403);
  });

  it("doesn't offer a rolled-back version as new again", async () => {
    const { token, app, dep } = await readyDeployment();
    await call("POST", `/v1/apps/${app.id}/promote`, { token, body: { deploymentId: dep.id } });
    const v2 = (await call("POST", `/v1/apps/${app.id}/deployments`, { token, body: { files: { "src/b.ts": "b" } } })).json;
    await uploadBundle(token, v2.id, await fakeBundle("v2"));
    expect((await call("GET", `/v1/apps/${app.id}`, { token })).json.pendingDeployment.number).toBe(2);
    await call("POST", `/v1/apps/${app.id}/promote`, { token, body: { deploymentId: v2.id } });
    await call("POST", `/v1/apps/${app.id}/promote`, { token, body: { deploymentId: dep.id } }); // roll back to v1
    expect((await call("GET", `/v1/apps/${app.id}`, { token })).json.pendingDeployment).toBeNull();
    const list = (await call("GET", `/v1/apps/${app.id}/deployments`, { token })).json;
    expect(list.map((d: { number: number; wasLive: boolean }) => [d.number, d.wasLive])).toEqual([[2, true], [1, true]]);
  });
});

