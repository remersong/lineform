// Copies what the in-browser builder needs into public/builder/: esbuild's wasm and the dependency snapshot.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import path from "node:path";

const require = createRequire(import.meta.url);
const out = path.resolve(import.meta.dirname, "../public/builder");
mkdirSync(out, { recursive: true });

const builderDir = path.dirname(require.resolve("@euclid/builder/package.json"));
const snapshot = path.join(builderDir, "dist/snapshot.json");
if (!existsSync(snapshot)) execFileSync("pnpm", ["--filter", "@euclid/builder", "snapshot"], { stdio: "inherit" });

copyFileSync(snapshot, path.join(out, "snapshot.json"));
copyFileSync(require.resolve("esbuild-wasm/esbuild.wasm"), path.join(out, "esbuild.wasm"));
console.log("copied builder assets to public/builder/");
