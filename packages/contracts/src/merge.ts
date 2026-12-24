import { merge } from "node-diff3";

// Three-way merge of app source snapshots (ADR-019): what you started from (base), what you have (local) and the
// newer version (remote). Used by `euclid pull` and the desktop app.

export type Snapshot = Record<string, string>;

export type MergeResult = {
  files: Snapshot;
  /** Files taken from the newer version (or merged without conflict). */
  updated: string[];
  /** Files where your local changes were kept and the newer version hadn't touched them. */
  keptLocal: string[];
  /** Files that need attention: overlapping edits (with conflict markers) or edit-vs-delete. */
  conflicts: { path: string; reason: string }[];
};

const lines = (text: string) => text.split("\n");

export function mergeSnapshots(base: Snapshot, local: Snapshot, remote: Snapshot, remoteLabel = "newer version"): MergeResult {
  const out: MergeResult = { files: {}, updated: [], keptLocal: [], conflicts: [] };
  const paths = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)]);

  for (const path of [...paths].sort()) {
    const b = base[path];
    const l = local[path];
    const r = remote[path];
    const keep = (content: string | undefined) => {
      if (content !== undefined) out.files[path] = content;
    };

    if (l === r) keep(l);
    else if (l === b) {
      keep(r); // only the newer version changed it
      out.updated.push(path);
    } else if (r === b) {
      keep(l); // only you changed it
      out.keptLocal.push(path);
    } else if (l === undefined) {
      keep(r);
      out.conflicts.push({ path, reason: `You deleted it, but the ${remoteLabel} changed it. Kept the ${remoteLabel}'s copy.` });
    } else if (r === undefined) {
      keep(l);
      out.conflicts.push({ path, reason: `The ${remoteLabel} deleted it, but you changed it. Kept your copy.` });
    } else {
      const merged = merge(lines(l), lines(b ?? ""), lines(r), { label: { a: "your changes", b: remoteLabel } });
      keep(merged.result.join("\n"));
      if (merged.conflict) out.conflicts.push({ path, reason: "You and the newer version changed the same lines. Look for <<<<<<< markers." });
      else out.updated.push(path);
    }
  }
  return out;
}

/** Leftover conflict markers from a merge, as "path:line" entries. Checked before building, for a clear message. */
export function findConflictMarkers(files: Snapshot): string[] {
  const found: string[] = [];
  for (const [path, content] of Object.entries(files)) {
    lines(content).forEach((line, i) => {
      if (/^(<{7}|>{7})( |$)/.test(line)) found.push(`${path}:${i + 1}`);
    });
  }
  return found;
}
