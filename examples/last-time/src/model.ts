import { differenceInCalendarDays, format, parseISO } from "date-fns";

// A thing you do now and then. Dates are the person's local calendar days ("yyyy-MM-dd"), newest first.
export type Thing = { name: string; emoji?: string; everyDays?: number | null; history?: string[] };

export const MAX_HISTORY = 200;
export const today = () => format(new Date(), "yyyy-MM-dd");
export const daysSince = (date: string, now = new Date()) => differenceInCalendarDays(now, parseISO(date));

export type Status = { state: "fresh" | "due" | "late" | "never" | "untimed"; elapsed: number | null; level: number; urgency: number };

/** How fresh a thing is: `level` is how full its tile is (1 = just done, 0 = due or overdue). */
export function status(t: Thing, now = new Date()): Status {
  const last = t.history?.[0];
  if (!last) return { state: "never", elapsed: null, level: 0, urgency: 0.5 };
  const elapsed = Math.max(0, daysSince(last, now));
  if (!t.everyDays) return { state: "untimed", elapsed, level: 0, urgency: -1 / (elapsed + 1) };
  const ratio = elapsed / t.everyDays;
  return { state: ratio > 1 ? "late" : ratio >= 0.75 ? "due" : "fresh", elapsed, level: Math.max(0, 1 - ratio), urgency: ratio };
}

/** The big number on a tile and its unit: "Today", "12 days", "5 weeks", "3 months". */
export function age(elapsed: number | null): { count: string; unit: string } {
  if (elapsed === null) return { count: "–", unit: "not yet" };
  if (elapsed === 0) return { count: "Today", unit: "" };
  if (elapsed < 21) return { count: String(elapsed), unit: elapsed === 1 ? "day" : "days" };
  if (elapsed < 90) return { count: String(Math.round(elapsed / 7)), unit: "weeks" };
  if (elapsed < 730) return { count: String(Math.round(elapsed / 30.4)), unit: "months" };
  return { count: String(Math.round(elapsed / 365)), unit: "years" };
}

export function every(days: number | null | undefined) {
  if (!days) return null;
  if (days % 30 === 0) return days === 30 ? "Every month" : `Every ${days / 30} months`;
  if (days % 7 === 0) return days === 7 ? "Every week" : `Every ${days / 7} weeks`;
  return days === 1 ? "Every day" : `Every ${days} days`;
}

/** The line under the number: when it's due, or how late. */
export function dueLine(t: Thing, s: Status) {
  if (s.state === "never") return "Tap when you do it";
  if (!t.everyDays) {
    const gap = typicalGap(t.history ?? []);
    return gap ? `usually every ${gap} days` : "no schedule";
  }
  const left = t.everyDays - (s.elapsed ?? 0);
  if (left > 1) return `due in ${left} days`;
  if (left === 1) return "due tomorrow";
  if (left === 0) return "due today";
  return left === -1 ? "1 day late" : `${-left} days late`;
}

/** Median days between the last several times, once there are at least two gaps. */
export function typicalGap(history: string[]) {
  const gaps = history.slice(0, 9).flatMap((d, i, a) => (a[i + 1] ? [differenceInCalendarDays(parseISO(d), parseISO(a[i + 1]!))] : []));
  if (gaps.length < 2) return null;
  const sorted = [...gaps].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

export const SUGGESTIONS: { name: string; emoji: string; everyDays: number }[] = [
  { name: "Changed the air filter", emoji: "🌬️", everyDays: 90 },
  { name: "Haircut", emoji: "💈", everyDays: 35 },
  { name: "Called Grandma", emoji: "📞", everyDays: 14 },
  { name: "Washed the sheets", emoji: "🛏️", everyDays: 14 },
  { name: "Watered the plants", emoji: "🪴", everyDays: 7 },
  { name: "Oil change", emoji: "🚗", everyDays: 180 },
];

export const EMOJI = ["🌬️", "💈", "📞", "🛏️", "🪴", "🚗", "🦷", "🧹", "🐶", "💊", "🧺", "🔋", "🪒", "🧊", "🗑️", "🏃", "📚", "💧"];
