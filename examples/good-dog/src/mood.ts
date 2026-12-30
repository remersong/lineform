// What the dog wants, from what's been logged. Shared by the app and its card.
export type Kind = "fed" | "walk";
export type Entry = { kind: Kind; at: string };
export type Dog = { name: string };
export type Mood = "hungry" | "walk" | "awake" | "asleep";

const HOUR = 3_600_000;
export const HUNGRY_AFTER = 9 * HOUR;
export const WALK_AFTER = 6 * HOUR;
/** Two dinners this close together is probably a mistake. */
export const TOO_SOON = 4 * HOUR;
/** How long the dog stays up after something nice happened. */
const EXCITED = HOUR / 4;

export const lastOf = <T extends Entry>(log: T[], kind: Kind) => log.find((e) => e.kind === kind);
const since = (e: Entry | undefined, now: number) => (e ? now - Date.parse(e.at) : Infinity);

export function moodOf(log: Entry[], now: number): Mood {
  const fed = since(lastOf(log, "fed"), now);
  const walked = since(lastOf(log, "walk"), now);
  if (fed > HUNGRY_AFTER) return "hungry";
  if (walked > WALK_AFTER) return "walk";
  return Math.min(fed, walked) < EXCITED ? "awake" : "asleep";
}

export function ago(at: string, now: number) {
  const m = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}
