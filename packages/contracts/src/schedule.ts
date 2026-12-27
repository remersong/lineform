// When an app's scheduled jobs run (ADR-044): five-part cron, in a time zone. Only numbers, *, ranges, lists and steps.
import { z } from "zod";

export const SCHEDULE_NAME = /^[a-z][a-z0-9-]{0,39}$/;
/** Jobs run at most this often, so one app can't use up the account. */
export const MIN_SCHEDULE_MINUTES = 5;

const FIELDS = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day of the month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  { name: "day of the week", min: 0, max: 7 }, // 0 and 7 are Sunday
] as const;

type Cron = { minutes: number[]; hours: number[]; days: Set<number>; months: Set<number>; weekdays: Set<number>; anyDay: boolean; anyWeekday: boolean };

function parseField(text: string, { name, min, max }: (typeof FIELDS)[number]): number[] {
  const out = new Set<number>();
  for (const part of text.split(",")) {
    const m = part.match(/^(\*|(\d{1,2})(?:-(\d{1,2}))?)(?:\/(\d{1,2}))?$/);
    if (!m) throw new Error(`"${part}" isn't a valid ${name}`);
    const step = m[4] === undefined ? 1 : Number(m[4]);
    const from = m[1] === "*" ? min : Number(m[2]);
    const to = m[1] === "*" ? max : m[3] !== undefined ? Number(m[3]) : m[4] !== undefined ? max : from;
    if (step < 1 || from < min || to > max || from > to) throw new Error(`"${part}" isn't a valid ${name} (${min} to ${max})`);
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return [...out].sort((a, b) => a - b);
}

export function parseCron(text: string): Cron {
  const parts = text.trim().split(/\s+/);
  if (parts.length !== 5) throw new Error('use five parts: minute, hour, day of the month, month, day of the week, like "0 9 * * 1"');
  const [minutes, hours, days, months, weekdays] = parts.map((p, i) => parseField(p, FIELDS[i]!)) as [number[], number[], number[], number[], number[]];
  return { minutes, hours, days: new Set(days), months: new Set(months), weekdays: new Set(weekdays.map((d) => d % 7)), anyDay: parts[2] === "*", anyWeekday: parts[4] === "*" };
}

const formats = new Map<string, Intl.DateTimeFormat>();
/** The clock time in a zone, as if it were UTC. */
function wallClock(at: number, timezone: string): number {
  let f = formats.get(timezone);
  if (!f) formats.set(timezone, (f = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })));
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)])) as Record<string, number>;
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
}
function fromWallClock(wall: number, timezone: string): number {
  const first = wall - (wallClock(wall, timezone) - wall);
  return wall - (wallClock(first, timezone) - first);
}

const DAY = 86_400_000;
/** The first time after `after`, or null if it never comes (February 30). A time a clock change skips runs an hour off that day. */
export function nextRun(cron: string, timezone: string, after: Date): Date | null {
  const c = parseCron(cron);
  const start = Math.floor(wallClock(Math.floor(after.getTime() / 1000) * 1000, timezone) / DAY) * DAY;
  // Eight years, because February 29 can be that far away.
  for (let day = start, end = start + 366 * 8 * DAY; day < end; day += DAY) {
    const d = new Date(day);
    if (!c.months.has(d.getUTCMonth() + 1)) continue;
    const [byDay, byWeekday] = [c.days.has(d.getUTCDate()), c.weekdays.has(d.getUTCDay())];
    // As in cron: with both given, either will do.
    if (!(c.anyDay || c.anyWeekday ? byDay && byWeekday : byDay || byWeekday)) continue;
    for (const h of c.hours)
      for (const m of c.minutes) {
        const at = fromWallClock(day + h * 3_600_000 + m * 60_000, timezone);
        if (at > after.getTime()) return new Date(at);
      }
  }
  return null;
}

const isTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const CronText = z.string().superRefine((text, ctx) => {
  try {
    const { minutes } = parseCron(text);
    const tooOften = minutes.some((m, i) => i > 0 && m - minutes[i - 1]! < MIN_SCHEDULE_MINUTES) || (minutes.length > 1 && minutes[0]! + 60 - minutes.at(-1)! < MIN_SCHEDULE_MINUTES);
    if (tooOften) ctx.addIssue({ code: "custom", message: `schedules can run every ${MIN_SCHEDULE_MINUTES} minutes at most, like "*/${MIN_SCHEDULE_MINUTES} * * * *"` });
    else if (!nextRun(text, "UTC", new Date())) ctx.addIssue({ code: "custom", message: "this day never comes" });
  } catch (e) {
    ctx.addIssue({ code: "custom", message: (e as Error).message });
  }
});

/** "0 9 * * 1" (UTC), or with a time zone: { "cron": "0 9 * * 1", "timezone": "America/New_York" }. */
export const Schedule = z.union([CronText, z.object({ cron: CronText, timezone: z.string().refine(isTimezone, 'timezone: use a name like "America/New_York"') }).strict()]);
export type Schedule = z.infer<typeof Schedule>;
export const scheduleTimes = (s: Schedule) => (typeof s === "string" ? { cron: s, timezone: "UTC" } : s);

export const SECRET_NAME = /^[a-z][a-z0-9_]{0,39}$/;
