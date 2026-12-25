// Copies what the in-browser builder needs into public/builder/: esbuild's wasm and the dependency snapshot.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import path from "node:path";

const require = createRequire(import.meta.url);
const out = path.resolve(import.meta.dirname, "../public/builder");
mkdirSync(out, { recursive: true });

const builderDir = path.dirname(require.resolve("@euclid/builder/package.json"));
const snapshot = path.join(builderDir, "dist/snapshot.json");
// Always regenerate: the snapshot embeds the SDK's source, so a stale one would ship an old SDK in browser builds.
execFileSync("pnpm", ["--filter", "@euclid/builder", "snapshot"], { stdio: "inherit" });

copyFileSync(snapshot, path.join(out, "snapshot.json"));
copyFileSync(require.resolve("esbuild-wasm/esbuild.wasm"), path.join(out, "esbuild.wasm"));
// Open-source notices (ADR-027), linked from the hub's Account screen and the web shell's.
copyFileSync(path.resolve(import.meta.dirname, "../../../THIRD_PARTY_NOTICES.md"), path.resolve(import.meta.dirname, "../public/third-party-notices.txt"));
console.log("copied builder assets to public/builder/ and the notices to public/");
