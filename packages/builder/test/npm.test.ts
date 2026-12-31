// npm packages in apps (ADR-042), against a small registry made here, so nothing is downloaded.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as native from "esbuild";
import { beforeEach, describe, expect, it } from "vitest";
import { build, packageTypes, type BuildResult, type NpmOptions, type Snapshot } from "../src";
import { parseLock, untar } from "../src/npm";

const here = path.dirname(fileURLToPath(import.meta.url));
const snapshot = JSON.parse(readFileSync(path.join(here, "../dist/snapshot.json"), "utf8")) as Snapshot;
const LOCK = "lineform.lock.json";

type Json = Record<string, unknown>;
type Entry = { json: Json; tgz: Uint8Array; integrity: string };
const registry = new Map<string, Map<string, Entry>>();
let latest: Record<string, string> = {};
let requests: string[] = [];

/** A .tgz like npm's: everything under "package/". */
async function tgz(files: Record<string, string>) {
  const parts: Uint8Array[] = [];
  const enc = new TextEncoder();
  const block = (name: string, body: Uint8Array, type: string) => {
    const h = new Uint8Array(512);
    h.set(enc.encode(name), 0);
    h.set(enc.encode(body.length.toString(8).padStart(11, "0")), 124);
    h.set(enc.encode(type), 156);
    h.set(enc.encode("ustar"), 257);
    parts.push(h, body, new Uint8Array((512 - (body.length % 512)) % 512));
  };
  for (const [name, text] of Object.entries(files)) {
    const full = `package/${name}`;
    if (full.length > 100) {
      const record = ` path=${full}\n`;
      let n = record.length + 2;
      if (String(n).length + record.length !== n) n = record.length + String(n + 1).length;
      block("pax", enc.encode(`${n}${record}`), "x");
    }
    block(full.slice(0, 100), enc.encode(text), "0");
  }
  parts.push(new Uint8Array(1024));
  const stream = new Blob(parts as Uint8Array<ArrayBuffer>[]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function publish(name: string, version: string, files: Record<string, string>, json: Json = {}) {
  const full = { name, version, ...json };
  const bytes = await tgz({ "package.json": JSON.stringify(full), ...files });
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-512", bytes as Uint8Array<ArrayBuffer>));
  if (!registry.has(name)) registry.set(name, new Map());
  registry.get(name)!.set(version, { json: full, tgz: bytes, integrity: `sha512-${Buffer.from(hash).toString("base64")}` });
  latest[name] = version;
}

const fakeFetch = (async (input: string) => {
  const url = String(input);
  requests.push(url.replace("https://registry.npmjs.org/", ""));
  const file = /org\/(.+)\/-\/.*-(\d+\.\d+\.\d+[^/]*)\.tgz$/.exec(url);
  if (file) {
    const hit = registry.get(file[1]!)?.get(file[2]!);
    return hit ? new Response(hit.tgz as Uint8Array<ArrayBuffer>) : new Response("", { status: 404 });
  }
  const name = decodeURIComponent(url.split(".org/")[1]!);
  const versions = registry.get(name);
  if (!versions) return new Response("", { status: 404 });
  const list = Object.fromEntries([...versions].map(([v, e]) => [v, { ...e.json, dist: { tarball: `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${v}.tgz`, integrity: e.integrity } }]));
  return Response.json({ name, "dist-tags": { latest: latest[name] }, versions: list });
}) as typeof fetch;
const npm: NpmOptions = { fetch: fakeFetch };

const app = (code: string, more: Record<string, string> = {}, manifest: Json = {}) => ({ "lineform.json": JSON.stringify({ name: "Turns", collections: {}, ...manifest }), "src/main.tsx": `import "@lineform/sdk";\n${code}`, ...more });
const run = (files: Record<string, string>, runtime = true) => build(native, snapshot, files, { runtime, npm });
function good(r: BuildResult) {
  if (!r.ok) throw new Error(r.errors.join("\n"));
  const text = (ext: string) => {
    const p = Object.keys(r.files).find((f) => f.startsWith("assets/") && f.endsWith(ext));
    return p ? new TextDecoder().decode(r.files[p]) : "";
  };
  return { ...r, js: text(".js"), css: text(".css"), versions: parseLock(r.lock ?? undefined)?.imports, all: Object.keys(parseLock(r.lock ?? undefined)?.packages ?? {}) };
}
const errors = (r: BuildResult) => (r.ok ? "" : r.errors.join("\n"));

// Each test names its packages differently, because lookups are remembered for as long as the page (here, the test run) lives.
beforeEach(() => {
  requests = [];
  latest = { ...latest };
});

describe("npm packages", () => {
  it("adds nothing to apps that have none", async () => {
    const r = good(await run(app('// import x from "left-pad"\nimport type { T } from "only-types";\nimport { format } from "date-fns";\nconsole.log(format(new Date(), "yyyy") as T);')));
    expect(r.lock).toBeNull();
    expect(r.packages).toEqual([]);
    expect(requests).toEqual([]);
    expect(r.js).not.toContain("sessionStorage");
  });

  it("gets a package and what it needs, and says what it adds", async () => {
    await publish("a-inner", "1.0.0", { "index.js": 'export const word = "from inner";' });
    await publish("a-inner", "2.0.0", { "index.js": 'export const word = "too new";' });
    await publish("a-outer", "3.1.0", { "main.js": 'export { word } from "a-inner"; export const unused = "never used here";' }, { module: "main.js", dependencies: { "a-inner": "^1.0.0" }, sideEffects: false });
    const r = good(await run(app('import { word } from "a-outer";\nconsole.log(word);')));
    expect(r.js).toContain("from inner");
    expect(r.js).not.toContain("never used here");
    expect(r.all).toEqual(["a-inner@1.0.0", "a-outer@3.1.0"]);
    expect(r.packages).toMatchObject([{ name: "a-outer", version: "3.1.0" }]);
    expect(r.packages[0]!.bytes).toBeGreaterThan(0);
  });

  it("builds the same from the lock after newer versions come out, without asking npm again", async () => {
    await publish("b-lib", "1.0.0", { "index.js": 'export default "one";' });
    const files = app('import x from "b-lib";\nconsole.log(x);');
    const first = good(await run(files));
    await publish("b-lib", "1.1.0", { "index.js": 'export default "two";' });
    const again = good(await run({ ...files, [LOCK]: first.lock! }));
    expect(again.filesJson).toEqual(first.filesJson);
    expect(again.lock).toBe(first.lock);
    // Adding another package keeps it, too.
    await publish("b-other", "1.0.0", { "index.js": 'export default "other";' });
    const more = good(await run({ ...app('import x from "b-lib";\nimport y from "b-other";\nconsole.log(x, y);'), [LOCK]: first.lock! }));
    expect(more.versions).toEqual({ "b-lib": "b-lib@1.0.0", "b-other": "b-other@1.0.0" });
    // And removing the last one removes the lock.
    expect(good(await run({ ...app("console.log(1);"), [LOCK]: more.lock! })).lock).toBeNull();
  });

  it("uses the version lineform.json asks for", async () => {
    await publish("c-lib", "1.2.0", { "index.js": 'export default "old";' });
    await publish("c-lib", "2.0.0", { "index.js": 'export default "new";' });
    const code = 'import x from "c-lib";\nconsole.log(x);';
    const r = good(await run(app(code, {}, { packages: { "c-lib": "^1.0.0" } })));
    expect(r.versions).toEqual({ "c-lib": "c-lib@1.2.0" });
    const moved = good(await run({ ...app(code, {}, { packages: { "c-lib": "2.0.0" } }), [LOCK]: r.lock! }));
    expect(moved.versions).toEqual({ "c-lib": "c-lib@2.0.0" });
    expect(errors(await run(app(code, {}, { packages: { "c-lib": "^9" } })))).toMatch(/^src\/main\.tsx:2:1: npm has no version of c-lib that fits "\^9". The newest is 2\.0\.0/);
    expect(errors(await run(app(code, {}, { packages: { react: "18.0.0" } })))).toMatch(/react comes with Lineform/);
  });

  it("refuses a download that isn't what the lock says", async () => {
    await publish("d-lib", "1.0.0", { "index.js": 'export default "real";' });
    const files = app('import x from "d-lib";\nconsole.log(x);');
    const { lock } = good(await run(files));
    const other = lock!.replace(/sha512-[^"]+/, `sha512-${"A".repeat(86)}==`);
    expect(errors(await run({ ...files, [LOCK]: other }))).toMatch(/isn't the file lineform\.lock\.json expects/);
  });

  it("works from its cache when npm can't be reached, and doesn't trust a damaged copy", async () => {
    await publish("e-lib", "1.0.0", { "index.js": 'export default "cached";' });
    await publish("e-else", "1.0.0", { "index.js": "" });
    const kept = new Map<string, Uint8Array>();
    const cache = { get: async (k: string) => kept.get(k), put: async (k: string, b: Uint8Array) => void kept.set(k, b) };
    const files = app('import x from "e-lib";\nconsole.log(x);');
    const { lock } = good(await build(native, snapshot, files, { npm: { fetch: fakeFetch, cache } }));
    await run(app('import "e-else";')); // so e-lib is no longer in memory
    requests = [];
    good(await build(native, snapshot, { ...files, [LOCK]: lock! }, { npm: { fetch: fakeFetch, cache } }));
    expect(requests).toEqual([]);
    await run(app('import "e-else";'));
    for (const k of kept.keys()) kept.set(k, new Uint8Array([1, 2, 3]));
    good(await build(native, snapshot, { ...files, [LOCK]: lock! }, { npm: { fetch: fakeFetch, cache } }));
    expect(requests.some((r) => r.endsWith("e-lib-1.0.0.tgz"))).toBe(true);
  });

  it("shares Lineform's React with packages, however they ask for it", async () => {
    await publish("f-esm", "1.0.0", { "index.js": 'import { useState } from "react"; import { c } from "react/compiler-runtime"; export const a = [useState, c];' }, { peerDependencies: { react: ">=17" } });
    await publish("f-cjs", "1.0.0", { "index.js": 'var React = require("react"); exports.b = function () { return React.useState(0); };' });
    const files = app('import { a } from "f-esm";\nimport { b } from "f-cjs";\nconsole.log(a, b);');
    const shared = good(await run(files));
    expect(shared.js).toContain("../_runtime/1/react.js");
    expect(shared.js).not.toMatch(/\w\("\.\.\/_runtime/); // a require() the browser doesn't have
    expect(shared.js.length).toBeLessThan(5000);
    const whole = good(await run(files, false));
    expect(whole.js.match(/__COMPILER_RUNTIME=/g)).toHaveLength(1);
  });

  it("finds files the ways packages point at them", async () => {
    const deep = `lib/${"long-folder-name/".repeat(7)}file.js`;
    await publish(
      "@g/lib", "1.0.0",
      { "esm/index.js": 'import x from "#inside"; import node from "./node.js"; export default [x, node];', "cjs/index.cjs": 'module.exports = "wrong one";', "esm/inside.js": 'export default "inside!";', "esm/node.js": 'import "fs"; export default "node!";', "esm/browser.js": 'export default "browser!";', "parts/one.js": 'export default "part one";', [deep]: 'export default "long path";', "style.css": ".g{background:url(./dot.svg)}", "dot.svg": "<svg/>" },
      { exports: { ".": { require: "./cjs/index.cjs", import: "./esm/index.js" }, "./parts/*": "./parts/*.js", "./deep": `./${deep}`, "./style.css": "./style.css" }, imports: { "#inside": "./esm/inside.js" }, browser: { "./esm/node.js": "./esm/browser.js" } },
    );
    const r = good(await run(app('import a from "@g/lib";\nimport b from "@g/lib/parts/one";\nimport c from "@g/lib/deep";\nimport "@g/lib/style.css";\nconsole.log(a, b, c);')));
    for (const s of ["inside!", "browser!", "part one", "long path"]) expect(r.js).toContain(s);
    expect(r.js).not.toMatch(/wrong one|node!/);
    expect(r.css).toContain("data:image/svg+xml");
    expect(errors(await run(app('import x from "@g/lib/nope";\nconsole.log(x);')))).toMatch(/src\/main\.tsx:2:14: @g\/lib@1\.0\.0 has no "nope" to import/);
  });

  it("lets Tailwind read stylesheets written for it, and leaves others alone", async () => {
    await publish("h-plain", "1.0.0", { "a.css": ".plain{background:url(p.png)}", "p.png": "x" });
    await publish("h-tw", "1.0.0", { "a.css": "@utility wiggle { color: teal; }" });
    const css = '@import "tailwindcss";\n@import "h-plain/a.css";\n@import "h-tw/a.css";\n';
    const r = good(await run(app('import "./index.css";\ndocument.body.className = "wiggle";', { "src/index.css": css })));
    expect(r.css).toContain(".plain{background:url(data:image/png");
    expect(r.css).toMatch(/\.wiggle\{color:teal\}/);
  });

  it("adds a package another one turns out to need, and remembers it", async () => {
    await publish("i-engine", "1.0.0", { "index.js": 'export { default } from "i-peer";' }, { peerDependencies: { "i-peer": "^1.0.0" }, peerDependenciesMeta: { "i-peer": { optional: true } } });
    await publish("i-kit", "1.0.0", { "index.js": 'export { default } from "i-engine";' }, { dependencies: { "i-engine": "1.0.0" } });
    await publish("i-peer", "1.5.0", { "index.js": 'export default "peer!";' });
    const files = app('import x from "i-kit";\nconsole.log(x);');
    const r = good(await run(files));
    expect(r.js).toContain("peer!");
    expect(parseLock(r.lock!)?.added).toEqual(["i-peer"]);
    requests = [];
    expect(good(await run({ ...files, [LOCK]: r.lock! })).lock).toBe(r.lock);
    expect(requests).toEqual([]);
  });

  it("says why a package can't be used, once, where it's imported", async () => {
    await publish("pg", "8.0.0", { "index.js": 'const net = require("net"); const tls = require("tls"); const u = require("./u"); module.exports = [net, tls, u];', "u.js": 'module.exports = require("dns");' });
    const r = await run(app('\nimport pg from "pg";\nconsole.log(pg);'));
    expect(r.ok ? [] : r.errors).toEqual(['src/main.tsx:3:1: "pg" can\'t run in an app: it\'s made for Node and needs net, tls, dns, which phones and browsers don\'t have. Lineform is the database: use lineform.data.']);
    expect(errors(await run(app('import x from "j-not-there";\nconsole.log(x);')))).toBe('src/main.tsx:2:1: npm has no package called "j-not-there"');
  });

  it("lets packages ask for things they can do without", async () => {
    await publish("k-lib", "1.0.0", { "index.js": 'let c; try { c = require("crypto"); } catch { c = "no crypto"; } module.exports = [c, () => import("node:fs")];' });
    expect(good(await run(app('import x from "k-lib";\nconsole.log(x);'))).js).toContain("no crypto");
  });

  it("warns about what apps don't have", async () => {
    await publish("l-lib", "1.0.0", { "index.js": 'export default (s) => new Function(s);' });
    expect(good(await run(app('import x from "l-lib";\nconsole.log(x);'))).warnings.join("\n")).toMatch(/l-lib: it can use eval, which apps don't have/);
  });

  it("explains a lost connection", async () => {
    const offline = (async () => { throw new Error("no network"); }) as unknown as typeof fetch;
    expect(errors(await build(native, snapshot, app('import x from "m-lib";\nconsole.log(x);'), { npm: { fetch: offline } }))).toMatch(/Couldn't reach npm \(no network\).*allow access to registry\.npmjs\.org/);
  });

  it("keeps cards and servers to what comes with Lineform", async () => {
    await publish("n-lib", "1.0.0", { "index.js": "export default 1;" });
    expect(errors(await run(app("console.log(1);", { "src/card.tsx": 'import x from "n-lib"; export default () => x;' })))).toMatch(/"n-lib" isn't available to cards/);
    expect(errors(await run(app("console.log(1);", { "server/index.ts": 'import x from "n-lib"; export default { a: x };' })))).toMatch(/"n-lib" isn't available to an app's server/);
  });
});

describe("files and workers next to the code (ADR-051)", () => {
  const named = (r: { files: Record<string, Uint8Array> }, part: string) => Object.keys(r.files).filter((p) => p.includes(part));
  const text = (r: { files: Record<string, Uint8Array> }, p: string) => new TextDecoder().decode(r.files[p]);

  it("bundles the app's own worker, and what it imports", async () => {
    const r = good(await run(app('const w = new Worker(new URL("./count.ts", import.meta.url), { type: "module" });\nw.postMessage(1);', { "src/count.ts": 'import { word } from "./word";\nonmessage = () => postMessage(word as string);', "src/word.ts": 'export const word: string = "from the worker";' })));
    const [worker, ...more] = named(r, "count-");
    expect(more).toEqual([]);
    expect(worker).toMatch(/^assets\/count-[0-9a-f]{8}\.worker\.js$/);
    expect(text(r, worker!)).toContain("from the worker");
    expect(text(r, worker!)).not.toMatch(/\b(import|export)\b/); // a plain script, which every browser can start
    const main = text(r, named(r, "main-")[0]!);
    expect(main).toContain(worker!.slice("assets/".length));
    expect(main).not.toContain("from the worker");
  });

  it("carries a library's files: its .wasm, one asked for with ?url, and its own worker", async () => {
    await publish("p-lib", "1.0.0", {
      "index.js": 'export const engine = () => fetch(new URL("engine.wasm", import.meta.url));\nexport const start = () => new Worker(new URL("./w.js", import.meta.url));',
      "engine.wasm": "\0asm engine", "w.js": 'import { x } from "./x.js"; postMessage(x);', "x.js": 'export const x = "library worker";', "model.dat": "a model", "page.html": "<script>",
    });
    const r = good(await run(app('import { engine, start } from "p-lib";\nimport model from "p-lib/model.dat?url";\nimport page from "p-lib/page.html?url";\nimport again from "p-lib/engine.wasm";\nconsole.log(engine(), start(), model, page, again);')));
    expect(named(r, "engine-")).toHaveLength(1);
    expect(r.filesJson.find((f) => f.path.includes("engine-"))!.contentType).toBe("application/wasm");
    expect(text(r, named(r, "model-")[0]!)).toBe("a model");
    expect(named(r, "model-")[0]).toMatch(/\.bin$/);
    expect(named(r, "page-")[0]).toMatch(/\.bin$/); // never served as a page
    expect(text(r, named(r, "w-")[0]!)).toContain("library worker");
    expect(r.warnings.join()).not.toMatch(/WebAssembly|worker/);
    expect(r.packages[0]!.bytes).toBeGreaterThan("\0asm engine".length + "a model".length);
  });

  it("leaves out files only unused parts of a library ask for", async () => {
    await publish("q-lib", "1.0.0", { "index.js": 'export { a } from "./a.js"; export { b } from "./b.js";', "a.js": 'export const a = "small";', "b.js": 'export const b = () => new URL("./huge.wasm", import.meta.url);', "huge.wasm": "huge" }, { sideEffects: false });
    const r = good(await run(app('import { a } from "q-lib";\nconsole.log(a);')));
    expect(named(r, "huge")).toEqual([]);
  });

  it("lets a worker start more of itself, and doesn't stop for a library's worker it can't build", async () => {
    await publish("r-lib", "1.0.0", { "index.js": 'export const go = () => new Worker(new URL("./self.js", import.meta.url)); export const bad = () => new Worker(new URL("./bad.js", import.meta.url));', "self.js": 'if (self.name !== "2") new Worker(new URL("./self.js", import.meta.url), { name: "2" });', "bad.js": 'import "node:fs";' });
    const r = good(await run(app('import { go, bad } from "r-lib";\nconsole.log(go, bad);')));
    expect(named(r, "self-")).toHaveLength(1);
    expect(named(r, "bad-")).toEqual([]);
    expect(r.warnings.join()).toMatch(/r-lib: its background worker can't be built/);
  });

  it("says when the app's own worker isn't there, and when the app is too big", async () => {
    const r = good(await run(app('\nnew Worker(new URL("./gone.ts", import.meta.url));')));
    expect(r.warnings.join()).toMatch(/src\/main\.tsx:3:0: There's no "\.\/gone\.ts" here/);
    await publish("s-lib", "1.0.0", { "a.bin": "a".repeat(4.9e6), "b.bin": "b".repeat(4.9e6), "c.bin": "c".repeat(4.9e6) });
    expect(errors(await run(app('import a from "s-lib/a.bin?url";\nimport b from "s-lib/b.bin?url";\nimport c from "s-lib/c.bin?url";\nconsole.log(a, b, c);')))).toMatch(/The app is 14\.\d MB in \d files\. The limits are 10 MB/);
  });

  it("changes nothing for apps that use none of it", async () => {
    const r = good(await run(app('console.log(new URL("https://example.com/a", import.meta.url).href);')));
    expect(r.js).not.toContain("__lineformFile");
    expect(Object.keys(r.files).sort()).toEqual(["assets/main-" + named(r, "main-")[0]!.slice(12), "index.html"]);
  });
});

describe("types for editors", () => {
  it("lays them out to be found by path, and gets @types for packages without", async () => {
    await publish("o-lib", "1.0.0", { "dist/index.js": "", "dist/index.d.ts": "export declare const a: number;", "dist/extra.d.ts": "export declare const b: string;" }, { exports: { ".": { types: "./dist/index.d.ts", import: "./dist/index.js" }, "./more": { types: "./dist/extra.d.ts" } } });
    await publish("o-plain", "4.1.0", { "index.js": "" });
    await publish("@types/o-plain", "4.0.2", { "index.d.ts": "export declare const c: boolean;" });
    const { lock } = good(await run(app('import "o-lib";\nimport "o-plain";')));
    const types = await packageTypes(lock, npm);
    expect(Object.keys(types).sort()).toEqual([
      "file:///node_modules/@types/o-plain/index.d.ts", "file:///node_modules/@types/o-plain/package.json",
      "file:///node_modules/o-lib/dist/extra.d.ts", "file:///node_modules/o-lib/dist/index.d.ts", "file:///node_modules/o-lib/more.d.ts", "file:///node_modules/o-lib/package.json",
    ]);
    expect(JSON.parse(types["file:///node_modules/o-lib/package.json"]!)).toMatchObject({ types: "./dist/index.d.ts" });
    expect(types["file:///node_modules/o-lib/more.d.ts"]).toContain('require("./dist/extra.js")');
  });
});

describe("the lock", () => {
  it("is ignored when it's broken, or points outside npm", () => {
    expect(parseLock("{")).toBeNull();
    expect(parseLock('{"version":1,"imports":{"a":"a@1.0.0"},"packages":{}}')).toBeNull();
    expect(parseLock('{"version":1,"imports":{},"packages":{"a@1.0.0":{"integrity":"sha512-x","tarball":"https://evil.example/a.tgz"}}}')).toBeNull();
  });
  it("reads packages whose folder isn't called package", async () => {
    expect([...(await untar(await tgz({ "a.js": "1", "b.js.map": "2" }))).keys()]).toEqual(["a.js"]);
  });
});
