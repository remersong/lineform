/** What someone is reading this on. Read outside a browser too, when the page's text goes into its HTML (scripts/prerender.mjs). */
const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
const touch = typeof navigator !== "undefined" && navigator.maxTouchPoints > 1;
/** Codex and Claude Code need a computer. An iPad says it's a Mac, but has a touch screen. */
export const onPhone = /iPhone|iPad|iPod|Android/.test(agent) || (/Macintosh/.test(agent) && touch);
