// Designed app icons on the web (ADR-030 v3): the same drawing as the iPhone hub's IconView (apps/ios Icons.swift),
// as SVG. The tile's shape is fixed (rounded, bottom-right corner cut); the design gives the fill, a faint pattern and
// the mark (a Lucide glyph, letters, or a drawing).
import { defaultIconDesign, luminance, shade, type IconDesign } from "@lineform/contracts";
import { useEffect, useId, useState } from "react";

type IconApp = { id: string; name: string; iconDesign?: unknown };

/** The app's design, or its default (first letter on a color picked from its id). Stored v2 designs are converted. */
export function designOf(app: IconApp): IconDesign {
  const d = app.iconDesign as Record<string, unknown> | null | undefined;
  if (d && d.v === 3) return d as unknown as IconDesign;
  if (d && d.v === 2 && typeof d.color === "string") {
    const color = d.color;
    const base = { mark: d.symbol as IconDesign["mark"], size: Math.min(0.8, (d.scale as number) ?? 0.5), weight: (d.weight as IconDesign["weight"]) ?? "regular", markColor: d.markColor as string | undefined, pattern: (d.pattern as IconDesign["pattern"]) ?? "grid" };
    const fill: IconDesign["fill"] =
      d.style === "bleed" ? { kind: "gradient", from: shade(color, 0.28), to: color, angle: 150 } : d.style === "ink" ? { kind: "dark", color } : d.style === "tint" ? { kind: "light", color } : { kind: "solid", color };
    return { v: 3, layout: d.style === "bleed" ? "bleed" : "center", fill, ...base };
  }
  return defaultIconDesign(app.id, app.name);
}

/** The tile's outline in a box of side s. */
export function tilePath(s: number) {
  const r = s * 0.27;
  const c = s * 0.21;
  return `M${r} 0 H${s - r} A${r} ${r} 0 0 1 ${s} ${r} V${s - c} L${s - c} ${s} H${r} A${r} ${r} 0 0 1 0 ${s - r} V${r} A${r} ${r} 0 0 1 ${r} 0 Z`;
}

const mainColor = (f: IconDesign["fill"]) => (f.kind === "gradient" ? f.to : f.color);
/** The app's color, from its icon (what the shell's sheets use as the app's accent). */
export const appColor = (app: IconApp) => mainColor(designOf(app).fill);
const lightBackground = (f: IconDesign["fill"]) =>
  f.kind === "solid" ? luminance(f.color) > 0.5 : f.kind === "gradient" ? (luminance(f.from) + luminance(f.to)) / 2 > 0.5 : f.kind === "light";

function markColor(d: IconDesign) {
  if (d.markColor) return d.markColor;
  if (d.fill.kind === "dark") return shade(d.fill.color, 0.35);
  if (d.fill.kind === "light") return d.fill.color;
  return lightBackground(d.fill) ? "#17171c" : "#ffffff";
}

function patternColor(d: IconDesign) {
  if (d.fill.kind === "dark") return "rgba(255,255,255,0.08)";
  if (d.fill.kind === "light") return `color-mix(in srgb, ${d.fill.color} 18%, transparent)`;
  return lightBackground(d.fill) ? "rgba(0,0,0,0.13)" : "rgba(255,255,255,0.13)";
}

const FONTS: Record<string, string> = {
  system: "-apple-system, system-ui, sans-serif",
  geist: "Geist, sans-serif",
  "geist-mono": "'Geist Mono', monospace",
  sora: "Sora, sans-serif",
  "instrument-serif": "'Instrument Serif', serif",
  bricolage: "'Bricolage Grotesque', sans-serif",
  unbounded: "Unbounded, sans-serif",
  fraunces: "Fraunces, serif",
  syne: "Syne, sans-serif",
};

// Lucide path data (packages/glyphs), loaded once, the first time an icon needs a glyph.
let glyphs: Record<string, string[]> | null = null;
let loading: Promise<Record<string, string[]>> | null = null;
function useGlyph(name: string | null) {
  const [, setReady] = useState(0);
  useEffect(() => {
    if (!name || glyphs) return;
    loading ??= fetch("/hub/glyphs.json").then((r) => r.json()).then((g: Record<string, string[]> | { glyphs: Record<string, string[]> }) => (glyphs = "glyphs" in g ? (g.glyphs as Record<string, string[]>) : g));
    let live = true;
    loading.then(() => live && setReady((n) => n + 1), () => {});
    return () => {
      live = false;
    };
  }, [name]);
  return name && glyphs ? (glyphs[name] ?? null) : null;
}

/** An app's icon: its design on the Lineform tile. */
export function AppIcon({ app, size = 64, shadow = false }: { app: IconApp; size?: number; shadow?: boolean }) {
  return <DesignIcon design={designOf(app)} size={size} shadow={shadow} />;
}

/** `markOnly`: just the mark, no tile (for big pictures of an app that already shows its icon elsewhere). */
export function DesignIcon({ design: d, size: s, shadow = false, markOnly = false }: { design: IconDesign; size: number; shadow?: boolean; markOnly?: boolean }) {
  const id = useId().replace(/:/g, "");
  const glyph = useGlyph(d.mark.kind === "glyph" ? d.mark.name : null);
  const tile = tilePath(s);
  const mc = markColor(d);
  const weight = d.weight === "thin" ? 1.35 : d.weight === "bold" ? 2.6 : 2;
  const stroke = d.layout === "bleed" ? Math.max(1.1, weight * 0.72) : weight;
  const box = d.layout === "bleed" ? s * 1.13 : s * d.size;
  const bx = d.layout === "bleed" ? (s - box) / 2 + s * 0.21 : (s - box) / 2;
  const by = d.layout === "bleed" ? (s - box) / 2 + s * 0.19 : (s - box) / 2;
  const f = d.fill;
  const angle = f.kind === "gradient" ? (f.angle * Math.PI) / 180 : 0;
  const dx = Math.sin(angle) / 2;
  const dy = -Math.cos(angle) / 2;
  const fillRef =
    f.kind === "solid" ? f.color : f.kind === "light" ? shade(f.color, 0.9) : `url(#f${id})`;
  const line = Math.max(0.5, s / 96);
  const pc = patternColor(d);

  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} aria-hidden style={{ display: "block", flexShrink: 0, filter: shadow ? "drop-shadow(0 6px 10px rgba(0,0,0,0.18))" : undefined, overflow: "visible" }}>
      <defs>
        <clipPath id={`c${id}`}>
          <path d={tile} />
        </clipPath>
        {f.kind === "gradient" && (
          <linearGradient id={`f${id}`} x1={0.5 - dx} y1={0.5 - dy} x2={0.5 + dx} y2={0.5 + dy}>
            <stop offset="0" stopColor={f.from} />
            <stop offset="1" stopColor={f.to} />
          </linearGradient>
        )}
        {f.kind === "dark" && (
          <radialGradient id={`f${id}`} cx="0.3" cy="0.2" r="1.1">
            <stop offset="0" stopColor="#2a2b30" />
            <stop offset="1" stopColor="#121318" />
          </radialGradient>
        )}
      </defs>
      {!markOnly && <path d={tile} fill={fillRef} />}
      <g clipPath={markOnly ? undefined : `url(#c${id})`}>
        <g stroke={pc} strokeWidth={line} fill="none" opacity={markOnly ? 0 : 1}>
          {d.pattern === "grid" && (
            <>
              <line x1={0} y1={s * 0.25} x2={s} y2={s * 0.25} />
              <line x1={0} y1={s * 0.75} x2={s} y2={s * 0.75} />
              <line x1={s * 0.25} y1={0} x2={s * 0.25} y2={s} />
              <line x1={s * 0.75} y1={0} x2={s * 0.75} y2={s} />
              <line x1={0} y1={0} x2={s} y2={s} />
            </>
          )}
          {d.pattern === "circle" && <circle cx={s / 2} cy={s / 2} r={s * 0.33} />}
          {d.pattern === "compass" && <path d={`M${s - s * 0.68} ${s} A${s * 0.68} ${s * 0.68} 0 0 1 ${s} ${s - s * 0.68}`} />}
          {d.pattern === "vesica" && (
            <>
              <circle cx={s * 0.4} cy={s * 0.5} r={s * 0.2} />
              <circle cx={s * 0.6} cy={s * 0.5} r={s * 0.2} />
            </>
          )}
        </g>
        {d.pattern === "compass" && !markOnly && <circle cx={s * 0.9} cy={s * 0.9} r={s * 0.022} fill={pc} />}
        <g opacity={d.layout === "bleed" ? 0.92 : 1} style={f.kind === "dark" ? { filter: `drop-shadow(0 0 ${s * 0.08}px ${mainColor(f)})` } : undefined}>
          {d.mark.kind === "glyph" && glyph && (
            <g transform={`translate(${bx} ${by}) scale(${box / 24})`} fill="none" stroke={mc} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
              {glyph.map((p, i) => (
                <path key={i} d={p} />
              ))}
            </g>
          )}
          {d.mark.kind === "letters" && (
            <text
              x={bx + box / 2}
              y={by + box / 2}
              dominantBaseline="central"
              textAnchor="middle"
              fill={mc}
              style={{ fontFamily: FONTS[d.mark.font] ?? FONTS.system, fontSize: box * (d.mark.text.length > 1 ? 0.6 : 0.86), fontWeight: d.weight === "thin" ? 300 : d.weight === "bold" ? 800 : 600 }}
            >
              {d.mark.text}
            </text>
          )}
          {d.mark.kind === "drawing" && (
            <g transform={`translate(${bx} ${by}) scale(${box / 100})`} fill="none" stroke={mc} strokeWidth={stroke * 2.6} strokeLinecap="round" strokeLinejoin="round">
              {d.mark.paths.map((p, i) => (
                <path key={i} d={p} />
              ))}
            </g>
          )}
          {d.mark.kind === "photo" && <image href={`/v1/icons/${d.mark.hash}`} x={0} y={0} width={s} height={s} preserveAspectRatio="xMidYMid slice" />}
        </g>
      </g>
      {f.kind === "light" && !markOnly && <path d={tile} fill="none" stroke={`color-mix(in srgb, ${f.color} 18%, transparent)`} strokeWidth={Math.max(0.5, s * 0.01)} />}
    </svg>
  );
}
