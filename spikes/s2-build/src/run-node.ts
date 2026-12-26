// Runs the builder on esbuild-wasm in Node: benchmarks the fixture, checks determinism, and checks that bad input
// fails with readable errors. Writes the fixture's bundle to out/good/ for the iOS smoke test.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild-wasm";
import { build, type Snapshot } from "./builder";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const RUNS = 10;

function readDir(dir: string, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) Object.assign(out, readDir(full, `${prefix}${name}/`));
    else out[`${prefix}${name}`] = readFileSync(full, "utf8");
  }
  return out;
}

const percentile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))]!;

let t = performance.now();
await esbuild.initialize({});
const initMs = performance.now() - t;

t = performance.now();
const snapshot = JSON.parse(readFileSync(path.join(root, process.env.SNAPSHOT ?? "dist/snapshot.json"), "utf8")) as Snapshot;
const snapshotMs = performance.now() - t;
console.log(`esbuild-wasm init ${initMs.toFixed(0)} ms, snapshot parse ${snapshotMs.toFixed(0)} ms`);

const good = readDir(path.join(root, "fixtures/good-app"));
console.log(`fixture: ${Object.keys(good).length} files`);

// Benchmark + determinism
const totals: number[] = [];
const hashes = new Set<string>();
let first;
for (let i = 0; i < RUNS; i++) {
  const r = await build(esbuild, snapshot, good);
  if (!r.ok) {
    console.error("good-app failed:\n" + r.errors.join("\n"));
    process.exit(1);
  }
  first ??= r;
  totals.push(r.timings.totalMs!);
  hashes.add(JSON.stringify(r.filesJson.map((f) => f.sha256)));
}
console.log(
  `good-app x${RUNS}: p50 ${percentile(totals, 0.5).toFixed(0)} ms, p95 ${percentile(totals, 0.95).toFixed(0)} ms, ` +
    `first ${totals[0]!.toFixed(0)} ms (tailwind ${first!.timings.tailwindMs!.toFixed(0)} ms), ` +
    `deterministic: ${hashes.size === 1 ? "yes" : `NO (${hashes.size} variants)`}`,
);
console.log("  largest inputs: " + Object.entries(first!.inputBytes).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([p, b]) => `${p.split("/").pop()} ${(b / 1024).toFixed(0)}KB`).join(", "));
for (const f of first!.filesJson) console.log(`  ${f.path}  ${(f.size / 1024).toFixed(1)} KB`);
if (first!.warnings.length) console.log("  warnings:\n  " + first!.warnings.join("\n  "));

const outDir = path.join(root, "out/good");
rmSync(outDir, { recursive: true, force: true });
for (const [p, data] of Object.entries(first!.files)) {
  mkdirSync(path.dirname(path.join(outDir, p)), { recursive: true });
  writeFileSync(path.join(outDir, p), data);
}
writeFileSync(path.join(outDir, "files.json"), JSON.stringify(first!.filesJson, null, 2));

// Failure cases: each should fail with a message a person or agent can act on.
const cases: [string, Record<string, string>][] = [
  ["disallowed import", { ...good, "src/App.tsx": `import _ from "lodash";\nconsole.log(_);\n` + good["src/App.tsx"] }],
  ["missing relative import", { ...good, "src/App.tsx": `import { x } from "./nope";\nconsole.log(x);\n` + good["src/App.tsx"] }],
  ["syntax error", { ...good, "src/lib/dates.ts": good["src/lib/dates.ts"] + "\nexport const = ;\n" }],
  ["bad manifest", { ...good, "lineform.json": JSON.stringify({ name: "Meds", collections: { "Bad-Name": { access: "public" } } }) }],
  ["path traversal", { ...good, "../escape.ts": "x" }],
  ["unsupported file", { ...good, "src/logo.png": "x" }],
];
let allFailed = true;
for (const [name, files] of cases) {
  const r = await build(esbuild, snapshot, files);
  if (r.ok) allFailed = false;
  console.log(`\n[${name}] ${r.ok ? "UNEXPECTEDLY SUCCEEDED" : "failed as expected"}`);
  if (!r.ok) console.log("  " + r.errors.join("\n  "));
}
esbuild.stop();
process.exit(allFailed ? 0 : 1);
