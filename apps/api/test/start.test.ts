import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { call, signIn } from "./helpers";

describe("setting up an AI tool", () => {
  it("serves the instructions to anyone, with this site's own address", async () => {
    const res = await SELF.fetch("https://api.test/start.md");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/markdown");
    const text = await res.text();
    expect(text).toContain("https://api.test/lineform.mjs");
    expect(text).toContain("node lineform.mjs login");
    // A chat that can't run commands is told so before the steps, with somewhere to send the person.
    expect(text.indexOf("https://api.test/start/paste")).toBeGreaterThan(0);
    expect(text.indexOf("https://api.test/start/paste")).toBeLessThan(text.indexOf("node --version"));
  });

  it("opens Lineform when the page where an AI connects has nothing to connect, and explains a link that doesn't work", async () => {
    const res = await SELF.fetch("https://api.test/v1/auth/review-login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "app-review@lineform.invalid", password: "test-review-password", surface: "web" }) });
    const Cookie = res.headers.get("Set-Cookie")!.split(";")[0]!;
    const open = (path: string) => SELF.fetch(`https://api.test${path}`, { headers: { Cookie }, redirect: "manual" });
    const bare = await open("/authorize");
    expect([bare.status, bare.headers.get("Location")]).toEqual([302, "/"]);
    const broken = await open("/authorize?client_id=x");
    expect(broken.status).toBe(400);
    expect(await broken.text()).toContain("This link didn't work");
  });

  it("shows OpenAI's token, only when there is one, and nothing else", async () => {
    const { authorizeRoutes } = await import("../src/mcp");
    const get = (env: object) => authorizeRoutes.request("/.well-known/openai-apps-challenge", {}, env);
    expect((await get({})).status).toBe(404);
    const res = await get({ OPENAI_CHALLENGE: "abc-123\n" });
    expect(res.headers.get("Content-Type")).toContain("text/plain");
    expect(await res.text()).toBe("abc-123");
  });

  it("gives a new app the icon its maker chose, once, and never the template's", async () => {
    const me = await signIn();
    const app = (await call("POST", "/v1/apps", { token: me.token, body: { name: "Turns" } })).json;
    const { files } = (await call("GET", "/v1/template", { token: me.token })).json;
    const source = { "lineform.json": files["lineform.json"], "index.html": files["index.html"], "src/main.tsx": files["src/main.tsx"] };
    const save = (icon?: string) =>
      call("POST", `/v1/apps/${app.id}/deployments`, { token: me.token, body: { files: { ...source, ...(icon && { "lineform.json": JSON.stringify({ name: "Turns", icon, color: "#7c3aed", collections: { chores: { access: "shared" } } }) }) } } });
    const icon = async () => (await call("GET", `/v1/apps/${app.id}`, { token: me.token })).json.iconDesign;
    expect((await save()).status).toBe(201);
    expect(await icon()).toBeNull();
    expect((await save("🧮")).status).toBe(201); // not a Lucide name
    expect(await icon()).toBeNull();
    await save("repeat");
    expect(await icon()).toMatchObject({ mark: { kind: "glyph", name: "repeat" }, fill: { color: "#7c3aed" } });
    await save("vote");
    expect((await icon()).mark.name).toBe("repeat");
  });
});
