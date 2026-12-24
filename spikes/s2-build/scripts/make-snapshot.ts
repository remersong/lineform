// Traces the allowlisted dependencies with native esbuild and records every file plus every resolution decision,
// so the in-memory builder can replay module resolution without a filesystem.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { ALLOWED_IMPORTS, DEFINE, TARGET } from "../src/config";
import type { Snapshot } from "../src/builder";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const entry = ALLOWED_IMPORTS.map((s, i) => `import * as m${i} from ${JSON.stringify(s)}; console.log(m${i});`).join("\n");

const result = await esbuild.build({
  stdin: { contents: entry, resolveDir: root, loader: "js" },
  absWorkingDir: root,
  bundle: true,
  write: false,
  metafile: true,
  platform: "browser",
  format: "esm",
  target: TARGET,
  define: DEFINE,
  logLevel: "warning",
});

const snapshot: Snapshot = { version: 1, bare: {}, resolve: {}, files: {}, sideEffectFree: [], tailwind: {} };

// esbuild reads "sideEffects" from package.json to tree-shake; the virtual FS has no package.json, so record it.
const pkgCache = new Map<string, unknown>();
function sideEffectFree(file: string) {
  let dir = path.dirname(path.join(root, file));
  while (dir !== path.dirname(dir)) {
    const pj = path.join(dir, "package.json");
    if (!pkgCache.has(pj)) {
      try {
        pkgCache.set(pj, JSON.parse(readFileSync(pj, "utf8")));
      } catch {
        pkgCache.set(pj, null);
      }
    }
    const pkg = pkgCache.get(pj) as { name?: string; sideEffects?: unknown } | null;
    if (pkg?.name) return pkg.sideEffects === false;
    dir = path.dirname(dir);
  }
  return false;
}

for (const [file, input] of Object.entries(result.metafile.inputs)) {
  if (file !== "<stdin>") {
    snapshot.files[file] = readFileSync(path.join(root, file), "utf8");
    if (sideEffectFree(file)) snapshot.sideEffectFree.push(file);
  }
  for (const imp of input.imports) {
    const specifier = imp.original ?? imp.path;
    if (file === "<stdin>") snapshot.bare[specifier] = imp.path;
    else snapshot.resolve[`${file}\0${imp.kind}\0${specifier}`] = imp.path;
  }
}

const twDir = path.join(root, "node_modules/tailwindcss");
snapshot.tailwind["tailwindcss"] = readFileSync(path.join(twDir, "index.css"), "utf8");
for (const f of ["theme.css", "preflight.css", "utilities.css"]) {
  snapshot.tailwind[`tailwindcss/${f}`] = readFileSync(path.join(twDir, f), "utf8");
}

mkdirSync(path.join(root, "dist"), { recursive: true });
const json = JSON.stringify(snapshot);
writeFileSync(path.join(root, "dist/snapshot.json"), json);

const missing = ALLOWED_IMPORTS.filter((s) => !snapshot.bare[s]);
if (missing.length) throw new Error(`Snapshot is missing: ${missing.join(", ")}`);
console.log(
  `snapshot: ${Object.keys(snapshot.files).length} files, ${Object.keys(snapshot.resolve).length} resolutions, ` +
    `${(json.length / 1024 / 1024).toFixed(1)} MB`,
);
