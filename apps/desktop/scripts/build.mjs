// Builds the desktop app into dist/: the main process (ESM) and preload (CJS) with esbuild, the renderer with Vite,
// and the type definitions written into linked folders (ADR-021).
import { execFileSync } from "node:child_process";
import path from "node:path";
import * as esbuild from "esbuild";
import { build as vite } from "vite";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");

await esbuild.build({
  entryPoints: [path.join(root, "src/main/main.ts")],
  outfile: path.join(dist, "main.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // esbuild has a native binary and is resolved at runtime; @lineform/builder is resolved at runtime for its snapshot.
  external: ["electron", "esbuild"],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "warning",
});

await esbuild.build({
  entryPoints: [path.join(root, "src/main/preload.ts")],
  outfile: path.join(dist, "preload.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["electron"],
  logLevel: "warning",
});

await vite({ configFile: path.join(root, "vite.config.ts"), logLevel: "warn" });

execFileSync(process.execPath, [path.join(root, "../web/scripts/make-editor-types.mjs"), dist], { stdio: "inherit" });
console.log("built dist/");
