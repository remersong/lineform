// Same code path as the Worker (browser build, worker: false, precompiled module), but in Node.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
(globalThis as { self?: unknown }).self ??= globalThis; // browser build expects `self`
const esbuild = await import("esbuild-wasm/esm/browser.js");
import { build, type Snapshot } from "../src/builder";
import { installFastZeroTimers } from "../src/fast-timers";

if (process.env.FAST_TIMERS) installFastZeroTimers();

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const wasmModule = await WebAssembly.compile(readFileSync(path.join(root, "node_modules/esbuild-wasm/esbuild.wasm")));
await esbuild.initialize({ wasmModule, worker: false });
const snapshot = JSON.parse(readFileSync(path.join(root, process.env.SNAPSHOT ?? "dist/snapshot.json"), "utf8")) as Snapshot;
const files = JSON.parse(readFileSync(process.argv[2]!, "utf8"));
for (let i = 0; i < 3; i++) {
  const t = performance.now();
  const r = await build(esbuild, snapshot, files);
  console.log(`in-thread node build ${i}: ${(performance.now() - t).toFixed(0)} ms ok=${r.ok}`);
}
