import { describe, expect, it } from "vitest";
import { nextRun, parseManifest } from "../src";

const next = (cron: string, tz: string, after: string) => nextRun(cron, tz, new Date(after))?.toISOString() ?? null;
const ok = (schedule: unknown) => parseManifest(JSON.stringify({ name: "Turns", collections: {}, schedules: { weekly: schedule } })).ok;

describe("schedules", () => {
  it("finds the next time, in a time zone", () => {
    expect(next("0 9 * * 1", "UTC", "2026-12-26T12:00:00Z")).toBe("2026-12-28T09:00:00.000Z"); // the next Monday
    expect(next("0 9 * * 1", "America/New_York", "2026-12-26T12:00:00Z")).toBe("2026-12-28T14:00:00.000Z");
    expect(next("*/15 8-9 * * *", "UTC", "2026-12-26T08:45:00Z")).toBe("2026-12-26T09:00:00.000Z"); // strictly after
    expect(next("30 23 31 12 *", "Asia/Tokyo", "2026-12-26T00:00:00Z")).toBe("2026-12-31T14:30:00.000Z");
    expect(next("0 0 29 2 *", "UTC", "2026-12-26T00:00:00Z")).toBe("2028-02-29T00:00:00.000Z");
    expect(next("0 0 13 * 5", "UTC", "2026-12-26T00:00:00Z")).toBe("2027-01-01T00:00:00.000Z"); // the 13th or a Friday
    expect(next("0 0 30 2 *", "UTC", "2026-12-26T00:00:00Z")).toBeNull();
  });

  it("keeps the clock time across clock changes, and always moves forward", () => {
    expect(next("0 9 * * *", "America/New_York", "2027-03-13T15:00:00Z")).toBe("2027-03-14T13:00:00.000Z");
    // 2:30 doesn't exist on March 14, 2027 and 1:30 happens twice on November 7: each still runs once a day.
    for (const [cron, from, days] of [["30 2 * * *", "2027-03-12T00:00:00Z", 4], ["30 1 * * *", "2027-11-05T00:00:00Z", 4]] as const) {
      let at = new Date(from);
      const seen: string[] = [];
      for (let i = 0; i < days; i++) seen.push((at = nextRun(cron, "America/New_York", at)!).toISOString().slice(0, 10));
      expect(new Set(seen).size).toBe(days);
    }
  });

  it("checks lineform.json", () => {
    expect(ok("0 9 * * 1")).toBe(true);
    expect(ok({ cron: "*/5 * * * *", timezone: "Europe/Paris" })).toBe(true);
    for (const bad of ["* * * * *", "0,2 * * * *", "0,58 * * * *", "0 9 * *", "61 * * * *", "0 9 * * mon", "0 0 30 2 *", { cron: "0 9 * * 1", timezone: "Mars/Base" }]) expect(ok(bad), JSON.stringify(bad)).toBe(false);
  });
});
