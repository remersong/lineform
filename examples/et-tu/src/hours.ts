// Reads OpenStreetMap opening hours ("Mo-Fr 07:00-21:00; Sa,Su 08:00-24:00"). Covers what restaurants really write;
// anything it doesn't fully understand (seasons, sunset) comes back as null, "unknown", never as a guess.

export type Clock = { day: number; minute: number; /** "Dec 25" */ date: string; /** A day many places close. */ holiday: boolean }; // day 0 is Monday
export type Status = { open: boolean; /** Minutes until it closes; null if it doesn't. */ closesIn: number | null };

const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const D = "(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)";
const DAY_PART = new RegExp(`^${D}(?:\\s*[-,]\\s*${D})*`);
const TIME = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/;

/** What the clock on the wall says in a time zone. */
export function clockIn(timeZone: string | undefined, now = new Date()): Clock {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const day = DAYS.indexOf(get("weekday").slice(0, 2));
  const date = `${get("month")} ${get("day")}`;
  const thanksgiving = get("month") === "Nov" && day === 3 && Number(get("day")) >= 22 && Number(get("day")) <= 28;
  return { day, minute: Number(get("hour")) * 60 + Number(get("minute")), date, holiday: thanksgiving || ["Dec 25", "Jan 01", "Jul 04"].includes(date) };
}

function days(text: string): number[] {
  const out: number[] = [];
  for (const part of text.split(",")) {
    const [a, b] = part.split("-").map((d) => DAYS.indexOf(d.trim()));
    if (a === undefined || a < 0) continue; // holidays are handled in status()
    if (b === undefined || b < 0) out.push(a);
    else for (let d = a; ; d = (d + 1) % 7) {
      out.push(d);
      if (d === b) break;
    }
  }
  return out;
}

export function status(hours: string, at: Clock): Status | null {
  const text = hours.trim().replace(/[–—]/g, "-");
  if (/^24\/7$/.test(text)) return { open: true, closesIn: null };
  const week: [number, number][][] = Array.from({ length: 7 }, () => []);
  // "Mo-Th 12:00-23:00, Fr-Sa 12:00-24:00": a comma before a day starts a new rule, like a semicolon.
  const rules = text.replace(new RegExp(`(\\d\\d:\\d\\d\\+?|off|closed)\\s*,\\s*(?=${D})`, "g"), "$1;").split(/;|\|\|/);
  let understood = false;
  for (const raw of rules) {
    const rule = raw.trim();
    if (!rule) continue;
    // "Dec 25 off", "PH off": only matters on the day itself.
    const oneDay = rule.match(/^([A-Z][a-z]{2}) (\d{1,2})\s+(off|closed)$/);
    if (oneDay) {
      if (at.date === `${oneDay[1]} ${oneDay[2]!.padStart(2, "0")}`) return { open: false, closesIn: null };
      continue;
    }
    if (at.holiday && /^PH\b.*(off|closed)$/.test(rule)) return { open: false, closesIn: null };
    const dayPart = rule.match(DAY_PART)?.[0] ?? "";
    const which = dayPart ? days(dayPart) : [0, 1, 2, 3, 4, 5, 6];
    const rest = rule.slice(dayPart.length).replace(/^\s*:?\s*/, "").replace(/"[^"]*"/g, "").trim();
    if (dayPart && !which.length) continue; // only about holidays
    let spans: [number, number][] = [];
    if (/^(off|closed)$/.test(rest)) spans = [];
    else if (rest === "24/7" || rest === "00:00-24:00") spans = [[0, 1440]];
    else {
      for (const t of rest.split(",")) {
        const m = t.trim().match(TIME);
        if (!m) return null;
        const start = Number(m[1]) * 60 + Number(m[2]);
        const end = Number(m[3]) * 60 + Number(m[4]);
        spans.push([start, end <= start ? end + 1440 : end]);
      }
    }
    for (const d of which) week[d] = spans;
    understood = true;
  }
  if (!understood) return null;
  // Today's hours, then last night's if they ran past midnight.
  for (const [offset, day] of [[0, at.day], [1440, (at.day + 6) % 7]] as const) {
    for (const [start, end] of week[day]!) {
      const m = at.minute + offset;
      if (m < start || m >= end) continue;
      let left = end - m;
      // Closing at midnight and opening at midnight is just staying open.
      const next = offset ? at.day : (at.day + 1) % 7;
      const on = end === 1440 && week[next]!.find(([s]) => s === 0);
      if (on) left += on[1];
      return { open: true, closesIn: left >= 1440 ? null : left };
    }
  }
  return { open: false, closesIn: null };
}
