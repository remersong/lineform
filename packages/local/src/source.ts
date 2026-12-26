import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sourcePathError } from "@lineform/contracts";

const ROOT_FILES = ["lineform.json", "index.html"];

/** The deployable files of a project: lineform.json, index.html, src/** and server/** (the backend) with source extensions. */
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
      else if (sourcePathError(relPath) === null && !name.endsWith(".d.ts")) files[relPath] = readFileSync(full, "utf8");
    }
  };
  for (const top of ["src", "server"]) {
    try {
      walk(top);
    } catch {}
  }
  return files;
}

export { diffSource } from "@lineform/contracts";

export function writeSource(dir: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    if (!full.startsWith(path.resolve(dir) + path.sep)) continue; // never write outside the project
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}
