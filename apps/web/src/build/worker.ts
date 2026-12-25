// Builds app source in the browser (ADR-017). Runs in a Web Worker so the zero-delay timer shim esbuild-wasm needs
// can't affect the shell's UI thread.
import { build, installFastZeroTimers, type BuildOptions, type Snapshot } from "@euclid/builder";
import * as esbuild from "esbuild-wasm/esm/browser.js";

installFastZeroTimers();

let ready: Promise<void> | null = null;
let snapshot: Promise<Snapshot> | null = null;

self.onmessage = async (e: MessageEvent<{ id: number; files: Record<string, string>; options?: BuildOptions }>) => {
  const { id, files, options } = e.data;
  try {
    ready ??= esbuild.initialize({ wasmURL: "/builder/esbuild.wasm", worker: false });
    snapshot ??= fetch("/builder/snapshot.json").then((r) => {
      if (!r.ok) throw new Error(`Couldn't load the builder snapshot (${r.status})`);
      return r.json() as Promise<Snapshot>;
    });
    await ready;
    const result = await build(esbuild, await snapshot, files, options);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, result: { ok: false, errors: [String((err as Error).message ?? err)], warnings: [] } });
  }
};
