// @euclid/card: the pieces an app's library card is made of (ADR-029). Each is a plain function returning part of a
// card tree; src/card.tsx uses them with JSX. No styling, layout tricks or other elements: the shells decide how a
// card looks, so every card fits the library.
//
//   export default function card({ data }: CardInput<{ today: Doc | null }>) {
//     return <Card><Title>{data.today ? "Taken" : "Not yet"}</Title></Card>;
//   }
import type { CardNode, CardTone } from "@euclid/contracts";
import { flatten, type Child } from "./children";

export type { CardTone } from "@euclid/contracts";

/** A document as the card receives it: your fields plus id, ownerId, createdAt and updatedAt. */
export type Doc<T = Record<string, unknown>> = T & { id: string; ownerId: string; createdAt: string; updatedAt: string };

/** What your card function is called with. */
export type CardInput<D = Record<string, unknown>> = {
  /** The results of the queries in euclid.json's card.data: one Doc (or null) for id queries, an array otherwise. */
  data: D;
  /** The current time on the device. */
  now: Date;
  /** Who's looking (their account id matches documents' ownerId). */
  me: string;
  /** Wide (the big card at the top of the library) or small (the rest). Optional: cards adapt on their own. */
  size: "wide" | "small";
};

type ToneProp = { tone?: CardTone };
type TextProps = ToneProp & { children?: Child };

const words = (children: Child) =>
  flatten(children)
    .map((c) => (typeof c === "string" || typeof c === "number" ? String(c) : ""))
    .join("");
const nodes = (children: Child) => flatten(children).filter((c): c is CardNode => typeof c === "object");
const text = (style: "title" | "value" | "body" | "caption") => (p: TextProps): CardNode => ({ type: "text", text: words(p.children), style, ...(p.tone && { tone: p.tone }) });

/** The root of every card. */
export function Card(p: { children?: Child }): CardNode {
  // The root is the one node that isn't a CardNode; typed as one so JSX can return it.
  return { type: "card", children: nodes(p.children) } as unknown as CardNode;
}
/** The main line, e.g. "Taken" or "2 nudges". */
export const Title = text("title");
/** A big number or short word, e.g. "12" or "9d". */
export const Value = text("value");
export const Text = text("body");
/** Small print, e.g. "at 9:14 AM". */
export const Caption = text("caption");

type StackProps = { children?: Child; gap?: 0 | 1 | 2 | 3; align?: "start" | "center" | "end" };
const stack = (direction: "row" | "column") => (p: StackProps): CardNode => ({
  type: "stack",
  direction,
  children: nodes(p.children),
  ...(p.gap !== undefined && { gap: p.gap }),
  ...(p.align && { align: p.align }),
});
export const Row = stack("row");
export const Column = stack("column");

/** Pushes what follows to the far end of a Row, or to the bottom of the card. */
export const Spacer = (): CardNode => ({ type: "spacer" });

export const Pill = (p: TextProps): CardNode => ({ type: "pill", text: words(p.children), ...(p.tone && { tone: p.tone }) });

/** A grid of dots: true filled, false empty, null faint (e.g. days in a streak). Up to 42. */
export const Dots = (p: ToneProp & { values: (boolean | null)[]; columns?: number }): CardNode => ({
  type: "dots",
  values: p.values,
  ...(p.columns && { columns: p.columns }),
  ...(p.tone && { tone: p.tone }),
});

/** A bar from 0 to 1. */
export const Progress = (p: ToneProp & { value: number }): CardNode => ({ type: "progress", value: Math.min(1, Math.max(0, p.value)), ...(p.tone && { tone: p.tone }) });

/** Up to five short rows, each with an optional detail on the right (e.g. "Trash", "9 days"). */
export const List = (p: { items: { text: string; detail?: string; tone?: CardTone }[] }): CardNode => ({ type: "list", items: p.items.slice(0, 5) });
