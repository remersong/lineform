// The route on the earth, in line. Night is hatched. Drag anywhere to move the plane.
import { geoCircle, geoGraticule10, geoOrthographic, geoPath } from "d3-geo";
import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import atlas from "world-atlas/land-110m.json";
import { along, apart, sunOver, type Airport, type Moment } from "./sun";
import { LINE } from "./Window";

const topology = atlas as unknown as Topology<{ land: GeometryCollection }>;
export const LAND = feature(topology, topology.objects.land);
const [W, H] = [390, 300];

export function Globe({ from, to, moment, ms, onMove, label }: { from: Airport; to: Airport; moment: Moment; ms: number; onMove: (t: number) => void; label: string }) {
  const box = useRef<SVGSVGElement>(null);
  const still = useMemo(() => {
    const mid = along(from, to, 0.5);
    const reach = Math.sin(((Math.min(170, apart(from, to)) / 2) * Math.PI) / 180);
    const projection = geoOrthographic().rotate([-mid.lon, -mid.lat]).translate([W / 2, H / 2]).scale(Math.max(150, Math.min(620, (W * 0.35) / reach))).clipAngle(90).precision(0.4);
    const path = geoPath(projection);
    const spots = Array.from({ length: 121 }, (_, i) => {
      const p = along(from, to, i / 120);
      return projection([p.lon, p.lat])!;
    });
    return { projection, path, spots, sea: path({ type: "Sphere" })!, land: path(LAND)!, lines: path(geoGraticule10())!, route: `M${spots.map((s) => s.map((n) => n.toFixed(1)).join(" ")).join("L")}` };
  }, [from, to]);
  const sun = sunOver(ms);
  const night = still.path(geoCircle().center([sun.lon + 180, -sun.lat]).radius(90)()) ?? "";
  const [x, y] = still.projection([moment.at.lon, moment.at.lat])!;
  const i = Math.min(119, Math.round(moment.t * 120));
  const [p, q] = [still.spots[Math.max(0, i - 1)]!, still.spots[i + 1]!];
  const angle = (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI + 90;

  function follow(e: PointerEvent) {
    if (e.type === "pointermove" && !e.buttons) return;
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(box.current!.getScreenCTM()!.inverse());
    let best = 0;
    let least = Infinity;
    still.spots.forEach((s, k) => {
      const d = (s[0] - at.x) ** 2 + (s[1] - at.y) ** 2;
      if (d < least) [least, best] = [d, k];
    });
    onMove(best / 120);
  }
  const key = (e: KeyboardEvent) => {
    const by = { ArrowRight: 0.02, ArrowUp: 0.02, ArrowLeft: -0.02, ArrowDown: -0.02 }[e.key];
    if (by) (e.preventDefault(), onMove(Math.max(0, Math.min(1, moment.t + by))));
  };
  const name = (a: Airport, s: [number, number], other: [number, number]) => (
    <g>
      <circle cx={s[0]} cy={s[1]} r="5.5" fill="#fff" stroke={LINE} strokeWidth="3.5" />
      <text x={Math.max(26, Math.min(W - 26, s[0]))} y={s[1] + (s[1] > other[1] ? 36 : -20)} textAnchor="middle" fontSize="18" fontWeight="700" fill={LINE} stroke="#fff" strokeWidth="6" paintOrder="stroke" strokeLinejoin="round">{a.code}</text>
    </g>
  );
  const [a, b] = [still.spots[0]!, still.spots[120]!];
  return (
    <svg ref={box} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className="size-full touch-none outline-none" role="slider" tabIndex={0} aria-label="Where the plane is" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(moment.t * 100)} aria-valuetext={label} onKeyDown={key} onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), follow(e))} onPointerMove={follow}>
      <defs>
        <pattern id="night" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke={LINE} strokeWidth="3" /></pattern>
      </defs>
      <path d={still.sea} fill="#bfe3f2" />
      <path d={still.lines} fill="none" stroke="#fff" strokeWidth="1" />
      <path d={still.land} fill="#fff" stroke={LINE} strokeWidth="2" strokeLinejoin="round" />
      <path d={night} fill="url(#night)" opacity="0.32" />
      <path d={still.sea} fill="none" stroke={LINE} strokeWidth="3.5" />
      <path d={still.route} fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" />
      <path d={still.route} fill="none" stroke="#f0401e" strokeWidth="4.5" strokeLinecap="round" />
      {name(from, a, b)}
      {name(to, b, a)}
      <g transform={`translate(${x} ${y}) rotate(${angle})`}>
        <path d="M0 -25 C4 -25 5.500 -18 5.500 -11 L25 5 V11 L5.500 5 L4 17 L10 23 V26 L0 23 L-10 26 V23 L-4 17 L-5.500 5 L-25 11 V5 L-5.500 -11 C-5.500 -18 -4 -25 0 -25 Z" fill="#ffd21f" stroke={LINE} strokeWidth="3" strokeLinejoin="round" />
      </g>
    </svg>
  );
}

/** The same earth, before there's a flight on it. */
export function Earth() {
  const path = useMemo(() => geoPath(geoOrthographic().rotate([50, -32]).translate([W / 2, 210]).scale(190).clipAngle(90)), []);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMin slice" className="size-full" aria-hidden>
      <path d={path({ type: "Sphere" })!} fill="#bfe3f2" stroke={LINE} strokeWidth="3.5" />
      <path d={path(geoGraticule10())!} fill="none" stroke="#fff" />
      <path d={path(LAND)!} fill="#fff" stroke={LINE} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}
