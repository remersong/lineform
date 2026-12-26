import { z } from "zod";

// Designed app icons (ADR-030, v3): sleek and minimal, on the fixed Lineform tile. A mark (a Lucide glyph, letters,
// your own drawing, or a photo) with a layout, a background fill, and a faint pattern. Stored on the app (not in a
// deployment), so changing an icon never needs a new version. Without one, shells draw defaultIconDesign.

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colors are #rrggbb");

export const ICON_WEIGHTS = ["thin", "regular", "bold"] as const;
/** Faint geometry behind the mark, like the construction lines of a drawing. The tile's shape (rounded, bottom-right corner
 * cut) is fixed: it's what makes an icon a Lineform icon. */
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

/**
 * The background. solid and gradient are the color itself; dark is near-black with the color as the mark's glow;
 * light is a pale wash of the color with the mark in full color.
 */
export const IconFill = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("solid"), color: Hex }).strict(),
  /** angle in degrees, 0 = up (CSS): 90 left to right, 135 top-left to bottom-right, 180 top to bottom. */
  z.object({ kind: z.literal("gradient"), from: Hex, to: Hex, angle: z.number().min(0).max(360) }).strict(),
  z.object({ kind: z.literal("dark"), color: Hex }).strict(),
  z.object({ kind: z.literal("light"), color: Hex }).strict(),
]);
export type IconFill = z.infer<typeof IconFill>;

export const IconDesign = z
  .object({
    v: z.literal(3),
    mark: IconSymbol,
    /** center: the mark in the middle at `size`. bleed: oversized and thin, breaking out of the bottom-right corner. */
    layout: z.enum(["center", "bleed"]).default("center"),
    /** 0.3–0.8: how much of the icon a centered mark fills. */
    size: z.number().min(0.3).max(0.8).default(0.5),
    weight: z.enum(ICON_WEIGHTS).default("regular"),
    /** The mark's color; when absent, one that reads on the background. */
    markColor: Hex.optional(),
    fill: IconFill,
    pattern: z.enum(ICON_PATTERNS).default("grid"),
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
    v: 3,
    mark: { kind: "letters", text: name.trim().charAt(0).toUpperCase() || "?", font: "geist" },
    layout: "center",
    size: 0.5,
    weight: "regular",
    fill: { kind: "solid", color: DEFAULT_ICON_COLORS[h % DEFAULT_ICON_COLORS.length]! },
    pattern: "grid",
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
