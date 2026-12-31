import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { call, signIn } from "./helpers";

const start = async (label = "Lineform helper on grok") => (await call("POST", "/v1/auth/link", { body: { label } })).json;
const poll = (secret: string) => call("POST", "/v1/auth/link/token", { body: { secret } });
const answer = (code: string, token: string | undefined, allow = true) => call("POST", `/v1/auth/link/${code}/answer`, { token, body: { allow } });

describe("signing in a helper on another computer", () => {
  it("waits for the person, then works once, as them", async () => {
    const sam = await signIn("sam");
    const link = await start();
    expect(link.url).toMatch(new RegExp(`/connect/${link.code}$`));
    expect((await poll(link.secret)).json).toEqual({ status: "waiting" });
    expect((await call("GET", `/v1/auth/link/${link.code}`, { token: sam.token })).json).toEqual({ label: "Lineform helper on grok" });
    expect((await answer(link.code, sam.token)).status).toBe(200);

    const both = await Promise.all([poll(link.secret), poll(link.secret)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 404]);
    const { token } = both.find((r) => r.status === 200)!.json;
    expect((await call("GET", "/v1/me", { token })).json.email).toBe(sam.email);
    const listed = (await call("GET", "/v1/tokens", { token: sam.token })).json.tokens;
    expect(listed).toMatchObject([{ kind: "cli", label: "Lineform helper on grok" }]);
  });

  it("the link alone gives nobody anything", async () => {
    const link = await start();
    expect((await call("GET", `/v1/auth/link/${link.code}`)).status).toBe(401);
    expect((await answer(link.code, undefined)).status).toBe(401);
    expect((await poll(link.code)).status).toBe(404);
  });

  it("can be refused, answered only once, and not by another helper", async () => {
    const [sam, eva] = [await signIn("sam2"), await signIn("eva")];
    const no = await start();
    await answer(no.code, sam.token, false);
    expect((await poll(no.secret)).status).toBe(403);
    expect((await answer(no.code, sam.token)).status).toBe(404);

    const yes = await start();
    await answer(yes.code, sam.token);
    expect((await answer(yes.code, eva.token)).status).toBe(404);
    const { token } = (await poll(yes.secret)).json;
    expect((await call("GET", "/v1/me", { token })).json.email).toBe(sam.email);
    expect((await answer((await start()).code, token)).status).toBe(403);
  });

  it("runs out", async () => {
    const sam = await signIn("sam3");
    const link = await start();
    await env.DB.prepare("update sign_in_links set expires_at = '2020-01-01T00:00:00.000Z' where code = ?").bind(link.code).run();
    expect((await call("GET", `/v1/auth/link/${link.code}`, { token: sam.token })).status).toBe(404);
    expect((await answer(link.code, sam.token)).status).toBe(404);
    expect((await poll(link.secret)).status).toBe(404);
  });
});
