// The helper's stand-in for @lineform/local's host.ts (packages/cli/scripts/build-helper.mjs swaps them): the builder, its
// libraries, the template and the types all come from the Lineform site the helper was downloaded from. Big files are kept in
// ~/.lineform, named by their hash, so each is downloaded once and a changed one is never mistaken for the old.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build, installFastZeroTimers, packageTypes, type BuildOptions, type BuildResult, type NpmOptions, type Snapshot } from "@lineform/builder";
import { LOCK_FILE } from "@lineform/contracts";
import * as esbuild from "esbuild-wasm/esm/browser.js";
import type { Api } from "../../local/src/api";
import { LocalError } from "../../local/src/config";
import { fileCache } from "../../local/src/npm-cache";

export const HOME = process.env.LINEFORM_HOME ?? path.join(homedir(), ".lineform");
/** Written into the file when the site serves it (apps/api/src/start.ts). */
export const ORIGIN = ((globalThis as { LINEFORM_ORIGIN?: string }).LINEFORM_ORIGIN ?? process.env.LINEFORM_ORIGIN ?? "").replace(/\/$/, "");

type SiteFile = { path: string; sha256: string };
export type SiteFiles = { version: string; esbuild: SiteFile; snapshot: SiteFile; types: SiteFile; typecheck: SiteFile };

const cacheDir = path.join(HOME, "cache");
const latestFile = path.join(cacheDir, "latest.json");

let site: Promise<SiteFiles> | undefined;
/** What the site has now. Offline, what it had last time. */
export function siteFiles(): Promise<SiteFiles> {
  return (site ??= (async () => {
    try {
      const res = await fetch(`${ORIGIN}/helper.json`, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const files = (await res.json()) as SiteFiles;
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(latestFile, JSON.stringify(files));
      return files;
    } catch (e) {
      // Sandboxes often allow reading the cache but not writing it or using the network: that's enough to build.
      if (existsSync(latestFile)) return JSON.parse(readFileSync(latestFile, "utf8")) as SiteFiles;
      throw new LocalError(`Can't reach ${ORIGIN} (${(e as Error).message}). The first run downloads the builder, so it needs the internet: allow this command to use the network.`);
    }
  })());
}

/** Connections drop, and a site being updated can answer with half a file, so it tries a few times. */
async function download(url: string, sha256: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    let reached = false;
    try {
      const res = await fetch(ORIGIN + url);
      reached = true;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error("it isn't the file that was expected");
      return bytes;
    } catch (e) {
      if (attempt < 4) await new Promise((r) => setTimeout(r, attempt * 700));
      else throw new LocalError(`Couldn't download ${ORIGIN + url} (${(e as Error).message}). ${reached ? "Try again in a minute." : "Allow this command to use the network, then try again."}`);
    }
  }
}

/** Downloads a file once, and says where it is. */
async function cached(which: "esbuild" | "snapshot" | "types" | "typecheck"): Promise<string> {
  const { path: url, sha256 } = (await siteFiles())[which];
  const file = path.join(cacheDir, `${which}-${sha256.slice(0, 16)}${path.extname(url)}`);
  if (existsSync(file)) return file;
  const bytes = await download(url, sha256);
  mkdirSync(cacheDir, { recursive: true });
  const partial = `${file}.${process.pid}`;
  writeFileSync(partial, bytes);
  renameSync(partial, file); // never leave half a file under the real name
  for (const old of readdirSync(cacheDir)) if (old.startsWith(`${which}-`) && path.join(cacheDir, old) !== file) rmSync(path.join(cacheDir, old), { force: true });
  return file;
}
const siteFile = async (which: Parameters<typeof cached>[0]) => readFileSync(await cached(which));

let builder: Promise<Snapshot> | undefined;
export async function buildSource(files: Record<string, string>, options: BuildOptions = {}): Promise<BuildResult> {
  builder ??= (async () => {
    const [wasm, snapshot] = [await siteFile("esbuild"), await siteFile("snapshot")];
    // esbuild's browser build looks for `self`, and passes messages through zero-delay timers.
    (globalThis as { self?: unknown }).self ??= globalThis;
    installFastZeroTimers();
    await esbuild.initialize({ wasmModule: await WebAssembly.compile(new Uint8Array(wasm)), worker: false });
    return JSON.parse(snapshot.toString("utf8")) as Snapshot;
  })();
  return build(esbuild, await builder, files, { npm: npmOptions, ...options });
}
export const npmOptions: NpmOptions = { cache: fileCache(path.join(cacheDir, "npm")) };

export const templateFiles = async (api: Api) => (await api.get<{ files: Record<string, string> }>("/v1/template")).files;
export const typeDefinitions = async () => JSON.parse((await siteFile("types")).toString("utf8")) as Record<string, string>;

/** Mistakes that build but break when the app runs (packages/builder/src/typecheck.ts). */
export async function typeProblems(files: Record<string, string>): Promise<string[]> {
  const { default: check } = (await import(pathToFileURL(await cached("typecheck")).href)) as { default: (files: Record<string, string>, types: Record<string, string>) => string[] };
  const packages = await packageTypes(files[LOCK_FILE] ?? null, npmOptions).catch(() => ({}));
  return check(files, { ...packages, ...(await typeDefinitions()) });
}
