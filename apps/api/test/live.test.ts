import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { BASE, call, fakeBundle, MANIFEST, signIn, uploadBundle } from "./helpers";

async function world() {
  const owner = await signIn("owner");
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Live test" } })).json;
  const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token: owner.token, body: { files: { "lineform.json": MANIFEST, "src/main.tsx": "" } } })).json;
  await uploadBundle(owner.token, dep.id, await fakeBundle());
  await call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId: dep.id } });
  const token = (await call("POST", `/v1/apps/${app.id}/launch`, { token: owner.token, body: {} })).json.appToken as string;
  return { app, token };
}

async function connect(protocol: string) {
  const res = await exports.default.fetch(new Request(`${BASE}/v1/live`, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": protocol } }));
  return res;
}

describe("live data (ADR-032)", () => {
  it("tells connected apps which collection changed, and nothing else", async () => {
    const { token } = await world();
    const res = await connect(`lineform, ${token}`);
    expect(res.status).toBe(101);
    expect(res.headers.get("Sec-WebSocket-Protocol")).toBe("lineform");
    const ws = res.webSocket!;
    ws.accept();
    const messages: string[] = [];
    const got = new Promise<void>((resolve) => ws.addEventListener("message", (e) => (messages.push(String(e.data)), resolve())));

    await exports.default.fetch(new Request(`${BASE}/v1/data/doses`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ secret: "75 mg" }) }));
    await got;
    expect(JSON.parse(messages[0]!)).toEqual({ type: "change", collection: "doses" });
    expect(messages[0]).not.toContain("75 mg");
    ws.close();
  });

  it("needs an app token", async () => {
    expect((await connect("lineform, nope")).status).toBe(401);
    expect((await exports.default.fetch(new Request(`${BASE}/v1/live`))).status).toBe(426);
  });
});
