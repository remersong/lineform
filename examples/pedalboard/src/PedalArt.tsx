// A pedal, drawn like the thing on the floor: cast box, lacquer, knobs with weight, a chrome footswitch. Units are millimetres.
import type { SVGProps } from "react";
import { angle, BOX, inkFor, LETTERS, valueOf, type ArtId, type Control, type KnobId, type Pedal, type Setting } from "./pedals";

/** Metals and shadows shared by every pedal. Put one on the page. */
export function Metals() {
  const stops = (list: [number, string, number?][]) => list.map(([at, c, o]) => <stop key={at} offset={at} stopColor={c} stopOpacity={o} />);
  return (
    <svg width="0" height="0" className="absolute" aria-hidden>
      <defs>
        <linearGradient id="pb-box" x1="0" y1="0" x2="1" y2="1">{stops([[0, "#fff", 0.3], [0.35, "#fff", 0.05], [0.7, "#000", 0.03], [1, "#000", 0.2]])}</linearGradient>
        <linearGradient id="pb-edge" x1="0" y1="0" x2="0" y2="1">{stops([[0, "#fff", 0.75], [0.25, "#fff", 0.12], [0.8, "#000", 0.12], [1, "#000", 0.45]])}</linearGradient>
        <radialGradient id="pb-shade">{stops([[0, "#000", 0.6], [0.68, "#000", 0.42], [1, "#000", 0]])}</radialGradient>
        <radialGradient id="pb-chrome" cx="0.36" cy="0.3" r="0.8">{stops([[0, "#fff"], [0.28, "#dfe4e8"], [0.55, "#8d959c"], [0.78, "#d5dade"], [1, "#5e666d"]])}</radialGradient>
        <linearGradient id="pb-nut" x1="0" y1="0" x2="1" y2="1">{stops([[0, "#f3f5f6"], [0.5, "#9aa2a8"], [1, "#6a7278"]])}</linearGradient>
        <linearGradient id="pb-black" x1="0" y1="0" x2="1" y2="1">{stops([[0, "#55595e"], [0.45, "#26282b"], [1, "#0c0d0e"]])}</linearGradient>
        <linearGradient id="pb-cream" x1="0" y1="0" x2="1" y2="1">{stops([[0, "#fffbea"], [0.55, "#eadfbd"], [1, "#b9ab82"]])}</linearGradient>
        <linearGradient id="pb-metal" x1="0" y1="0" x2="1" y2="1">{stops([[0, "#fafbfc"], [0.3, "#b4bbc1"], [0.5, "#eef1f3"], [0.75, "#99a1a8"], [1, "#c9cfd3"]])}</linearGradient>
        <pattern id="pb-brushed" width="40" height="3" patternUnits="userSpaceOnUse">{[0.2, 0.9, 1.4, 2.1, 2.7].map((y, i) => <line key={y} x1={0} x2={40} y1={y} y2={y} stroke={i % 2 ? "#fff" : "#000"} strokeOpacity={0.09 + (i % 3) * 0.04} strokeWidth="0.22" />)}</pattern>
        <pattern id="pb-sparkle" width="13" height="11" patternUnits="userSpaceOnUse">{Array.from({ length: 46 }, (_, i) => <circle key={i} cx={(i * 7.31) % 13} cy={(i * 4.77) % 11} r={0.12 + (i % 4) * 0.06} fill={i % 5 ? "#fff" : "#000"} opacity={0.25 + (i % 3) * 0.22} />)}</pattern>
      </defs>
    </svg>
  );
}

/** The printed picture, in the pedal's ink. Drawn for the lower part of the dials, where most pedals have room. */
export function Printed({ id, w, h, ink }: { id: ArtId; w: number; h: number; ink: string }) {
  const line = { fill: "none", stroke: ink, strokeWidth: 1.5 };
  const mid = h - 52;
  switch (id) {
    case "stripes": return <g fill={ink}>{[0, 1, 2].map((i) => <path key={i} d={`M${w * 0.5 + i * 9} 0 h5 L${i * 9 + 5} ${h} h-5 Z`} opacity={0.9 - i * 0.25} />)}</g>;
    case "sun": return <g fill={ink}>{Array.from({ length: 18 }, (_, i) => <path key={i} d={`M${w / 2} ${mid} L${w / 2 - 4} -90 h8 Z`} transform={`rotate(${i * 20} ${w / 2} ${mid})`} opacity="0.3" />)}</g>;
    case "wave": return <g {...line}>{[0, 1, 2, 3].map((i) => <path key={i} d={`M-4 ${mid - 10 + i * 5} q${w / 8} -12 ${w / 4} 0 t${w / 4} 0 t${w / 4} 0 t${w / 4} 0 t${w / 4} 0`} opacity={0.9 - i * 0.18} />)}</g>;
    case "square": return <path {...line} strokeWidth="2.6" d={`M-2 ${mid + 8} H${w * 0.15} V${mid - 10} H${w * 0.38} V${mid + 8} H${w * 0.62} V${mid - 10} H${w * 0.85} V${mid + 8} H${w + 2}`} />;
    case "rings": return <g {...line}>{[8, 14, 20, 26, 32, 38, 44].map((r) => <circle key={r} cx={w / 2} cy={mid} r={r} opacity={1 - r / 60} />)}</g>;
    case "rooms": return <g {...line}>{[0, 1, 2, 3, 4].map((i) => <rect key={i} x={4 + i * w * 0.08} y={4 + i * h * 0.07} width={w - 8 - i * w * 0.16} height={h - 46 - i * h * 0.095} />)}</g>;
    case "peaks": return <g fill={ink}><path d={`M0 ${h - 40} L${w * 0.28} ${mid - 14} L${w * 0.5} ${h - 46} L${w * 0.72} ${mid - 22} L${w} ${h - 40} Z`} opacity="0.35" /><path d={`M0 ${h - 40} L${w * 0.45} ${mid} L${w * 0.66} ${h - 47} L${w * 0.85} ${mid - 3} L${w} ${h - 46} V${h - 40} Z`} opacity="0.8" /></g>;
    case "bolt": return <path fill={ink} opacity="0.9" d={`M${w / 2 + 7} 4 L${w / 2 - 15} ${mid + 2} H${w / 2 - 2} L${w / 2 - 8} ${h - 42} L${w / 2 + 16} ${mid - 10} H${w / 2 + 3} Z`} />;
    case "checks": return <g fill={ink}>{Array.from({ length: Math.ceil(w / 6) * 2 }, (_, i) => (i + Math.floor(i / Math.ceil(w / 6))) % 2 ? null : <rect key={i} x={(i % Math.ceil(w / 6)) * 6} y={h - 53 + Math.floor(i / Math.ceil(w / 6)) * 6} width="6" height="6" />)}</g>;
    default: return null;
  }
}

function Knob({ d, style, v }: { d: number; style: KnobId; v: number }) {
  const r = d / 2;
  const body = `url(#pb-${style === "pointer" ? "cream" : style})`;
  const mark = style === "cream" ? "#1b1b1b" : style === "metal" ? "#15171a" : "#fff";
  return (
    <>
      <ellipse cx={r * 0.16} cy={r * 0.34} rx={r * 1.28} ry={r * 1.26} fill="url(#pb-shade)" />
      <g className="turn" style={{ transform: `rotate(${angle(v)}deg)` }}>
        {style === "pointer" ? (
          <path d={`M0 ${-r * 1.18} C${r * 0.24} ${-r * 0.95} ${r * 0.34} ${-r * 0.7} ${r * 0.72} ${-r * 0.42} A${r * 0.84} ${r * 0.84} 0 1 1 ${-r * 0.72} ${-r * 0.42} C${-r * 0.34} ${-r * 0.7} ${-r * 0.24} ${-r * 0.95} 0 ${-r * 1.18} Z`} fill="#d9cfae" stroke="#8d8263" strokeWidth="0.35" />
        ) : (
          <>
            <circle r={r} fill={style === "metal" ? "#7d858b" : style === "cream" ? "#c5b88f" : "#0b0c0d"} />
            {Array.from({ length: 30 }, (_, i) => <line key={i} y1={-r} y2={-r * 0.84} stroke={style === "black" ? "#5a5e63" : "#fff"} strokeOpacity={style === "black" ? 0.8 : 0.5} strokeWidth={r * 0.06} transform={`rotate(${i * 12})`} />)}
          </>
        )}
      </g>
      {/* The top doesn't turn, so the light on it stays put. */}
      <circle r={style === "pointer" ? r * 0.56 : r * 0.8} fill={body} />
      <circle r={style === "pointer" ? r * 0.56 : r * 0.8} fill="none" stroke="#fff" strokeOpacity="0.28" strokeWidth={r * 0.045} />
      <g className="turn" style={{ transform: `rotate(${angle(v)}deg)` }}>
        <line y1={-r * (style === "pointer" ? 1 : 0.94)} y2={style === "pointer" ? -r * 0.3 : -r * 0.26} stroke={style === "pointer" ? "#1b1b1b" : mark} strokeWidth={r * 0.17} strokeLinecap="round" />
      </g>
    </>
  );
}
function Switch({ v, count }: { v: number; count: number }) {
  // Up is the first position. The lever leans, and gets shorter when it points at you.
  const lean = count === 3 ? [-1, 0, 1][v]! : [-1, 1][v]!;
  return (
    <>
      <ellipse cx="0.8" cy="1.4" rx="6" ry="6" fill="url(#pb-shade)" />
      <path d="M0 -4.4 L3.8 -2.2 V2.2 L0 4.4 L-3.8 2.2 V-2.2 Z" fill="url(#pb-nut)" stroke="#4d545a" strokeWidth="0.25" />
      <circle r="2.5" fill="#3c4146" />
      <line y2={lean * 4.4} stroke="#c3c9cd" strokeWidth="2.3" strokeLinecap="round" />
      <circle cy={lean * 5.4} r="2.1" fill="url(#pb-chrome)" stroke="#4d545a" strokeWidth="0.2" />
    </>
  );
}

const radius = (c: Control) => (c.kind === "knob" ? (c.d ?? 16) / 2 : 7);
/** `bind` makes the dials touchable; `step` the footswitch. Without them it's a picture. */
export function PedalArt({ pedal: p, setting, bind, step, chosen, className, style }: { pedal: Pedal; setting: Setting; bind?: (c: Control) => SVGProps<SVGGElement>; step?: () => void; chosen?: string | null; className?: string; style?: React.CSSProperties }) {
  const { w, h } = BOX[p.size];
  const face = LETTERS[p.lettering];
  const name = p.name || "Name";
  const size = Math.min(p.size === "mini" ? 9 : 12.5, (w - 9) / (Math.max(3, name.length) * face.wide));
  const clip = `pb-clip-${p.size}`;
  // Words printed over a picture need a patch of paint behind them.
  const patch = p.art === "none" ? undefined : { stroke: p.paint, strokeWidth: 1.6, paintOrder: "stroke" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox={`-4 -3 ${w + 8} ${h + 9}`} className={className} style={style} role={bind ? "group" : "img"} aria-label={`${p.name || "Pedal"}, ${setting.on ? "on" : "off"}`}>
      <defs><clipPath id={clip}><rect width={w} height={h} rx="4.5" /></clipPath></defs>
      <rect x="1.4" y="3.2" width={w} height={h} rx="5" fill="#000" opacity="0.32" />
      <rect x="0.4" y="1.4" width={w} height={h} rx="5" fill="#000" opacity="0.35" />
      {[-3.2, w - 0.4].map((x) => <rect key={x} x={x} y={h * 0.3} width="3.6" height="9" rx="0.8" fill="url(#pb-nut)" />)}
      <g clipPath={`url(#${clip})`}>
        <rect width={w} height={h} fill={p.paint} />
        {p.finish !== "gloss" && <rect width={w} height={h} fill={`url(#pb-${p.finish})`} />}
        <Printed id={p.art} w={w} h={h} ink={p.ink} />
        <rect width={w} height={h} fill="url(#pb-box)" />
      </g>
      <rect x="0.45" y="0.45" width={w - 0.9} height={h - 0.9} rx="4.2" fill="none" stroke="url(#pb-edge)" strokeWidth="0.9" />
      <text x={w / 2} y={h - 33} textAnchor="middle" fontSize={size} fontWeight={face.weight} fill={p.ink} opacity={p.name ? 1 : 0.4} style={{ fontFamily: `"${face.font}"` }} {...patch} strokeWidth={p.art === "none" ? undefined : 2.4}>{name}</text>
      <circle cx={w / 2} cy={h - 26} r="2.6" fill="url(#pb-nut)" />
      {setting.on && <circle cx={w / 2} cy={h - 26} r="7" fill={p.light} opacity="0.28" />}
      <circle cx={w / 2} cy={h - 26} r="1.75" fill={setting.on ? p.light : "#3b2a2a"} />
      <circle cx={w / 2 - 0.5} cy={h - 26.6} r="0.5" fill="#fff" opacity={setting.on ? 0.95 : 0.35} />
      <g transform={`translate(${w / 2} ${h - 12.5})`} {...(step && { onClick: step, role: "switch", tabIndex: 0, "aria-checked": setting.on, "aria-label": "Footswitch", className: "foot", onKeyDown: (e: React.KeyboardEvent) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), step()) })}>
        <ellipse cx="0.8" cy="2" rx="10.5" ry="10" fill="url(#pb-shade)" />
        <path d="M0 -8 L6.9 -4 V4 L0 8 L-6.9 4 V-4 Z" fill="url(#pb-nut)" stroke="#5b6369" strokeWidth="0.3" />
        <circle r="5.6" fill="url(#pb-chrome)" stroke="#59616a" strokeWidth="0.35" />
        <circle r="3.7" fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="0.3" />
        {step && <rect x={-w / 2} y="-9.5" width={w} height="21" fill="transparent" />}
      </g>
      {p.controls.map((c) => {
        const r = radius(c);
        const v = valueOf(setting, c);
        return (
          <g key={c.id} transform={`translate(${c.x} ${c.y})`} {...bind?.(c)}>
            {c.kind === "knob" && Array.from({ length: 11 }, (_, i) => <line key={i} y1={-r - 2.4} y2={-r - 1.1} stroke={p.ink} strokeWidth="0.5" strokeLinecap="round" transform={`rotate(${angle(i)})`} {...(patch && { style: { stroke: p.ink } })} />)}
            {c.kind === "knob" ? <Knob d={c.d ?? 16} style={p.knobs} v={v} /> : <Switch v={v} count={c.stops?.length ?? 2} />}
            <text y={r + 6.4} textAnchor="middle" fontSize="4.3" fontWeight="600" fill={p.ink} style={{ fontFamily: '"Barlow Semi"' }} {...patch}>{c.label}</text>
            {chosen === c.id && <circle r={r + 4.2} fill="none" stroke={inkFor(p.paint)} strokeWidth="1" strokeDasharray="2.6 1.7" />}
            {bind && <circle r={Math.max(r + 4, 11)} fill="transparent" />}
          </g>
        );
      })}
    </svg>
  );
}
