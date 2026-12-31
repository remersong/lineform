import { describe, expect, it } from "vitest";
import { ageRatingOf, appCsp, bundlePathError, capabilitiesOf, contentTypeFor, diffSource, mergeSource, parseManifest, manifestWarnings, sharingOf, type Manifest, selectSourceFiles, validateFilesJson, validateSource } from "../src";

const manifest = JSON.stringify({ name: "Meds", collections: { doses: { access: "private" } } });
const good = { "lineform.json": manifest, "src/main.tsx": "export {}" };

describe("manifest", () => {
  it("accepts a valid manifest", () => {
    expect(parseManifest(manifest).ok).toBe(true);
  });
  it("rejects missing collections, bad names, unknown modes and unknown keys", () => {
    expect(parseManifest(JSON.stringify({ name: "x" })).ok).toBe(false);
    expect(parseManifest(JSON.stringify({ name: "x", collections: { "Bad-Name": { access: "private" } } })).ok).toBe(false);
    expect(parseManifest(JSON.stringify({ name: "x", collections: { a: { access: "public" } } })).ok).toBe(false);
    expect(parseManifest(JSON.stringify({ name: "x", collections: {}, extra: 1 })).ok).toBe(false);
    expect(parseManifest("{nope").ok).toBe(false);
  });
});

describe("source", () => {
  it("accepts a minimal app", () => {
    expect(validateSource(good)).toMatchObject({ ok: true, manifest: { name: "Meds" } });
  });
  it("rejects traversal, unsupported files, a missing entry point and oversize source", () => {
    const bad = validateSource({ "lineform.json": manifest, "../x.ts": "", "src/logo.png": "", "README.md": "" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors).toHaveLength(4);
    const big = validateSource({ ...good, "src/big.ts": "x".repeat(2 * 1024 * 1024 + 1) });
    expect(big.ok).toBe(false);
  });
  it("merges changes and deletions over a base", () => {
    expect(mergeSource({ a: "1", b: "2" }, { b: null, c: "3" })).toEqual({ a: "1", c: "3" });
  });
});

describe("diffSource and selectSourceFiles", () => {
  it("diffs changed, added and removed files", () => {
    expect(diffSource({ a: "1", b: "changed", c: "new" }, { a: "1", b: "old", d: "gone" })).toEqual({ b: "changed", c: "new", d: null });
  });
  it("strips a shared top folder and keeps only deployable files", () => {
    const r = selectSourceFiles({
      "groceries/lineform.json": "{}",
      "groceries/index.html": "<html>",
      "groceries/src/App.tsx": "x",
      "groceries/src/css.d.ts": "d",
      "groceries/package.json": "{}",
      "groceries/node_modules/react/index.js": "r",
      "groceries/.lineform/project.json": "{}",
    });
    expect(Object.keys(r.files).sort()).toEqual(["index.html", "lineform.json", "src/App.tsx"]);
    expect(r.ignored).toBe(4);
  });
  it("leaves paths alone when files are already at the root", () => {
    expect(Object.keys(selectSourceFiles({ "lineform.json": "{}", "src/main.tsx": "m" }).files)).toEqual(["lineform.json", "src/main.tsx"]);
  });
});

describe("bundle", () => {
  const entry = (path: string, size = 10) => ({ path, sha256: "a".repeat(64), size, contentType: "x" });
  it("allows index.html and typed assets only", () => {
    expect(bundlePathError("index.html")).toBeNull();
    expect(bundlePathError("assets/main-ABC.js")).toBeNull();
    expect(bundlePathError("other.js")).not.toBeNull();
    expect(bundlePathError("assets/run.sh")).not.toBeNull();
    expect(bundlePathError("assets/../index.html")).not.toBeNull();
    expect(bundlePathError("assets/engine.wasm")).toBeNull();
    expect(contentTypeFor("assets/engine.wasm")).toBe("application/wasm");
    expect(contentTypeFor("assets/x.css")).toBe("text/css; charset=utf-8");
  });
  it("requires index.html and enforces size limits", () => {
    expect(validateFilesJson([entry("index.html"), entry("assets/a.js")])).toEqual([]);
    expect(validateFilesJson([entry("assets/a.js")])).toContain("Bundle is missing index.html");
    expect(validateFilesJson([entry("index.html"), entry("assets/a.js", 6 * 1024 * 1024)]).length).toBe(1);
    expect(validateFilesJson([entry("index.html"), entry("index.html")])).toContain('Duplicate bundle path "index.html"');
  });
});

describe("integrations in the manifest", () => {
  const base = { name: "X", collections: { events: { access: "shared" }, notes: { access: "private" } } };
  const parse = (extra: object) => parseManifest(JSON.stringify({ ...base, ...extra }));

  it("accepts declared hosts, services, exports, reads and device features", () => {
    const r = parse({
      connects: ["api.mapbox.com", "*.tile.openstreetmap.org"],
      services: { maps: { url: "https://maps.googleapis.com/maps/api", key: { query: "key" } } },
      exports: { events: "read" },
      reads: ["970493d1-2b21-4081-bb7f-69cca8aa56f5"],
      device: ["location"],
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(capabilitiesOf(r.manifest)).toEqual({
      connects: ["api.mapbox.com", "*.tile.openstreetmap.org"],
      services: ["maps.googleapis.com"],
      reads: ["970493d1-2b21-4081-bb7f-69cca8aa56f5"],
      device: ["location"],
    });
  });

  it("rejects hosts that aren't public hostnames", () => {
    for (const h of ["10.0.0.1", "localhost", "printer.local", "https://a.com", "a.com/x", "a.com:443", "*.com"]) expect(parse({ connects: [h] }).ok, h).toBe(false);
  });

  it("rejects service URLs that aren't plain public https", () => {
    for (const url of ["http://a.example-api.com", "https://localhost", "https://1.2.3.4", "https://a.example-api.com:8443", "https://u:p@a.example-api.com", "https://a.example-api.com?x=1"])
      expect(parse({ services: { s: { url } } }).ok, url).toBe(false);
  });

  it("only exports shared or readonly collections that exist", () => {
    expect(parse({ exports: { notes: "read" } }).ok).toBe(false);
    expect(parse({ exports: { missing: "read" } }).ok).toBe(false);
  });

  it("puts declared hosts in the CSP", () => {
    expect(appCsp("https://api.test", ["api.mapbox.com"])).toContain("connect-src https://api.test wss://api.test https://api.mapbox.com");
    expect(appCsp("https://api.test")).toContain("connect-src https://api.test wss://api.test 'self' data: blob:;");
    expect(appCsp("https://api.test", [], "inline")).toContain("script-src 'unsafe-inline'");
  });
  it("allows WebAssembly and workers but never eval, and nothing new to connect to (ADR-051)", () => {
    for (const self of ["'self'", "inline", "https://api.test"] as const) {
      const rules: Record<string, string[]> = Object.fromEntries(appCsp("https://api.test", [], self).split("; ").map((r) => [r.split(" ")[0], r.split(" ").slice(1)]));
      expect(rules["script-src"]).toContain("'wasm-unsafe-eval'");
      expect(rules["script-src"]).not.toContain("'unsafe-eval'");
      expect(rules["worker-src"]).toContain("blob:");
      expect(rules["default-src"]).toEqual(["'none'"]);
      expect(rules["connect-src"]!.filter((s) => !["https://api.test", "wss://api.test", "'self'", "data:", "blob:"].includes(s))).toEqual([]);
    }
    expect(appCsp("https://api.test")).toContain("script-src 'self' 'wasm-unsafe-eval';"); // served pages run no inline or blob: script
  });
});

describe("collections and sharing (ADR-034)", () => {
  const parse = (m: object) => parseManifest(JSON.stringify({ name: "X", ...m }));
  const ok = (collections: object) => parse({ collections }).ok;
  it('takes "access" or "on", and "edit" where it means something', () => {
    expect(ok({ photos: { access: "shared", edit: "anyone" }, comments: { on: "photos" }, likes: { on: "comments", edit: "anyone" }, chats: { access: "sent" } })).toBe(true);
    expect(ok({ photos: {} })).toBe(false);
    expect(ok({ photos: { access: "shared" }, comments: { access: "shared", on: "photos" } })).toBe(false);
    expect(ok({ notes: { access: "private", edit: "anyone" } })).toBe(false);
    expect(ok({ votes: { access: "private", write: "server" }, likes: { on: "votes", write: "server" } })).toBe(true);
    expect(ok({ scores: { access: "shared", edit: "anyone", write: "server" } })).toBe(false);
    expect(ok({ comments: { on: "photos" } })).toBe(false);
    expect(ok({ comments: { on: "constructor" } })).toBe(false);
    expect(ok({ a: { on: "b" }, b: { on: "a" } })).toBe(false);
  });
  it("takes the new names, and warns about the old ones", () => {
    for (const sharing of ["everyone", "groups", "connections"]) expect(manifestWarnings((parse({ collections: {}, contains: [], sharing }) as { manifest: Manifest }).manifest)).toEqual([]);
    expect(manifestWarnings((parse({ collections: {}, sharing: "circles" }) as { manifest: Manifest }).manifest)[0]).toContain('"connections"');
    // "friends" was the name for a day (ADR-034): the same rules, with a warning.
    const read = (sharing: string) => (parse({ collections: {}, sharing }) as { manifest: Manifest }).manifest;
    expect(sharingOf(read("friends"))).toEqual(sharingOf(read("connections")));
    expect(manifestWarnings(read("friends"))[0]).toContain('"connections"');
    expect(parse({ collections: {}, sharing: "friend" }).ok).toBe(false);
  });
});

describe("age ratings", () => {
  it("come from what's in the app: the oldest thing decides, and a moderator can only raise it", () => {
    expect(ageRatingOf({ contains: [] })).toBe(13);
    expect(ageRatingOf({ contains: ["medical"] })).toBe(16);
    expect(ageRatingOf({ contains: ["medical", "alcohol"] })).toBe(18);
    expect(ageRatingOf({ contains: [] }, 16)).toBe(16);
    expect(ageRatingOf({ contains: ["alcohol"] }, 16)).toBe(18);
  });
  it("an app that doesn't say has none, and building it says so", () => {
    expect(ageRatingOf({})).toBe(null);
    expect(ageRatingOf(null, 18)).toBe(18);
    const read = (m: object) => parseManifest(JSON.stringify({ name: "Snaps", collections: {}, ...m }));
    const m = read({}) as { manifest: Manifest };
    expect(manifestWarnings(m.manifest)[0]).toContain('"contains": []');
    expect(read({ contains: ["nonsense"] }).ok).toBe(false);
  });
});
