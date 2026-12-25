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
/** Faint geometry behind the mark, like a figure in Euclid's Elements. The tile's shape (rounded, bottom-right corner
 * cut) is fixed: it's what makes an icon a Euclid icon. */
export const ICON_PATTERNS = ["grid", "circle", "compass", "vesica", "none"] as const;
/** Typefaces for letters, bundled by the shells (SIL OFL). "system" is the platform's own. */
export const ICON_FONTS = ["system", "geist", "geist-mono", "sora", "instrument-serif", "bricolage", "unbounded", "fraunces", "syne"] as const;

export const IconSymbol = z.discriminatedUnion("kind", [
  /** A lucide icon by name. */
  z.object({ kind: z.literal("glyph"), name: z.string().regex(/^[a-z0-9-]{1,40}$/) }).strict(),
  /** One to three letters. */
  z.object({ kind: z.literal("letters"), text: z.string().min(1).max(3), font: z.enum(ICON_FONTS) }).strict(),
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
    /** The mark's color; when absent, the style picks one that reads on the background. */
    markColor: Hex.optional(),
    pattern: z.enum(ICON_PATTERNS).default("grid"),
    weight: z.enum(ICON_WEIGHTS).default("regular"),
    /** 0.3–1: how much of the icon the mark fills (bleed ignores it). */
    scale: z.number().min(0.3).max(1).default(0.5),
  })
  .strict();
export type IconDesign = z.infer<typeof IconDesign>;

/** Colors that look good as a default icon. Light ones get a dark mark. */
export const DEFAULT_ICON_COLORS = ["#3d5afe", "#0ea5e9", "#14b8a6", "#1f9e74", "#84cc16", "#f5c542", "#f97316", "#f43f5e", "#ec4899", "#7c3aed", "#475569", "#a7f3d0"] as const;

/**
 * The design a shell draws for an app that has none: the app's first letter on a color picked from DEFAULT_ICON_COLORS
 * by its id (so it's the same everywhere), with the grid. Shells must compute the same thing (see apps/ios Icons.swift).
 */
export function defaultIconDesign(appId: string, name: string): IconDesign {
  let h = 0;
  for (const ch of appId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return {
    v: 2,
    style: "flat",
    symbol: { kind: "letters", text: name.trim().charAt(0).toUpperCase() || "?", font: "geist" },
    color: DEFAULT_ICON_COLORS[h % DEFAULT_ICON_COLORS.length]!,
    pattern: "grid",
    weight: "regular",
    scale: 0.5,
  };
}

/** Relative luminance (0 dark … 1 light), to pick a mark color that reads on a background. */
export function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Lightens (amount > 0) or darkens (< 0) a #rrggbb color. */
export function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)));
  return `#${ch.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}
