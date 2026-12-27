// npm packages kept on this computer between builds (ADR-042). Only a copy: anything here can be deleted, and builds check what they read
// against the app's lock. Failing to write is fine too, since some AI tools run commands that can't.
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import type { NpmCache } from "@lineform/builder";

const UNUSED_DAYS = 60;

export function fileCache(dir: string): NpmCache {
  let cleaned = false;
  return {
    async get(key) {
      const file = path.join(dir, key);
      const bytes = await readFile(file).catch(() => null);
      if (bytes) void utimes(file, new Date(), new Date()).catch(() => {}); // still in use
      return bytes;
    },
    async put(key, bytes) {
      await mkdir(dir, { recursive: true });
      const partial = path.join(dir, `${key}.${process.pid}`);
      await writeFile(partial, bytes);
      await rename(partial, path.join(dir, key)); // never half a file under the real name
      if (cleaned) return;
      cleaned = true;
      const old = Date.now() - UNUSED_DAYS * 86_400_000;
      for (const f of await readdir(dir)) if ((await stat(path.join(dir, f))).mtimeMs < old) await rm(path.join(dir, f), { force: true });
    },
  };
}
