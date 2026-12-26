import { z } from "zod";

// App cards (ADR-029): the small, non-interactive preview of an app in the library. The app's creator draws it in
// src/card.tsx (a React component); the builder packs it into card.html, and shells render it at a fixed size with the
// data declared below. Sizes in points/CSS pixels:
export const CARD_SIZES = { wide: { width: 350, height: 236 }, small: { width: 167, height: 196 } } as const;
export type CardSize = keyof typeof CARD_SIZES;
/** The library tucks the app's icon into a rounded notch cut from each card's bottom-right corner: this many points
 * square (the icon plus a 7-point gap). Cards keep that corner free of anything important; card.html sets
 * --lineform-card-notch to it. */
export const CARD_NOTCH = { wide: 52, small: 42 } as const;

// --- What a card reads (lineform.json "card": { "data": { ... } }) ---
// Declared up front so one request can fetch every card's data for the library, with the normal access rules.
// String values may contain {date} (the person's local date, yyyy-MM-dd) and {me} (their account id).

const Scalar = z.union([z.string().max(100), z.number(), z.boolean(), z.null()]);
const Condition = z.union([Scalar, z.object({ eq: Scalar, ne: Scalar, gt: Scalar, gte: Scalar, lt: Scalar, lte: Scalar }).partial().strict()]);
const CollectionRef = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);

export const CardQuery = z.union([
  /** Everyone in the app: [{ id, name, isYou }] (to show who wrote what). */
  z.object({ members: z.literal(true) }).strict(),
  /** One document by id (null when it doesn't exist). */
  z.object({ collection: CollectionRef, id: z.string().min(1).max(64) }).strict(),
  /** Up to 20 documents. */
  z
    .object({
      collection: CollectionRef,
      where: z.record(z.string(), Condition).optional(),
      orderBy: z.string().max(65).optional(),
      limit: z.number().int().min(1).max(20).optional(),
    })
    .strict(),
]);
export type CardQuery = z.infer<typeof CardQuery>;

export const CardSpec = z
  .object({
    data: z
      .record(z.string().regex(/^[a-z][A-Za-z0-9_]{0,31}$/, "card.data names are letters and digits, starting lowercase"), CardQuery)
      .refine((d) => Object.keys(d).length <= 5, "card.data: at most 5 queries")
      .default({}),
  })
  .strict();
export type CardSpec = z.infer<typeof CardSpec>;

/** Replaces {date} and {me} in a card query's string values. */
export function fillCardQuery(q: CardQuery, vars: { date: string; me: string }): CardQuery {
  const fill = (v: unknown): unknown =>
    typeof v === "string" ? v.replaceAll("{date}", vars.date).replaceAll("{me}", vars.me) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v;
  return fill(q) as CardQuery;
}

export const CARD_FILE = "card.html";
