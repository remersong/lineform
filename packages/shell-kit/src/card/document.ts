import { GUARD, withGuard, type CardSize, type Manifest } from "@lineform/contracts";

// Library cards (ADR-029) on the web and desktop: the app's card.html with its input injected, for a sandboxed frame.

export type CardInput = { data: unknown; size: CardSize; me: string; now?: string };

/** card.html with the data it should draw. JSON is escaped so nothing in it can close the script. */
export function cardDocument(html: string, input: CardInput) {
  const json = JSON.stringify({ ...input, now: input.now ?? new Date().toISOString() }).replace(/</g, "\\u003c");
  // Functions, because "$" in the data would mean something in a replacement string.
  return withGuard(html.replace(/<head>/i, () => `<head>\n    <script>window.__lineformCardInput = ${json};</script>`), `<script>${GUARD}</script>`);
}

/** What a card gets when there's no data at all: null for id queries, [] for lists. Cards must handle this. */
export function emptyCardData(manifest: Pick<Manifest, "card"> | null | undefined) {
  return Object.fromEntries(Object.entries(manifest?.card?.data ?? {}).map(([name, q]) => [name, "id" in q ? null : []]));
}

export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
