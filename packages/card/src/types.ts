// The card tree, as packages/contracts/src/card.ts validates it. Kept here too so editors can show these types
// without the platform's internal packages; test/card.test.tsx checks both agree.
export type CardTone = "default" | "accent" | "good" | "warn" | "bad" | "muted";

export type CardNode =
  | { type: "text"; text: string; style: "title" | "value" | "body" | "caption"; tone?: CardTone }
  | { type: "stack"; direction: "row" | "column"; gap?: 0 | 1 | 2 | 3; align?: "start" | "center" | "end"; children: CardNode[] }
  | { type: "spacer" }
  | { type: "pill"; text: string; tone?: CardTone }
  | { type: "dots"; values: (boolean | null)[]; columns?: number; tone?: CardTone }
  | { type: "progress"; value: number; tone?: CardTone }
  | { type: "list"; items: { text: string; detail?: string; tone?: CardTone }[] };
