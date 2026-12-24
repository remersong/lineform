import { describe, expect, it } from "vitest";
import { bundlePathError, contentTypeFor, diffSource, mergeSource, parseManifest, selectSourceFiles, validateFilesJson, validateSource } from "../src";

const manifest = JSON.stringify({ name: "Meds", collections: { doses: { access: "private" } } });
const good = { "euclid.json": manifest, "src/main.tsx": "export {}" };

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
    const bad = validateSource({ "euclid.json": manifest, "../x.ts": "", "src/logo.png": "", "README.md": "" });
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
      "groceries/euclid.json": "{}",
      "groceries/index.html": "<html>",
      "groceries/src/App.tsx": "x",
      "groceries/src/css.d.ts": "d",
      "groceries/package.json": "{}",
      "groceries/node_modules/react/index.js": "r",
      "groceries/.euclid/project.json": "{}",
    });
    expect(Object.keys(r.files).sort()).toEqual(["euclid.json", "index.html", "src/App.tsx"]);
    expect(r.ignored).toBe(4);
  });
  it("leaves paths alone when files are already at the root", () => {
    expect(Object.keys(selectSourceFiles({ "euclid.json": "{}", "src/main.tsx": "m" }).files)).toEqual(["euclid.json", "src/main.tsx"]);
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
    expect(contentTypeFor("assets/x.css")).toBe("text/css; charset=utf-8");
  });
  it("requires index.html and enforces size limits", () => {
    expect(validateFilesJson([entry("index.html"), entry("assets/a.js")])).toEqual([]);
    expect(validateFilesJson([entry("assets/a.js")])).toContain("Bundle is missing index.html");
    expect(validateFilesJson([entry("index.html"), entry("assets/a.js", 6 * 1024 * 1024)]).length).toBe(1);
    expect(validateFilesJson([entry("index.html"), entry("index.html")])).toContain('Duplicate bundle path "index.html"');
  });
});
