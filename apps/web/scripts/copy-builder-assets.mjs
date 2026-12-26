// Copies what the in-browser builder needs into public/builder/: esbuild's wasm and the dependency snapshot.
import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import path from "node:path";

const require = createRequire(import.meta.url);
const out = path.resolve(import.meta.dirname, "../public/builder");
mkdirSync(out, { recursive: true });

const builderDir = path.dirname(require.resolve("@lineform/builder/package.json"));
const snapshot = path.join(builderDir, "dist/snapshot.json");
// Always regenerate: the snapshot embeds the SDK's source, so a stale one would ship an old SDK in browser builds.
execFileSync("pnpm", ["--filter", "@lineform/builder", "snapshot"], { stdio: "inherit" });

copyFileSync(snapshot, path.join(out, "snapshot.json"));
copyFileSync(require.resolve("esbuild-wasm/esbuild.wasm"), path.join(out, "esbuild.wasm"));
// The shared runtime (ADR-028), served to apps from /_runtime/<major>/ (and through /b/… by the API).
execFileSync("pnpm", ["--filter", "@lineform/runtime", "build"], { stdio: "inherit" });
const runtimeOut = path.resolve(import.meta.dirname, "../public/_runtime");
rmSync(runtimeOut, { recursive: true, force: true });
cpSync(path.join(path.dirname(require.resolve("@lineform/runtime/package.json")), "dist"), runtimeOut, { recursive: true });

// The hub's own look on the web: Lucide glyph paths for designed icons, and the bundled typefaces (Onest for the
// shell, the eight icon-letter fonts), the same files as the iPhone hub's (apps/ios/Fonts, SIL OFL).
const hubOut = path.resolve(import.meta.dirname, "../public/hub");
mkdirSync(path.join(hubOut, "fonts"), { recursive: true });
execFileSync("node", [path.resolve(import.meta.dirname, "../../../packages/glyphs/scripts/make-glyphs.mjs")], { stdio: "inherit" });
copyFileSync(path.resolve(import.meta.dirname, "../../../packages/glyphs/dist/glyphs.json"), path.join(hubOut, "glyphs.json"));
const fonts = path.resolve(import.meta.dirname, "../../ios/Fonts");
for (const f of ["onest", "geist", "geist-mono", "sora", "instrument-serif", "bricolage", "unbounded", "fraunces", "syne"]) {
  copyFileSync(path.join(fonts, `${f}.ttf`), path.join(hubOut, "fonts", `${f}.ttf`));
}

// Open-source notices (ADR-027), linked from the hub's Account screen and the web shell's.
copyFileSync(path.resolve(import.meta.dirname, "../../../THIRD_PARTY_NOTICES.md"), path.resolve(import.meta.dirname, "../public/third-party-notices.txt"));
console.log("copied builder assets to public/builder/ and the notices to public/");
