import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SOURCE_EXTENSIONS } from "@euclid/contracts";

const ROOT_FILES = ["euclid.json", "index.html"];

/** The deployable files of a project: euclid.json, index.html and src/** with source extensions. */
export function collectSource(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of ROOT_FILES) {
    try {
      files[name] = readFileSync(path.join(dir, name), "utf8");
    } catch {}
  }
  const walk = (rel: string) => {
    for (const name of readdirSync(path.join(dir, rel)).sort()) {
      const relPath = `${rel}/${name}`;
      const full = path.join(dir, relPath);
      if (statSync(full).isDirectory()) walk(relPath);
      else if (SOURCE_EXTENSIONS.some((e) => name.endsWith(e)) && !name.endsWith(".d.ts")) files[relPath] = readFileSync(full, "utf8");
    }
  };
  try {
    walk("src");
  } catch {}
  return files;
}

/** Changed or added files with their content, removed files as null. */
export function diffSource(local: Record<string, string>, remote: Record<string, string>) {
  const changes: Record<string, string | null> = {};
  for (const [p, content] of Object.entries(local)) if (remote[p] !== content) changes[p] = content;
  for (const p of Object.keys(remote)) if (!(p in local)) changes[p] = null;
  return changes;
}

export function writeSource(dir: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    if (!full.startsWith(path.resolve(dir) + path.sep)) continue; // never write outside the project
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}
