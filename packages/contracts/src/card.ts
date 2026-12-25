import { z } from "zod";

// App cards (ADR-029): the small live preview of an app in the library. An app's src/card.tsx returns a tree made only
// of these nodes (built with @euclid/card); the shells validate it and draw it natively, so every card looks like it
// belongs and none can run arbitrary layout or code in the library.

export const CARD_TONES = ["default", "accent", "good", "warn", "bad", "muted"] as const;
export type CardTone = (typeof CARD_TONES)[number];
const Tone = z.enum(CARD_TONES);

const Words = z.string().max(80);

export type CardNode =
  | { type: "text"; text: string; style: "title" | "value" | "body" | "caption"; tone?: CardTone }
  | { type: "stack"; direction: "row" | "column"; gap?: 0 | 1 | 2 | 3; align?: "start" | "center" | "end"; children: CardNode[] }
  | { type: "spacer" }
  | { type: "pill"; text: string; tone?: CardTone }
  | { type: "dots"; values: (boolean | null)[]; columns?: number; tone?: CardTone }
  | { type: "progress"; value: number; tone?: CardTone }
  | { type: "list"; items: { text: string; detail?: string; tone?: CardTone }[] };

export const CardNode: z.ZodType<CardNode> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: Words, style: z.enum(["title", "value", "body", "caption"]), tone: Tone.optional() }).strict(),
    z
      .object({
        type: z.literal("stack"),
        direction: z.enum(["row", "column"]),
        gap: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
        align: z.enum(["start", "center", "end"]).optional(),
        children: z.array(CardNode).max(8),
      })
      .strict(),
    z.object({ type: z.literal("spacer") }).strict(),
    z.object({ type: z.literal("pill"), text: z.string().max(24), tone: Tone.optional() }).strict(),
    z.object({ type: z.literal("dots"), values: z.array(z.boolean().nullable()).max(42), columns: z.number().int().min(1).max(14).optional(), tone: Tone.optional() }).strict(),
    z.object({ type: z.literal("progress"), value: z.number().min(0).max(1), tone: Tone.optional() }).strict(),
    z
      .object({
        type: z.literal("list"),
        items: z.array(z.object({ text: Words, detail: z.string().max(24).optional(), tone: Tone.optional() }).strict()).max(5),
      })
      .strict(),
  ]),
);

export const Card = z.object({ type: z.literal("card"), children: z.array(CardNode).max(8) }).strict();
export type Card = z.infer<typeof Card>;

const MAX_DEPTH = 4;
const MAX_NODES = 40;

/** Validates what a card function returned: the schema plus depth and size limits. */
export function parseCard(value: unknown): { ok: true; card: Card } | { ok: false; error: string } {
  const parsed = Card.safeParse(value);
  if (!parsed.success) return { ok: false, error: `card: ${z.prettifyError(parsed.error)}` };
  let nodes = 0;
  let depth = 0;
  const walk = (list: CardNode[], d: number) => {
    depth = Math.max(depth, d);
    for (const n of list) {
      nodes++;
      if (n.type === "stack") walk(n.children, d + 1);
    }
  };
  walk(parsed.data.children, 1);
  if (depth > MAX_DEPTH) return { ok: false, error: `card: nested ${depth} deep; the limit is ${MAX_DEPTH}` };
  if (nodes > MAX_NODES) return { ok: false, error: `card: ${nodes} pieces; the limit is ${MAX_NODES}` };
  return { ok: true, card: parsed.data };
}

// --- What a card reads (euclid.json "card": { "data": { ... } }) ---
// Declared up front so one request can fetch every card's data for the library, with the normal access rules.
// String values may contain {date} (the person's local date, yyyy-MM-dd) and {me} (their account id).

const Scalar = z.union([z.string().max(100), z.number(), z.boolean(), z.null()]);
const Condition = z.union([Scalar, z.object({ eq: Scalar, ne: Scalar, gt: Scalar, gte: Scalar, lt: Scalar, lte: Scalar }).partial().strict()]);
const CollectionRef = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);

export const CardQuery = z.union([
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

export const CARD_FILE = "card.js";
