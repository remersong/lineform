// What a pedal is, and how its settings are written down. Sizes and places are millimetres, so pedals keep their real proportions.
export type Size = "mini" | "standard" | "wide";
export type Control = { id: string; kind: "knob" | "switch"; label: string; x: number; y: number; /** Knobs: diameter */ d?: number; /** Switches: what each position is called, 2 or 3 */ stops?: string[] };
export type Look = { paint: string; ink: string; finish: "gloss" | "sparkle" | "brushed"; art: ArtId; lettering: LetterId; knobs: KnobId; light: string };
export type Pedal = Look & { name: string; order: number; size: Size; controls: Control[] };
export type Setting = { on: boolean; at: Record<string, number> };
export type Song = { name: string; note?: string; order: number; settings: Record<string, Setting> };

export const BOX: Record<Size, { w: number; h: number; name: string; about: string }> = {
  mini: { w: 42, h: 93, name: "Mini", about: "4 by 9 cm" },
  standard: { w: 66, h: 121, name: "Standard", about: "7 by 12 cm" },
  wide: { w: 120, h: 95, name: "Wide", about: "12 by 9 cm" },
};
/** Dials live above the name; the light and the footswitch are below it. */
export const FLOOR = (size: Size) => BOX[size].h - 45;

export type ArtId = "none" | "stripes" | "sun" | "wave" | "square" | "rings" | "rooms" | "peaks" | "bolt" | "checks";
export const ARTS: { id: ArtId; name: string }[] = [
  { id: "none", name: "Plain" }, { id: "stripes", name: "Stripes" }, { id: "sun", name: "Sun" }, { id: "wave", name: "Wave" }, { id: "square", name: "Square wave" },
  { id: "rings", name: "Rings" }, { id: "rooms", name: "Frames" }, { id: "peaks", name: "Peaks" }, { id: "bolt", name: "Bolt" }, { id: "checks", name: "Checks" },
];
export type LetterId = "plain" | "heavy" | "script" | "extended" | "marker";
export const LETTERS: Record<LetterId, { name: string; font: string; weight: number; /** Width of a letter against its height, for fitting the box */ wide: number }> = {
  plain: { name: "Plain", font: "Barlow Semi", weight: 600, wide: 0.5 },
  heavy: { name: "Heavy", font: "Bowlby One", weight: 400, wide: 0.78 },
  script: { name: "Script", font: "Shrikhand", weight: 400, wide: 0.62 },
  extended: { name: "Extended", font: "Syncopate", weight: 700, wide: 0.92 },
  marker: { name: "Marker", font: "Grace", weight: 400, wide: 0.44 },
};
export type KnobId = "black" | "cream" | "metal" | "pointer";
export const KNOBS: { id: KnobId; name: string }[] = [{ id: "black", name: "Black" }, { id: "cream", name: "Cream" }, { id: "metal", name: "Metal" }, { id: "pointer", name: "Pointer" }];
export const PAINTS = ["#f2452b", "#ff8a1f", "#ffd21a", "#2f9e57", "#8ed8c3", "#4aa8e0", "#1d4fa3", "#6b4bb0", "#f49ac1", "#f4f3ee", "#b9bfc4", "#23262a"];
export const LIGHTS = ["#ff2a1a", "#2f8bff", "#35e05a", "#ffb300", "#ffffff"];

/** Text that can be read on a paint. */
export function inkFor(paint: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(paint.slice(i, i + 2), 16)) as [number, number, number];
  return r * 0.299 + g * 0.587 + b * 0.114 > 125 ? "#17181a" : "#fbfaf5";
}

const id = () => Math.random().toString(36).slice(2, 8);
export const knob = (label: string, x: number, y: number, d = 16): Control => ({ id: id(), kind: "knob", label, x, y, d });
export const toggle = (label: string, x: number, y: number, stops: string[]): Control => ({ id: id(), kind: "switch", label, x, y, stops });
const LOOK: Look = { paint: "#f4f3ee", ink: "#17181a", finish: "gloss", art: "none", lettering: "heavy", knobs: "black", light: "#ff2a1a" };

/** Boxes to begin from. The closest one saves most of the work. */
export const STARTS: { name: string; make: () => Pick<Pedal, "size" | "controls"> }[] = [
  { name: "3 knobs", make: () => ({ size: "standard", controls: [knob("Volume", 17, 20), knob("Drive", 49, 20), knob("Tone", 33, 46)] }) },
  { name: "2 knobs", make: () => ({ size: "standard", controls: [knob("Volume", 18, 26, 20), knob("Fuzz", 48, 26, 20)] }) },
  { name: "4 knobs", make: () => ({ size: "standard", controls: [knob("Volume", 18, 19), knob("Tone", 48, 19), knob("Bass", 18, 48), knob("Gain", 48, 48)] }) },
  { name: "3 knobs and a switch", make: () => ({ size: "standard", controls: [knob("Time", 17, 20), knob("Repeats", 49, 20), knob("Mix", 18, 48), toggle("Mode", 48, 48, ["Short", "Long"])] }) },
  { name: "Mini, 1 knob", make: () => ({ size: "mini", controls: [knob("Level", 21, 26, 22)] }) },
  { name: "Mini, 3 knobs", make: () => ({ size: "mini", controls: [knob("Drive", 21, 17), knob("Level", 11, 38, 11), knob("Tone", 31, 38, 11)] }) },
  { name: "Wide, 3 knobs and a switch", make: () => ({ size: "wide", controls: [knob("Decay", 20, 25, 20), knob("Tone", 47, 25, 20), knob("Mix", 74, 25, 20), toggle("Type", 101, 25, ["Room", "Hall", "Plate"])] }) },
  { name: "Wide, 6 knobs", make: () => ({ size: "wide", controls: ["Time", "Mix", "Repeats", "Speed", "Depth", "Tone"].map((l, i) => knob(l, 22 + (i % 3) * 38, i < 3 ? 14 : 38, 14)) }) },
];
export const blank = (order: number): Pedal => ({ ...LOOK, name: "", order, ...STARTS[0]!.make() });

/** The first empty place for another dial, or null when the box is full. */
export function space(p: Pedal): { x: number; y: number } | null {
  const { w } = BOX[p.size];
  for (let y = 18; y <= FLOOR(p.size); y += 3) for (let x = 12; x <= w - 12; x += 3) if (p.controls.every((c) => Math.hypot(c.x - x, c.y - y) > 20)) return { x, y };
  return null;
}
export const place = (size: Size, x: number, y: number) => ({ x: Math.round(Math.max(8, Math.min(BOX[size].w - 8, x))), y: Math.round(Math.max(9, Math.min(FLOOR(size), y))) });

// A knob goes from 7 o'clock, all the way down, to 5 o'clock, all the way up: ten hours, so its value is hours past 7.
export const angle = (v: number) => -150 + v * 30;
export function clock(v: number) {
  const minutes = Math.round((7 + v) * 4) * 15;
  const h = Math.floor(minutes / 60);
  return `${h > 12 ? h - 12 : h}:${String(minutes % 60).padStart(2, "0")}`;
}
export const START = (c: Control) => (c.kind === "knob" ? 5 : 0);
export const settingOf = (song: Song | undefined, pedalId: string): Setting => song?.settings?.[pedalId] ?? { on: false, at: {} };
export const valueOf = (s: Setting, c: Control) => Math.min(s.at[c.id] ?? START(c), c.kind === "switch" ? (c.stops?.length ?? 2) - 1 : 10);
export const said = (s: Setting, c: Control) => (c.kind === "knob" ? clock(valueOf(s, c)) : (c.stops?.[valueOf(s, c)] ?? ""));
