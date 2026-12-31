import { z } from "zod";
import { isSafeRelativePath } from "./source";

// A built bundle: index.html plus hashed files under assets/, described by files.json.
export const MAX_BUNDLE_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_BUNDLE_BYTES = 10 * 1024 * 1024;
export const MAX_BUNDLE_FILES = 100;

const CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  woff2: "font/woff2",
  // What libraries bring along (ADR-051). bin: anything browsers have no type for, like a model.
  wasm: "application/wasm",
  bin: "application/octet-stream",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  mp4: "video/mp4",
};

/** The content type a bundle file is served with, or null if the extension isn't allowed. */
export function contentTypeFor(path: string): string | null {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return path.includes(".") ? (CONTENT_TYPES[ext] ?? null) : null;
}

/** The built backend (ADR-031), when the app has server/index.ts. */
export const SERVER_FILE = "server/index.js";

export function bundlePathError(path: string): string | null {
  if (!isSafeRelativePath(path)) return `Invalid bundle path "${path}"`;
  // card.html is the library card (ADR-029), next to index.html. server/index.js is the app's backend (ADR-031): stored
  // with the bundle but never served to devices.
  if (path !== "index.html" && path !== "card.html" && path !== SERVER_FILE && !path.startsWith("assets/"))
    return `Bundle files must be index.html, card.html, ${SERVER_FILE} or under assets/ ("${path}")`;
  if (!contentTypeFor(path)) return `File type not allowed in a bundle: "${path}"`;
  return null;
}

export const FileEntry = z.object({
  path: z.string(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().nonnegative(),
  contentType: z.string(),
});
export type FileEntry = z.infer<typeof FileEntry>;

export const FilesJson = z.array(FileEntry).max(MAX_BUNDLE_FILES);

/** Structural checks on files.json (the API separately checks each file's uploaded bytes against it). */
export function validateFilesJson(entries: FileEntry[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const e of entries) {
    const err = bundlePathError(e.path);
    if (err) errors.push(err);
    if (seen.has(e.path)) errors.push(`Duplicate bundle path "${e.path}"`);
    seen.add(e.path);
    if (e.size > MAX_BUNDLE_FILE_BYTES) errors.push(`"${e.path}" is larger than 5 MB`);
    total += e.size;
  }
  if (!seen.has("index.html")) errors.push("Bundle is missing index.html");
  if (total > MAX_BUNDLE_BYTES) errors.push("Bundle is larger than 10 MB");
  return errors;
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
