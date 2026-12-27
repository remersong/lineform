// Traces the allowlisted dependencies with native esbuild and records every file, every resolution decision and each
// package's sideEffects flag into dist/snapshot.json, so the in-memory builder can replay module resolution without a
// filesystem. Re-run whenever a dependency or the allowlist changes.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import type { Snapshot } from "../src/build";
import { ALLOWED_IMPORTS, CARD_IMPORTS, DEFINE, SERVER_IMPORTS, TARGET } from "../src/config";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SPECIFIERS = [...new Set([...ALLOWED_IMPORTS, ...CARD_IMPORTS, ...SERVER_IMPORTS])];
const entry = SPECIFIERS.map((s, i) => `import * as m${i} from ${JSON.stringify(s)}; console.log(m${i});`).join("\n");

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
  jsx: "automatic",
  logLevel: "warning",
});

const snapshot: Snapshot = { version: 1, bare: {}, resolve: {}, files: {}, sideEffectFree: [], tailwind: {}, versions: {} };

// esbuild reads "sideEffects" from package.json to tree-shake; the virtual FS has none, so record it per file.
const pkgCache = new Map<string, { name?: string; sideEffects?: unknown } | null>();
function sideEffectFree(file: string) {
  for (let dir = path.dirname(path.join(root, file)); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    const pj = path.join(dir, "package.json");
    if (!pkgCache.has(pj)) {
      try {
        pkgCache.set(pj, JSON.parse(readFileSync(pj, "utf8")));
      } catch {
        pkgCache.set(pj, null);
      }
    }
    const pkg = pkgCache.get(pj);
    if (pkg?.name) return pkg.sideEffects === false;
  }
  return false;
}

// Snapshot paths are metafile paths (relative to this package), which are stable for a given lockfile.
for (const [file, input] of Object.entries(result.metafile.inputs)) {
  if (file !== "<stdin>") {
    snapshot.files[file] = readFileSync(path.join(root, file), "utf8");
    if (sideEffectFree(file)) snapshot.sideEffectFree.push(file);
  }
  for (const imp of input.imports) {
    if (imp.external) continue;
    const specifier = imp.original ?? imp.path;
    if (file === "<stdin>") snapshot.bare[specifier] = imp.path;
    else snapshot.resolve[`${file}\0${imp.kind}\0${specifier}`] = imp.path;
  }
}

// So another part of one of these (date-fns/locale) comes from npm at the same version.
for (const [name, version] of Object.entries((JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { devDependencies: Record<string, string> }).devDependencies))
  if (/^\d/.test(version) && SPECIFIERS.some((s) => s === name)) snapshot.versions![name] = version;

const twDir = path.dirname(fileURLToPath(import.meta.resolve("tailwindcss/package.json")));
snapshot.tailwind["tailwindcss"] = readFileSync(path.join(twDir, "index.css"), "utf8");
for (const f of ["theme.css", "preflight.css", "utilities.css"]) {
  snapshot.tailwind[`tailwindcss/${f}`] = readFileSync(path.join(twDir, f), "utf8");
}

const missing = SPECIFIERS.filter((s) => !snapshot.bare[s]);
if (missing.length) throw new Error(`Snapshot is missing: ${missing.join(", ")}`);

mkdirSync(path.join(root, "dist"), { recursive: true });
const json = JSON.stringify(snapshot);
writeFileSync(path.join(root, "dist/snapshot.json"), json);
console.log(`snapshot: ${Object.keys(snapshot.files).length} files, ${(json.length / 1024 / 1024).toFixed(1)} MB`);
