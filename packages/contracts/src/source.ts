import { parseManifest, type Manifest } from "./manifest";

// Rules for an app's source snapshot. The API checks these on every deploy; the builder checks them before building.
export const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
export const ENTRY_POINT = "src/main.tsx";
export const SOURCE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".css", ".json"] as const;
const ROOT_FILES = new Set(["euclid.json", "index.html"]);

export function isSafeRelativePath(path: string) {
  return !path.startsWith("/") && !path.includes("\\") && !path.split("/").some((s) => s === "" || s === "." || s === "..");
}

export function sourcePathError(path: string): string | null {
  if (!isSafeRelativePath(path)) return `Invalid path "${path}": paths must be relative, with no "." or ".." segments`;
  if (ROOT_FILES.has(path)) return null;
  if (path.startsWith("src/") && SOURCE_EXTENSIONS.some((e) => path.endsWith(e))) return null;
  return `Unsupported file "${path}": only euclid.json, index.html and src/**/*.{${SOURCE_EXTENSIONS.map((e) => e.slice(1)).join(",")}}`;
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
  const manifest = parseManifest(files["euclid.json"]);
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
