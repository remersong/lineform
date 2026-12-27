import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { collectSource, diffSource, writeSource } from "../src/source";

function project(files: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), "lineform-cli-"));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}

describe("collectSource", () => {
  it("takes lineform.json, index.html and source files under src and server, nothing else", () => {
    const dir = project({
      "lineform.json": "{}",
      "index.html": "<html>",
      "lineform.lock.json": "{}",
      "package.json": "{}",
      "CLAUDE.md": "#",
      "src/main.tsx": "a",
      "src/lib/util.ts": "b",
      "src/index.css": "c",
      "src/css.d.ts": "declare module '*.css';",
      "src/logo.png": "png",
      "server/index.ts": "d",
      "server/notes.md": "#",
      ".lineform/project.json": "{}",
    });
    expect(Object.keys(collectSource(dir)).sort()).toEqual(["index.html", "lineform.json", "lineform.lock.json", "server/index.ts", "src/index.css", "src/lib/util.ts", "src/main.tsx"]);
  });
});

describe("diffSource", () => {
  it("returns changed and added files, and null for removed ones", () => {
    expect(diffSource({ a: "1", b: "changed", c: "new" }, { a: "1", b: "old", d: "gone" })).toEqual({ b: "changed", c: "new", d: null });
    expect(diffSource({ a: "1" }, { a: "1" })).toEqual({});
  });
});

describe("writeSource", () => {
  it("writes nested files and refuses paths outside the project", () => {
    const dir = project({});
    writeSource(dir, { "src/a/b.ts": "x", "../escape.ts": "nope" });
    expect(readFileSync(path.join(dir, "src/a/b.ts"), "utf8")).toBe("x");
    expect(() => readFileSync(path.join(dir, "../escape.ts"))).toThrow();
  });
});
