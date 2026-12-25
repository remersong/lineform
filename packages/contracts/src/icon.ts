import { z } from "zod";

// Designed app icons (ADR-030, v2): sleek and minimal. One mark (a Lucide glyph, a monogram, your own drawing, or a
// photo), one color, and a style that decides the composition. Stored on the app (not in a deployment), so changing
// an icon never needs a new version. Without one, shells draw the manifest's icon and color as a flat mark.

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colors are #rrggbb");

/**
 * flat: solid color, the mark in white, centered.
 * bleed: a two-tone gradient of the color, the mark oversized and thin, breaking out of the corner.
 * ink: near-black, the mark in the color with a soft glow.
 * tint: a pale wash of the color, the mark in the full color.
 */
export const ICON_STYLES = ["flat", "bleed", "ink", "tint"] as const;
export const ICON_WEIGHTS = ["thin", "regular", "bold"] as const;

export const IconSymbol = z.discriminatedUnion("kind", [
  /** A lucide icon by name. */
  z.object({ kind: z.literal("glyph"), name: z.string().regex(/^[a-z0-9-]{1,40}$/) }).strict(),
  /** One to three letters. */
  z.object({ kind: z.literal("letters"), text: z.string().min(1).max(3), font: z.enum(["sans", "serif", "rounded", "mono"]) }).strict(),
  /** Strokes drawn in the icon maker, as SVG path data in a 0–100 box (smoothed strokes are stored smooth). */
  z
    .object({
      kind: z.literal("drawing"),
      paths: z.array(z.string().max(4000).regex(/^[MLCQZmlcqz0-9.,\s-]*$/, "Drawing paths use M, L, C, Q and Z only")).min(1).max(40),
    })
    .strict(),
  /** An uploaded picture filling the icon (by its content hash; served from /v1/icons/<hash>). */
  z.object({ kind: z.literal("photo"), hash: z.string().regex(/^[0-9a-f]{64}$/) }).strict(),
]);
export type IconSymbol = z.infer<typeof IconSymbol>;

export const IconDesign = z
  .object({
    v: z.literal(2),
    style: z.enum(ICON_STYLES),
    symbol: IconSymbol,
    color: Hex,
    weight: z.enum(ICON_WEIGHTS).default("regular"),
    /** 0.3–1: how much of the icon the mark fills (bleed ignores it). */
    scale: z.number().min(0.3).max(1).default(0.5),
  })
  .strict();
export type IconDesign = z.infer<typeof IconDesign>;

/** The design a shell draws for an app that has none: a flat mark in the manifest color. Emoji become a monogram. */
export function defaultIconDesign(icon: string | null | undefined, color: string | null | undefined, name: string): IconDesign {
  const symbol: IconSymbol =
    icon && /^[a-z0-9-]{1,40}$/.test(icon) ? { kind: "glyph", name: icon } : { kind: "letters", text: name.trim().charAt(0).toUpperCase() || "?", font: "rounded" };
  return { v: 2, style: "flat", symbol, color: /^#[0-9a-fA-F]{6}$/.test(color ?? "") ? color! : "#64748b", weight: "regular", scale: 0.5 };
}

/** Lightens (amount > 0) or darkens (< 0) a #rrggbb color. */
export function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)));
  return `#${ch.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}
