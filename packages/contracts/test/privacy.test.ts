// @ts-expect-error this package has no types for Node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { copyPrivacy, GUARD, privacyOf, serverReads, widened, withGuard, type Manifest } from "../src";

const m = (collections: Manifest["collections"], more: object = {}) => ({ name: "Turns", collections, ...more }) as unknown as Manifest;
const v = (manifest: Manifest, server = false) => ({ manifest, server });

describe("who can see what you add (ADR-053)", () => {
  it("only promises that nobody can when the app has no way to pass it on", () => {
    const notes = m({ notes: { access: "private" }, tips: { access: "readonly" } });
    expect(privacyOf(notes, false).sealed).toBe(true);
    expect(privacyOf(notes, true).sealed).toBe(false);
    expect(privacyOf({ ...notes, connects: ["example.com"] }, false).sealed).toBe(false);
    expect(privacyOf({ ...notes, services: { ai: { url: "https://ai.example.com/v1" } } } as never, false).sealed).toBe(false);
    expect(privacyOf(m({ notes: { access: "private", guests: { add: true } } }), false).sealed).toBe(false);
    for (const access of ["shared", "sent", "collect"] as const) expect(privacyOf(m({ notes: { access: "private" }, x: { access } }), false).sealed).toBe(false);
  });

  it("says who sees each thing, and when the server reads it", () => {
    const { lines } = privacyOf(m({ chores: { access: "shared" }, votes: { access: "private", serverReads: true } }), true);
    expect(lines).toContain("Everyone in the app sees: chores");
    expect(lines).toContain("The app's server, written by its maker, reads everyone's: votes");
  });

  it("servers read what everyone sees or only they write, and nothing else without saying so", () => {
    const x = m({ a: { access: "shared" }, b: { access: "private" }, c: { access: "private", serverReads: true }, d: { access: "private", write: "server" }, e: { on: "b" }, f: { on: "c" } });
    expect(["a", "b", "c", "d", "e", "f"].map((c) => serverReads(x, c))).toEqual([true, false, true, true, false, true]);
    expect(serverReads(m({ a: { access: "shared" } }, { sharing: "connections" }), "a")).toBe(false);
  });

  it("asks again when a version shows more, not when it shows less or the same", () => {
    const before = v(m({ notes: { access: "private" }, chores: { access: "shared" } }));
    expect(widened(before, before)).toEqual([]);
    expect(widened(before, v(m({ notes: { access: "shared" }, chores: { access: "shared" } })))).toEqual(["What you add to notes can be seen by everyone in the app"]);
    expect(widened(before, v(m({ notes: { access: "private" }, chores: { access: "private" } })))).toEqual([]);
    expect(widened(before, v(before.manifest, true))).toHaveLength(1);
    expect(widened(before, v({ ...before.manifest, connects: ["example.com"] }))).toEqual(["The app can send data to example.com"]);
    expect(widened(v(before.manifest, true), v(m({ notes: { access: "private", serverReads: true }, chores: { access: "shared" } }), true))).toEqual(["The app's server can read everyone's notes"]);
    // Somewhere new to share things is only news where nothing could be shared before.
    const alone = v(m({ notes: { access: "private" } }));
    expect(widened(alone, v(m({ notes: { access: "private" }, feed: { access: "shared" } })))).toHaveLength(1);
    expect(widened(before, v(m({ notes: { access: "private" }, chores: { access: "shared" }, feed: { access: "shared" } })))).toEqual([]);
  });

  it("your own copy: where it can send things", () => {
    expect(copyPrivacy(m({ a: { access: "shared" } }))[1]).toBe("It isn't allowed to send what you add anywhere.");
    expect(copyPrivacy({ ...m({}), connects: ["example.com"] })[1]).toContain("example.com");
  });
});

describe("the guard", () => {
  it("runs before anything of the app's", () => {
    expect(withGuard("<!doctype html><script>app</script>", "<script>guard</script>")).toBe("<!doctype html><script>guard</script><script>app</script>");
    expect(withGuard("<script>app</script>", "<script>guard</script>")).toBe("<script>guard</script><script>app</script>");
    expect(withGuard("<!doctype html><template shadowrootmode=open>", "")).toContain("data-shadowrootmode");
    expect(GUARD.toLowerCase()).not.toContain("</script");
    new Function(GUARD); // parses
  });
  it("is the same one in the iPhone app (node packages/contracts/scripts/guard-for-ios.mjs)", () => {
    expect(readFileSync(new URL("../../../apps/ios/Sources/guard.js", import.meta.url), "utf8")).toContain(GUARD);
  });
});
