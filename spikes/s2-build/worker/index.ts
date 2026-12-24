// The builder inside workerd. POST a { path: content } map, get files.json (or errors) back.
// Note: inside Workers, performance.now() doesn't advance during CPU work, so time builds from the client.
import * as esbuild from "esbuild-wasm/esm/browser.js";
import wasmModule from "esbuild-wasm/esbuild.wasm";
import snapshot from "../dist/snapshot.json";
import { build, type Snapshot } from "../src/builder";
import { installFastZeroTimers } from "../src/fast-timers";

installFastZeroTimers();

let ready: Promise<void> | undefined;

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST") return new Response("POST a source map", { status: 405 });
    ready ??= esbuild.initialize({ wasmModule, worker: false });
    await ready;
    const files = (await request.json()) as Record<string, string>;
    const result = await build(esbuild, snapshot as Snapshot, files);
    return Response.json(
      result.ok ? { ok: true, filesJson: result.filesJson, warnings: result.warnings } : result,
      { status: result.ok ? 200 : 422 },
    );
  },
};
