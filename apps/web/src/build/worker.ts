// Builds app source in the browser (ADR-017). Runs in a Web Worker so the zero-delay timer shim esbuild-wasm needs
// can't affect the shell's UI thread.
import { build, installFastZeroTimers, packageTypes, type BuildOptions, type NpmCache, type Snapshot } from "@lineform/builder";
import { LOCK_FILE } from "@lineform/contracts";
import * as esbuild from "esbuild-wasm/esm/browser.js";

installFastZeroTimers();

/** npm packages (ADR-042) kept by the browser between visits. It deletes them when it needs the room. */
const url = (key: string) => `https://npm.invalid/${encodeURIComponent(key)}`;
const store = () => caches.open("lineform-npm-1");
const npmCache: NpmCache = {
  get: async (key) => {
    const hit = await (await store()).match(url(key));
    return hit && new Uint8Array(await hit.arrayBuffer());
  },
  put: async (key, bytes) => (await store()).put(url(key), new Response(bytes as Uint8Array<ArrayBuffer>)),
};

let ready: Promise<void> | null = null;
let snapshot: Promise<Snapshot> | null = null;

type Check = (files: Record<string, string>, types: Record<string, string>) => string[];
let checker: Promise<{ check: Check; types: Record<string, string> }> | null = null;
/** Mistakes that build but break when the app runs. Never stops a build: if the checker can't load, there's nothing to report. */
async function problems(files: Record<string, string>): Promise<string[]> {
  try {
    const url = "/builder/typecheck.mjs"; // served as it is, not part of the shell's bundle
    checker ??= Promise.all([import(/* @vite-ignore */ url) as Promise<{ default: Check }>, fetch("/editor/types.json").then((r) => r.json() as Promise<Record<string, string>>)]).then(([m, types]) => ({ check: m.default, types }));
    const { check, types } = await checker;
    const packages = await packageTypes(files[LOCK_FILE] ?? null, { cache: npmCache }).catch(() => ({}));
    return check(files, { ...packages, ...types });
  } catch (e) {
    checker = null;
    console.warn("Couldn't check the code", e);
    return [];
  }
}

self.onmessage = async (e: MessageEvent<{ id: number; files: Record<string, string>; options?: BuildOptions; check?: boolean; typesFor?: string }>) => {
  const { id, files, options, check, typesFor } = e.data;
  try {
    if (check) return self.postMessage({ id, result: await problems(files) });
    if (typesFor !== undefined) return self.postMessage({ id, result: await packageTypes(typesFor, { cache: npmCache }).catch(() => ({})) });
    ready ??= esbuild.initialize({ wasmURL: "/builder/esbuild.wasm", worker: false });
    snapshot ??= fetch("/builder/snapshot.json").then((r) => {
      if (!r.ok) throw new Error(`Couldn't load the builder snapshot (${r.status})`);
      return r.json() as Promise<Snapshot>;
    });
    await ready;
    const result = await build(esbuild, await snapshot, files, { ...options, npm: { cache: npmCache } });
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, result: { ok: false, errors: [String((err as Error).message ?? err)], warnings: [] } });
  }
};
