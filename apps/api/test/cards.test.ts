import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, fakeBundle, raw, signIn, uploadBundle } from "./helpers";

// Library cards (ADR-029): one request returns each card's declared data, read as the caller.
const MANIFEST = JSON.stringify({
  name: "Meds",
  collections: { doses: { access: "private" }, notes: { access: "shared" } },
  card: { data: { today: { collection: "doses", id: "{date}" }, recent: { collection: "notes", orderBy: "-createdAt", limit: 2 }, people: { members: true } } },
});

async function appWithCard() {
  const owner = await signIn("owner");
  const app = (await call("POST", "/v1/apps", { token: owner.token, body: { name: "Meds" } })).json;
  const dep = (await call("POST", `/v1/apps/${app.id}/deployments`, { token: owner.token, body: { files: { "euclid.json": MANIFEST, "src/main.tsx": "", "src/card.tsx": "" } } })).json;
  const bundle = await fakeBundle();
  bundle.files["card.html"] = "<!doctype html><div id=card></div><script>window.__euclidCardInput</script>";
  const { sha256Hex } = await import("@euclid/contracts");
  const bytes = new TextEncoder().encode(bundle.files["card.html"]);
  bundle.filesJson.push({ path: "card.html", sha256: await sha256Hex(bytes), size: bytes.byteLength, contentType: "ignored" });
  expect((await uploadBundle(owner.token, dep.id, bundle)).status).toBe(200);
  await call("POST", `/v1/apps/${app.id}/promote`, { token: owner.token, body: { deploymentId: dep.id } });
  const appToken = (await call("POST", `/v1/apps/${app.id}/launch`, { token: owner.token, body: {} })).json.appToken as string;
  return { owner, app, dep, appToken };
}

describe("cards", () => {
  it("lists apps with cards and reads their data as the caller", async () => {
    const { owner, app, dep, appToken } = await appWithCard();
    expect((await call("GET", `/v1/apps/${app.id}`, { token: owner.token })).json.hasCard).toBe(true);

    await call("PUT", "/v1/data/doses/2026-12-24", { token: appToken, body: { takenAt: "2026-12-24T09:14:00Z" } });
    for (const text of ["a", "b", "c"]) await call("POST", "/v1/data/notes", { token: appToken, body: { text } });

    const res = await call("GET", "/v1/cards?date=2026-12-24", { token: owner.token });
    expect(res.status).toBe(200);
    const card = res.json.cards.find((c: { appId: string }) => c.appId === app.id);
    expect(card.deploymentId).toBe(dep.id);
    expect(card.data.today).toMatchObject({ id: "2026-12-24", takenAt: "2026-12-24T09:14:00Z" });
    expect(card.data.recent.map((n: { text: string }) => n.text)).toEqual(["c", "b"]);
    expect(card.data.people).toEqual([{ id: owner.accountId, name: expect.any(String), isYou: true }]);

    const tomorrow = await call("GET", "/v1/cards?date=2026-12-25", { token: owner.token });
    expect(tomorrow.json.cards.find((c: { appId: string }) => c.appId === app.id).data.today).toBeNull();

    const script = await raw("GET", `/v1/cards/${dep.id}/card.html`, { token: owner.token });
    expect(script.status).toBe(200);
    expect(await script.text()).toContain("__euclidCardInput");
  });

  it("gives other members their own private data, and strangers nothing", async () => {
    const { app, dep, appToken } = await appWithCard();
    await call("PUT", "/v1/data/doses/2026-12-24", { token: appToken, body: { takenAt: "x" } });
    const member = await signIn("member");
    await env.DB.prepare("insert into app_members (app_id, account_id, role) values (?, ?, 'member')").bind(app.id, member.accountId).run();
    const mine = (await call("GET", "/v1/cards?date=2026-12-24", { token: member.token })).json.cards.find((c: { appId: string }) => c.appId === app.id);
    expect(mine.data.today).toBeNull(); // the owner's private dose isn't theirs

    const stranger = await signIn("stranger");
    expect((await call("GET", "/v1/cards?date=2026-12-24", { token: stranger.token })).json.cards.some((c: { appId: string }) => c.appId === app.id)).toBe(false);
    expect((await raw("GET", `/v1/cards/${dep.id}/card.html`, { token: stranger.token })).status).toBe(404);
  });

  it("gives a live-preview session its card data from test data and the working euclid.json", async () => {
    const { owner, app } = await appWithCard();
    const manifest = { name: "Meds", collections: { doses: { access: "private" } }, card: { data: { today: { collection: "doses", id: "{date}" } } } };
    const dev = (await call("POST", `/v1/apps/${app.id}/dev-token`, { token: owner.token, body: { manifest } })).json.appToken as string;
    await call("PUT", "/v1/data/doses/2026-12-24", { token: dev, body: { takenAt: "test" } });
    const r = await call("POST", "/v1/card-data", { token: dev, body: { date: "2026-12-24" } });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ declared: true, data: { today: { takenAt: "test" } } });
    // Production's card data didn't see the test dose.
    const prod = (await call("GET", "/v1/cards?date=2026-12-24", { token: owner.token })).json.cards.find((c: { appId: string }) => c.appId === app.id);
    expect(prod.data.today).toBeNull();
  });

  it("stores a designed icon on the app", async () => {
    const { owner, app } = await appWithCard();
    const iconDesign = {
      v: 1,
      symbol: { kind: "drawing", color: "#ffffff", width: 8, paths: ["M10 10 C 20 20, 30 30, 40 40"] },
      background: { kind: "radial", stops: [{ color: "#3fa06f", at: 0 }, { color: "#123f2c", at: 1 }], angle: 160, center: { x: 0.25, y: 0.15 }, grain: 0.2 },
      finish: "gloss",
      scale: 0.6,
    };
    const res = await call("PATCH", `/v1/apps/${app.id}`, { token: owner.token, body: { iconDesign } });
    expect(res.status).toBe(200);
    expect(res.json.iconDesign).toEqual(iconDesign);
    const bad = await call("PATCH", `/v1/apps/${app.id}`, { token: owner.token, body: { iconDesign: { ...iconDesign, finish: "velvet" } } });
    expect(bad.status).toBe(400);
    expect((await call("PATCH", `/v1/apps/${app.id}`, { token: owner.token, body: { iconDesign: null } })).json.iconDesign).toBeNull();
  });
});
