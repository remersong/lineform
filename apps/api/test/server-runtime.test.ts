import { describe, expect, it } from "vitest";
import { hostAllowed } from "../src/server-runtime";
import { call, signIn } from "./helpers";

describe("server runtime (ADR-031)", () => {
  it("matches declared hosts", () => {
    expect(hostAllowed("example.com", ["example.com"])).toBe(true);
    expect(hostAllowed("a.tile.example.com", ["*.example.com"])).toBe(true);
    expect(hostAllowed("example.com", ["*.example.com"])).toBe(false);
    expect(hostAllowed("badexample.com", ["*.example.com"])).toBe(false);
    expect(hostAllowed("evil.com", ["example.com"])).toBe(false);
  });

  it("runs server code in its own isolate with only the scoped Euclid object", async () => {
    expect((await call("GET", "/v1/dev/server-spike")).status).toBe(401);
    const me = await signIn("spiker");
    const res = await call("GET", "/v1/dev/server-spike", { token: me.token });
    expect(res.status).toBe(200);
    expect(res.json.me).toEqual({ appId: "spike-app", env: "preview" });
    expect(res.json.count).toBe(0);
    expect(res.json.hasDB).toBe(false);
    expect(String(res.json.blocked)).toMatch(/^403/);
  });
});
