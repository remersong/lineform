// Where the builder and the template come from when running inside this repo (the CLI and desktop app). The downloadable
// helper (packages/cli/src/lineform.ts) swaps this file for packages/cli/src/site-host.ts, which gets both from the site.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, type BuildOptions, type BuildResult, type NpmOptions, type Snapshot } from "@lineform/builder";
import * as esbuild from "esbuild";
import type { Api } from "./api";
import { CONFIG_DIR, LocalError } from "./config";
import { fileCache } from "./npm-cache";

export async function buildSource(files: Record<string, string>, options: BuildOptions = {}): Promise<BuildResult> {
  return build(esbuild, loadSnapshot(), files, { npm: npmOptions, ...options });
}
export const npmOptions: NpmOptions = { cache: fileCache(path.join(CONFIG_DIR, "npm")) };

export const TEMPLATE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../templates/react");

/** A template folder's files, by path. */
export function readTemplate(dir = TEMPLATE_DIR): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (rel: string) => {
    for (const name of readdirSync(path.join(dir, rel))) {
      if (["node_modules", ".lineform", ".DS_Store"].includes(name)) continue;
      const p = rel ? `${rel}/${name}` : name;
      if (statSync(path.join(dir, p)).isDirectory()) walk(p);
      else files[p] = readFileSync(path.join(dir, p), "utf8");
    }
  };
  walk("");
  return files;
}

export const templateFiles = async (_api: Api) => readTemplate();

export function loadSnapshot(): Snapshot {
  const require = createRequire(import.meta.url);
  const builderDir = path.dirname(require.resolve("@lineform/builder/package.json"));
  const file = path.join(builderDir, "dist/snapshot.json");
  const read = () => JSON.parse(readFileSync(file, "utf8")) as Snapshot;
  let snapshot: Snapshot | null = existsSync(file) ? read() : null;
  // The snapshot embeds the SDK's, UI kit's and card pieces' source. If any changed since it was made, apps would ship the old
  // one (and crash calling anything new), so rebuild it first.
  if (!snapshot || sdkChanged(snapshot, builderDir)) {
    try {
      execFileSync("pnpm", ["--filter", "@lineform/builder", "snapshot"], { cwd: builderDir, stdio: "ignore" });
      snapshot = read();
    } catch {
      throw new LocalError("Couldn't build the builder's dependency snapshot. Run `pnpm --filter @lineform/builder snapshot` to see why.");
    }
  }
  return snapshot;
}

function sdkChanged(snapshot: Snapshot, builderDir: string) {
  return ["sdk", "ui", "card", "server"].some((pkg) => {
    const src = path.resolve(builderDir, `../${pkg}/src`);
    if (!existsSync(src)) return false; // not in the monorepo
    const prefix = `../${pkg}/src/`;
    const onDisk = readdirSync(src).filter((f) => /\.tsx?$/.test(f));
    const inSnapshot = Object.keys(snapshot.files).filter((k) => k.startsWith(prefix));
    if (onDisk.length !== inSnapshot.length) return true;
    return onDisk.some((f) => snapshot.files[prefix + f] !== readFileSync(path.join(src, f), "utf8"));
  });
}
