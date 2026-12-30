// A plane window, and the sky you'd see out of it. Flat color, like the card in the seat pocket.
import { useId } from "react";
import type { Moment, Side } from "./sun";

export const LINE = "#10202e";
// The sky in five flat bands, top to horizon, then the cloud below. `sunward` is the window with the sun in it, `away` the
// one across the aisle. Each band moves only towards its neighbor in time, so blue never turns to brown on its way to gold.
type Sky = { sun: number; sunward: string[]; away: string[] };
const SKY: Sky[] = [
  { sun: -18, sunward: ["#0a1033", "#0e163f", "#141e4e", "#1b275d", "#24316c", "#0b1130"], away: ["#0a1033", "#0c1339", "#101841", "#141e4b", "#192555", "#0b1130"] },
  { sun: -8, sunward: ["#16235f", "#2c2f7c", "#5b3f95", "#a84c92", "#ee6a5f", "#2b2a5e"], away: ["#141f57", "#1b2865", "#243273", "#2f3c80", "#3d478c", "#232a5c"] },
  { sun: -2, sunward: ["#2b4fa8", "#6a5fbb", "#d9699b", "#ff7d4f", "#ffb52e", "#6a4a86"], away: ["#2f57ad", "#5170bd", "#7f88cc", "#b69ccf", "#e6a9c0", "#5d5f96"] },
  { sun: 4, sunward: ["#2f7bd0", "#74a3e0", "#ffc2a1", "#ffb347", "#ffd23c", "#c98f8d"], away: ["#2f7bd0", "#5594dc", "#85b0e6", "#b6caee", "#f0cfd6", "#8fa3cc"] },
  { sun: 12, sunward: ["#2388d8", "#4fa5e6", "#86c4f0", "#bfe0f5", "#ffeebb", "#b9cfe2"], away: ["#2388d8", "#469fe2", "#74b8ec", "#a3d0f4", "#cfe7fa", "#a9c6e0"] },
  { sun: 25, sunward: ["#1f8ddd", "#45a3e6", "#72baee", "#a2d2f5", "#d0e9fb", "#b4cfe4"], away: ["#1f8ddd", "#45a3e6", "#72baee", "#a2d2f5", "#d0e9fb", "#b4cfe4"] },
];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => `#${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i]! - v) * t).toString(16).padStart(2, "0")).join("")}`;
/** Six colors for the sun's height, and how squarely this window faces it (0 to 1). */
function sky(sun: number, facing: number) {
  const i = Math.max(1, Math.min(SKY.length - 1, SKY.findIndex((s) => s.sun > sun) >>> 0));
  const [p, q] = [SKY[i - 1]!, SKY[i]!];
  const t = Math.max(0, Math.min(1, (sun - p.sun) / (q.sun - p.sun)));
  return p.sunward.map((_, k) => mix(mix(p.away[k]!, q.away[k]!, t), mix(p.sunward[k]!, q.sunward[k]!, t), facing));
}

/** `cloud` is how much of the sky is covered, 0 to 100. No moment means the shade is down. */
export function PlaneWindow({ side, moment, cloud = 0, className }: { side: Side; moment: Moment | null; cloud?: number; className?: string }) {
  const id = useId();
  const outline = "M75 6 C122 6 144 34 144 84 V126 C144 176 122 204 75 204 C28 204 6 176 6 126 V84 C6 34 28 6 75 6 Z";
  let view = <rect width="150" height="210" fill="#fff" />;
  if (moment) {
    // How far the sun is from straight out of this window
    const out = side === "right" ? 90 : 270;
    const off = ((moment.bearing - out + 540) % 360) - 180;
    // Leaning to the glass, you see most of the way forward and back.
    const REACH = 82;
    const seen = Math.abs(off) < REACH + 14;
    const c = sky(moment.altitude, seen ? 1 : 0);
    const horizon = 142;
    const x = 75 + (off / REACH) * 46;
    const y = horizon - 12 - moment.altitude * 4.2;
    const lit = seen && moment.altitude > -4;
    view = (
      <>
        {[0, 1, 2, 3, 4].map((i) => <rect key={i} y={i * (horizon / 5) - 0.5} width="150" height={horizon / 5 + 1} fill={c[i]} />)}
        {lit && <circle cx={x} cy={y} r="19" fill={moment.altitude < 9 ? "#fff3a6" : "#fffbe0"} />}
        {cloud > 45 && [0, 1, 2].map((i) => <rect key={i} x={[-20, 66, 14][i]} y={[38, 62, 90][i]} width={[100, 110, 70][i]! * (cloud / 100)} height="8" rx="4" fill={mix(c[i + 1]!, "#ffffff", 0.55)} />)}
        <rect y={horizon} width="150" height="80" fill={c[5]} />
        <path d={`M-4 ${horizon + 16} q14 -18 30 -4 q12 -20 32 -4 q16 -16 30 2 q18 -18 36 0 q16 -12 34 4 V220 H-4 Z`} fill={mix(c[5]!, moment.altitude > -4 ? "#ffffff" : c[4]!, moment.altitude > -4 ? 0.45 : 0.15)} />
      </>
    );
  }
  return (
    <svg viewBox="0 0 150 210" className={className} aria-hidden>
      <defs><clipPath id={id}><path d="M75 20 C112 20 130 42 130 84 V126 C130 168 112 190 75 190 C38 190 20 168 20 126 V84 C20 42 38 20 75 20 Z" /></clipPath></defs>
      <path d={outline} fill="#fff" stroke={LINE} strokeWidth="4" />
      <g clipPath={`url(#${id})`}>
        {view}
        {!moment && <path d="M20 176 H130 M66 164 H84" stroke={LINE} strokeWidth="4" strokeLinecap="round" />}
      </g>
      <path d="M75 20 C112 20 130 42 130 84 V126 C130 168 112 190 75 190 C38 190 20 168 20 126 V84 C20 42 38 20 75 20 Z" fill="none" stroke={LINE} strokeWidth="4" />
    </svg>
  );
}

/** The row from above, with you in it. */
export function Row({ side, className }: { side: Side | null; className?: string }) {
  const seat = (x: number, mine: boolean, letter: string) => (
    <g key={letter} transform={`translate(${x} 0)`}>
      <rect x="1" y="26" width="42" height="40" rx="9" fill={mine ? "#ffd21f" : "#fff"} stroke={LINE} strokeWidth="3.5" />
      <rect x="4" y="58" width="36" height="16" rx="7" fill={mine ? "#ffd21f" : "#fff"} stroke={LINE} strokeWidth="3.5" />
      {mine ? <circle cx="22" cy="42" r="12" fill={LINE} /> : <text x="22" y="50" textAnchor="middle" fontSize="16" fontWeight="700" fill={LINE}>{letter}</text>}
    </g>
  );
  return (
    <svg viewBox="0 0 330 80" className={className} aria-hidden>
      {["A", "B", "C"].map((l, i) => seat(2 + i * 46, side === "left" && i === 0, l))}
      {["D", "E", "F"].map((l, i) => seat(192 + i * 46, side === "right" && i === 2, l))}
      {side && (
        <g transform={side === "right" ? "translate(330 0) scale(-1 1)" : undefined}>
          <path d="M23 22 V4 M12 13 L23 1 L34 13" fill="none" stroke="#f0401e" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
}
