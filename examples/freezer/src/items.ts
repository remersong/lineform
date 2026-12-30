// What's in the freezer. Shared by the app and its card.
export type Kind = "tub" | "bag" | "box";
export type Item = { name: string; kind: Kind; count: number; color: string; at: string };

export const KINDS: { kind: Kind; name: string }[] = [
  { kind: "tub", name: "Tub" },
  { kind: "bag", name: "Bag" },
  { kind: "box", name: "Box" },
];
export const COLORS = ["#e4572e", "#2f9e5b", "#f2b632", "#7a4fc0", "#e58aa9", "#9a6440"];

const DAY = 86_400_000;
const daysIn = (at: string, now: number) => Math.max(0, Math.floor((now - Date.parse(at)) / DAY));
/** After three months things get frosty. */
export const frosty = (at: string, now: number) => daysIn(at, now) > 90;
export function since(at: string, now: number) {
  const d = daysIn(at, now);
  if (d < 1) return "today";
  if (d < 14) return `${d} day${d === 1 ? "" : "s"}`;
  if (d < 60) return `${Math.round(d / 7)} weeks`;
  return `${Math.round(d / 30)} months`;
}
