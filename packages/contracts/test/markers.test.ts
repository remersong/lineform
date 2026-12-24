import { describe, expect, it } from "vitest";
import { findConflictMarkers } from "../src/markers";

describe("findConflictMarkers", () => {
  it("finds leftover markers and ignores look-alikes", () => {
    const files = { "a.ts": "one\n<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> main\n", "ok.ts": "const x = 1 << 7;" };
    expect(findConflictMarkers(files)).toEqual(["a.ts:2", "a.ts:6"]);
  });
});
