// @lineform/card: types for an app's library card (ADR-029). The card is yours to draw: src/card.tsx exports a React
// component, styled with Tailwind and your theme like the rest of the app. The library shows it at a fixed size with
// nothing to tap, so it should show one useful thing at a glance. CardLayout (below) handles the icon notch.
//
//   export default function Card({ data, size }: CardProps<{ today: Doc<{ takenAt: string }> | null }>) {
//     return <div className="grid h-full place-items-center bg-brand text-white">{data.today ? "Taken" : "Not yet"}</div>;
//   }

/** A document as the card receives it: your fields plus id, ownerId, createdAt and updatedAt. */
export type Doc<T = Record<string, unknown>> = T & { id: string; ownerId: string; createdAt: string; updatedAt: string };

/** "wide" is 350×236 (the app used last, at the top of the library); "small" is 167×196 (the rest). Both have
 * the icon notch in the bottom-right corner (CARD_NOTCH). */
export type CardSize = "wide" | "small";

/** What your card component gets. */
export type CardProps<D = Record<string, unknown>> = {
  /** The results of lineform.json's card.data queries: one Doc (or null) for id queries, an array otherwise. */
  data: D;
  size: CardSize;
  /** The time on the viewer's device when the card was drawn. */
  now: Date;
  /** The viewer's account id (matches documents' ownerId). */
  me: string;
};

export const CARD_SIZES = { wide: { width: 350, height: 236 }, small: { width: 167, height: 196 } } as const;
/** The square notch in the bottom-right corner where the library puts your app's icon. Keep it free of anything
 * important; in CSS it's var(--lineform-card-notch), e.g. `pr-[var(--lineform-card-notch)]` on a bottom row. */
export const CARD_NOTCH = { wide: 52, small: 42 } as const;

export { CardLayout } from "./layout";
