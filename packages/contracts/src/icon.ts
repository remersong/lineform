import { z } from "zod";

// Designed app icons (ADR-030): what the icon maker produces and every shell draws. Stored on the app (not in a
// deployment), so changing an icon never needs a new version. Without one, shells draw the manifest's icon and color.

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colors are #rrggbb");
const Unit = z.number().min(0).max(1);

export const ICON_FINISHES = ["gloss", "matte", "rubber", "metal", "sticker"] as const;
export const ICON_BACKGROUNDS = ["solid", "linear", "radial", "angular", "mesh"] as const;

export const IconSymbol = z.discriminatedUnion("kind", [
  /** A lucide icon by name. */
  z.object({ kind: z.literal("glyph"), name: z.string().regex(/^[a-z0-9-]{1,40}$/), color: Hex }).strict(),
  z.object({ kind: z.literal("emoji"), text: z.string().min(1).max(16) }).strict(),
  /** One to three letters set in a typeface. */
  z.object({ kind: z.literal("letters"), text: z.string().min(1).max(3), color: Hex, font: z.enum(["sans", "serif", "rounded", "mono"]) }).strict(),
  /** Strokes drawn in the icon maker, as SVG path data in a 0–100 box. Smoothed strokes are stored already smooth. */
  z
    .object({
      kind: z.literal("drawing"),
      color: Hex,
      width: z.number().min(1).max(16),
      paths: z.array(z.string().max(4000).regex(/^[MLCQZmlcqz0-9.,\s-]*$/, "Drawing paths use M, L, C, Q and Z only")).min(1).max(40),
    })
    .strict(),
  /** An uploaded picture filling the icon (by its content hash; served from /v1/icons/<hash>). */
  z.object({ kind: z.literal("photo"), hash: z.string().regex(/^[0-9a-f]{64}$/) }).strict(),
]);
export type IconSymbol = z.infer<typeof IconSymbol>;

export const IconBackground = z
  .object({
    kind: z.enum(ICON_BACKGROUNDS),
    /** Solid uses the first stop; mesh places up to four stops at its corners and center. */
    stops: z.array(z.object({ color: Hex, at: Unit }).strict()).min(1).max(5),
    /** Linear and angular: degrees, 0 = up. */
    angle: z.number().min(0).max(360).default(160),
    /** Radial and angular: the center, 0–1 across and down. */
    center: z.object({ x: Unit, y: Unit }).strict().default({ x: 0.3, y: 0.2 }),
    grain: Unit.default(0),
  })
  .strict();
export type IconBackground = z.infer<typeof IconBackground>;

export const IconDesign = z
  .object({
    v: z.literal(1),
    symbol: IconSymbol,
    background: IconBackground,
    finish: z.enum(ICON_FINISHES),
    /** 0.5–1: how much of the icon the symbol fills. */
    scale: z.number().min(0.3).max(1).default(0.55),
  })
  .strict();
export type IconDesign = z.infer<typeof IconDesign>;

/** The design a shell draws for an app that has none: the manifest icon (emoji or lucide name) on its color. */
export function defaultIconDesign(icon: string | null | undefined, color: string | null | undefined, name: string): IconDesign {
  const base = /^#[0-9a-fA-F]{6}$/.test(color ?? "") ? color! : "#64748b";
  const symbol: IconSymbol =
    icon && /^[a-z0-9-]{1,40}$/.test(icon)
      ? { kind: "glyph", name: icon, color: "#ffffff" }
      : icon
        ? { kind: "emoji", text: icon }
        : { kind: "letters", text: name.trim().charAt(0).toUpperCase() || "?", color: "#ffffff", font: "rounded" };
  return {
    v: 1,
    symbol,
    background: { kind: "linear", stops: [{ color: shade(base, 0.18), at: 0 }, { color: shade(base, -0.18), at: 1 }], angle: 160, center: { x: 0.3, y: 0.2 }, grain: 0 },
    finish: "gloss",
    scale: 0.5,
  };
}

/** Lightens (amount > 0) or darkens (< 0) a #rrggbb color. */
export function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)));
  return `#${ch.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}
