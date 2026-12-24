import { describe, expect, it } from "vitest";
import { findConflictMarkers, mergeSnapshots } from "../src/merge";

describe("mergeSnapshots", () => {
  const base = { "a.ts": "one\ntwo\nthree", "b.ts": "b", "gone.ts": "x", "edit-vs-delete.ts": "e" };

  it("takes remote-only changes, keeps local-only changes, and handles adds and deletes", () => {
    const local = { ...base, "b.ts": "b local", "mine.ts": "new local file" };
    const remote = { ...base, "a.ts": "one\nTWO\nthree", "theirs.ts": "new remote file" };
    delete (remote as Record<string, string>)["gone.ts"];
    const r = mergeSnapshots(base, local, remote, "version 5");
    expect(r.files).toEqual({
      "a.ts": "one\nTWO\nthree",
      "b.ts": "b local",
      "edit-vs-delete.ts": "e",
      "mine.ts": "new local file",
      "theirs.ts": "new remote file",
    });
    expect(r.updated.sort()).toEqual(["a.ts", "gone.ts", "theirs.ts"]);
    expect(r.keptLocal.sort()).toEqual(["b.ts", "mine.ts"]);
    expect(r.conflicts).toEqual([]);
  });

  it("merges non-overlapping edits to the same file line by line", () => {
    const local = { ...base, "a.ts": "ONE\ntwo\nthree" };
    const remote = { ...base, "a.ts": "one\ntwo\nTHREE" };
    const r = mergeSnapshots(base, local, remote);
    expect(r.files["a.ts"]).toBe("ONE\ntwo\nTHREE");
    expect(r.conflicts).toEqual([]);
  });

  it("marks overlapping edits and edit-vs-delete as conflicts", () => {
    const local = { ...base, "a.ts": "one\nmine\nthree" };
    delete (local as Record<string, string>)["edit-vs-delete.ts"];
    const remote = { ...base, "a.ts": "one\ntheirs\nthree", "edit-vs-delete.ts": "e changed" };
    const r = mergeSnapshots(base, local, remote, "version 5");
    expect(r.files["a.ts"]).toContain("<<<<<<< your changes");
    expect(r.files["a.ts"]).toContain(">>>>>>> version 5");
    expect(r.files["edit-vs-delete.ts"]).toBe("e changed");
    expect(r.conflicts.map((c) => c.path).sort()).toEqual(["a.ts", "edit-vs-delete.ts"]);
    expect(findConflictMarkers(r.files)).toEqual(["a.ts:2", "a.ts:6"]);
    expect(findConflictMarkers({ "ok.ts": "const x = 1 << 7;" })).toEqual([]);
  });
});
