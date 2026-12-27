import { parseManifest, type Manifest } from "./manifest";

// Rules for an app's source snapshot. The API checks these on every deploy; the builder checks them before building.
export const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
export const ENTRY_POINT = "src/main.tsx";
export const SOURCE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".css", ".json"] as const;
/** server/ holds the app's backend (ADR-031): TypeScript or JavaScript, and JSON. */
export const SERVER_EXTENSIONS = [".ts", ".js", ".json"] as const;
const isSourcePath = (p: string) =>
  (p.startsWith("src/") && SOURCE_EXTENSIONS.some((e) => p.endsWith(e))) || (p.startsWith("server/") && SERVER_EXTENSIONS.some((e) => p.endsWith(e)));
/** The exact npm packages an app was built with (ADR-042). Written by the builder, saved with the source. */
export const LOCK_FILE = "lineform.lock.json";
export const MAX_LOCK_LENGTH = 500_000;
/** Files outside src/ and server/ that belong to an app. */
export const ROOT_FILES: readonly string[] = ["lineform.json", "index.html", LOCK_FILE];

export function isSafeRelativePath(path: string) {
  return !path.startsWith("/") && !path.includes("\\") && !path.split("/").some((s) => s === "" || s === "." || s === "..");
}

export function sourcePathError(path: string): string | null {
  if (!isSafeRelativePath(path)) return `Invalid path "${path}": paths must be relative, with no "." or ".." segments`;
  if (ROOT_FILES.includes(path)) return null;
  if (isSourcePath(path)) return null;
  return `Unsupported file "${path}": only ${ROOT_FILES.join(", ")}, src/**/*.{${SOURCE_EXTENSIONS.map((e) => e.slice(1)).join(",")}} and server/**/*.{${SERVER_EXTENSIONS.map((e) => e.slice(1)).join(",")}}`;
}

export type SourceResult = { ok: true; manifest: Manifest; bytes: number } | { ok: false; errors: string[] };

export function validateSource(files: Record<string, string>): SourceResult {
  const errors: string[] = [];
  let bytes = 0;
  for (const [path, content] of Object.entries(files)) {
    bytes += new TextEncoder().encode(content).byteLength;
    const err = sourcePathError(path);
    if (err) errors.push(err);
  }
  if (bytes > MAX_SOURCE_BYTES) errors.push(`Source is ${(bytes / 1024 / 1024).toFixed(1)} MB; the limit is 2 MB`);
  if (!(ENTRY_POINT in files)) errors.push(`Missing entry point ${ENTRY_POINT}`);
  const manifest = parseManifest(files["lineform.json"]);
  if (!manifest.ok) errors.push(manifest.error);
  return errors.length || !manifest.ok ? { ok: false, errors } : { ok: true, manifest: manifest.manifest, bytes };
}

/** Applies a deploy's changed files (null deletes) over the base snapshot. */
export function mergeSource(base: Record<string, string>, changes: Record<string, string | null>) {
  const merged = { ...base };
  for (const [path, content] of Object.entries(changes)) {
    if (content === null) delete merged[path];
    else merged[path] = content;
  }
  return merged;
}

/** Changed or added files with their content, removed files as null (the shape a deploy sends). */
export function diffSource(local: Record<string, string>, base: Record<string, string>) {
  const changes: Record<string, string | null> = {};
  for (const [p, content] of Object.entries(local)) if (base[p] !== content) changes[p] = content;
  for (const p of Object.keys(base)) if (!(p in local)) changes[p] = null;
  return changes;
}

/**
 * Picks the deployable files out of an arbitrary set of paths (an uploaded zip or folder, a disk folder): strips a
 * single shared top-level folder, skips dependencies and hidden files, and keeps ROOT_FILES,
 * src/** and server/** source files (not .d.ts). Returns what was kept and how many files were ignored.
 */
export function selectSourceFiles(files: Record<string, string>) {
  const paths = Object.keys(files).map((p) => p.replace(/\\/g, "/").replace(/^\.\//, ""));
  const tops = new Set(paths.map((p) => p.split("/")[0]));
  const strip = tops.size === 1 && !paths.includes("lineform.json") && paths.every((p) => p.includes("/")) ? `${[...tops][0]}/` : "";
  const kept: Record<string, string> = {};
  let ignored = 0;
  Object.keys(files).forEach((original, i) => {
    const p = paths[i]!.slice(strip.length);
    const hidden = p.split("/").some((seg) => seg.startsWith(".") || seg === "node_modules");
    const deployable = ROOT_FILES.includes(p) || (isSourcePath(p) && !p.endsWith(".d.ts"));
    if (!hidden && deployable) kept[p] = files[original]!;
    else ignored++;
  });
  return { files: kept, ignored };
}
