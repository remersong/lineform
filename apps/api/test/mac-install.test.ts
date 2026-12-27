import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

describe("installing the Mac app", () => {
  it("serves a script that installs from this site, as text people can read", async () => {
    const res = await SELF.fetch("https://api.test/mac.sh");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/plain");
    const script = await res.text();
    expect(script.startsWith("#!/bin/bash")).toBe(true);
    expect(script).toContain('site="https://api.test"');
    expect(script).toContain("shasum -a 256");
    // Run only by the last line, so half a download does nothing.
    expect(script.trimEnd().endsWith("\nmain")).toBe(true);
  });
});
