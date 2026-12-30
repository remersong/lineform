// Where the plane is, where the sun is, and which window it's in. Angles in degrees, times in milliseconds.
export type Point = { lat: number; lon: number };
export type Airport = Point & { code: string; city: string };
export type Side = "left" | "right";
export type Moment = { /** 0 to 1 along the way */ t: number; at: Point; heading: number; /** The sun's height above the horizon */ altitude: number; /** Its direction, clockwise from the plane's nose */ bearing: number };
export type Verdict = { kind: "sunset" | "sunrise" | "day" | "night"; side: Side; best: Moment };

const R = Math.PI / 180;
const sin = (d: number) => Math.sin(d * R);
const cos = (d: number) => Math.cos(d * R);
const atan2 = (y: number, x: number) => Math.atan2(y, x) / R;
const asin = (x: number) => Math.asin(Math.max(-1, Math.min(1, x))) / R;
const turn = (d: number) => ((d % 360) + 360) % 360;

export function apart(a: Point, b: Point) {
  const h = sin((b.lat - a.lat) / 2) ** 2 + cos(a.lat) * cos(b.lat) * sin((b.lon - a.lon) / 2) ** 2;
  return 2 * asin(Math.sqrt(h));
}
/** A great circle, the short way round. */
export function along(a: Point, b: Point, t: number): Point {
  const d = apart(a, b);
  if (d < 1e-6) return a;
  const p = sin((1 - t) * d) / sin(d);
  const q = sin(t * d) / sin(d);
  const x = p * cos(a.lat) * cos(a.lon) + q * cos(b.lat) * cos(b.lon);
  const y = p * cos(a.lat) * sin(a.lon) + q * cos(b.lat) * sin(b.lon);
  const z = p * sin(a.lat) + q * sin(b.lat);
  return { lat: atan2(z, Math.hypot(x, y)), lon: atan2(y, x) };
}
export const headingTo = (a: Point, b: Point) => turn(atan2(sin(b.lon - a.lon) * cos(b.lat), cos(a.lat) * sin(b.lat) - sin(a.lat) * cos(b.lat) * cos(b.lon - a.lon)));

/** The place the sun is straight above (good to about 0.01 degrees). */
export function sunOver(ms: number): Point {
  const d = ms / 86_400_000 - 10957.5;
  const g = 357.529 + 0.98560028 * d;
  const l = 280.459 + 0.98564736 * d + 1.915 * sin(g) + 0.02 * sin(2 * g);
  const e = 23.439;
  const hours = 18.697374558 + 24.06570982441908 * d;
  return { lat: asin(sin(e) * sin(l)), lon: turn(atan2(cos(e) * sin(l), cos(l)) - hours * 15 + 180) - 180 };
}

/** Cruising speed, and half an hour for getting up and down. */
export const flightMs = (a: Point, b: Point) => ((apart(a, b) * 111.2) / 870 + 0.5) * 3_600_000;

export function momentAt(a: Point, b: Point, departs: number, t: number): Moment {
  const at = along(a, b, t);
  const heading = t < 0.999 ? headingTo(at, b) : headingTo(along(a, b, 0.99), b);
  const sun = sunOver(departs + t * flightMs(a, b));
  return { t, at, heading, altitude: 90 - apart(at, sun), bearing: turn(headingTo(at, sun) - heading) };
}
export const sideOf = (m: Moment): Side => (m.bearing < 180 ? "right" : "left");

/** The side with more low sun over the whole flight, and when it looks best. */
export function judge(a: Point, b: Point, departs: number): Verdict {
  const all = Array.from({ length: 241 }, (_, i) => momentAt(a, b, departs, i / 240));
  const glow = (m: Moment) => Math.exp(-(((m.altitude - 1) / 4) ** 2)) * Math.abs(sin(m.bearing));
  const total = { left: 0, right: 0 };
  for (const m of all) total[sideOf(m)] += glow(m);
  const side: Side = total.right > total.left ? "right" : "left";
  const best = all.filter((m) => sideOf(m) === side).reduce<Moment | null>((x, m) => (!x || glow(m) > glow(x) ? m : x), null);
  if (best && glow(best) > 0.25) {
    const next = momentAt(a, b, departs, Math.min(1, best.t + 0.02));
    const before = momentAt(a, b, departs, Math.max(0, best.t - 0.02));
    return { kind: next.altitude < before.altitude ? "sunset" : "sunrise", side, best };
  }
  const day = all.filter((m) => m.altitude > 0);
  if (day.length < 24) return { kind: "night", side: "left", best: all[120]! };
  // Bright all the way: the better seat is out of the glare.
  const glare = { left: 0, right: 0 };
  for (const m of day) glare[sideOf(m)] += Math.abs(sin(m.bearing)) * cos(m.altitude);
  return { kind: "day", side: glare.left > glare.right ? "right" : "left", best: all[120]! };
}
