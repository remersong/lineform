// Leftover merge-conflict markers (e.g. from a Git merge in the folder) make a build fail with a confusing parser
// error, so they're checked first and reported plainly.

export type Snapshot = Record<string, string>;

/** Leftover conflict markers, as "path:line" entries. */
export function findConflictMarkers(files: Snapshot): string[] {
  const found: string[] = [];
  for (const [path, content] of Object.entries(files)) {
    content.split("\n").forEach((line, i) => {
      if (/^(<{7}|>{7})( |$)/.test(line)) found.push(`${path}:${i + 1}`);
    });
  }
  return found;
}
