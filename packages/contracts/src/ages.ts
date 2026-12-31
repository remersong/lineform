// Age ratings (ADR-052). A maker says what's in an app ("contains" in lineform.json) and Lineform works out who it's for, so nobody picks an age.
// The levels are Apple's (App Store Connect, "Age ratings values and definitions"), without the ones below 13: nobody younger can have an account.

/** What an app can have in it that isn't for everyone, and from what age. For what it's about or shows often, not a passing mention. */
export const CONTENT = {
  medical: { age: 16, label: "medicine or treatment information" },
  mature: { age: 16, label: "mature or upsetting subjects" },
  alcohol: { age: 18, label: "alcohol, tobacco or drugs" },
  sexual: { age: 18, label: "sexual content or nudity" },
  violence: { age: 18, label: "realistic violence" },
  gambling: { age: 18, label: "betting without real money" },
  dating: { age: 18, label: "dating" },
} as const;
export type Content = keyof typeof CONTENT;
export const CONTENT_KINDS = Object.keys(CONTENT) as [Content, ...Content[]];

export const MIN_AGE = 13;
export type AgeRating = 13 | 16 | 18;

/** Who an app is for. Null: its maker hasn't said what's in it. `floor`: what Lineform's moderators raised it to. */
export function ageRatingOf(m: { contains?: readonly Content[] } | null | undefined, floor?: number | null): AgeRating | null {
  if (!m?.contains) return floor === 16 || floor === 18 ? floor : null;
  return Math.max(MIN_AGE, floor ?? 0, ...m.contains.map((c) => CONTENT[c]?.age ?? 18)) as AgeRating;
}

export const contentLabels = (m: { contains?: readonly Content[] } | null | undefined): string[] => (m?.contains ?? []).flatMap((c) => CONTENT[c]?.label ?? []);
