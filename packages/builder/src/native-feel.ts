// Native feel applied by the builder to every app (ADR-026): a base stylesheet, viewport settings, and warnings for
// patterns that make an app feel like a web page. Apps can override the styles; nothing here changes their code.

/**
 * Injected first, in its own cascade layer, so it has the lowest priority: Tailwind's layers and any app CSS win.
 * Each rule removes a "this is a website" tell on iPhone.
 */
export const BASE_CSS = `@layer euclid-base {
  /* Screens fit the phone: the page itself never scrolls, like a native screen. Lists scroll inside their own area
     (@euclid/ui's Scroll, or overflow-y-auto). If content still doesn't fit, @euclid/sdk lets the page scroll and
     warns, so nothing is out of reach. */
  html, body {
    height: 100%;
    overflow: hidden;
  }
  body {
    box-sizing: border-box;
  }
  body > #root {
    height: 100%;
  }
  html {
    -webkit-text-size-adjust: 100%;
    -webkit-tap-highlight-color: transparent;
    overscroll-behavior: none;
    /* Like native apps, text isn't selectable and long-press shows no Copy/Look Up menu. Fields still are; apps can
       opt text back in with Tailwind's select-text. */
    -webkit-user-select: none;
    user-select: none;
    -webkit-touch-callout: none;
  }
  body {
    overscroll-behavior: none;
    -webkit-font-smoothing: antialiased;
  }
  input, textarea, [contenteditable]:not([contenteditable="false"]) {
    -webkit-user-select: text;
    user-select: text;
    -webkit-touch-callout: default;
  }
  button, a, label, summary, input, select, textarea, [role="button"], [role="tab"], [role="link"] {
    touch-action: manipulation;
  }
  img {
    -webkit-user-drag: none;
  }
}`;

/** No zooming into fields on focus, and content can extend under the notch and home indicator. */
export const VIEWPORT = "width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover";

type Rule = { pattern: RegExp; files: RegExp; message: string };

const RULES: Rule[] = [
  { pattern: /(?<![.\w])(?:window\.)?(alert|confirm|prompt)\s*\(/, files: /\.(tsx?|jsx?)$/, message: "$1() is blocked in Euclid apps. Use euclid.ui.dialog() for a native dialog." },
  { pattern: /navigator\.vibrate\??\.?\s*\(/, files: /\.(tsx?|jsx?)$/, message: "navigator.vibrate doesn't work on iPhone. Use euclid.haptics.impact() / .notification() / .selection()." },
  { pattern: /\b(localStorage|sessionStorage|indexedDB)\b/, files: /\.(tsx?|jsx?)$/, message: "$1 doesn't sync between devices and may be cleared. Save data with euclid.data." },
  { pattern: /target=["'{]_blank|window\.open\s*\(/, files: /\.(tsx?|jsx?|html)$/, message: "Links that open other pages don't work inside Euclid yet. Keep people in the app, or use euclid.ui.share() to hand a link off." },
];

/** Warnings ("file:line: message") for webby patterns in the app's own source. */
export function nativeFeelWarnings(sources: Map<string, string>): string[] {
  const out: string[] = [];
  let hover: string | null = null;
  let active = false;
  for (const [path, content] of sources) {
    const file = path.slice(1);
    const lines = content.split("\n");
    lines.forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // comments
      for (const r of RULES) {
        if (!r.files.test(file)) continue;
        const m = line.match(r.pattern);
        if (m) out.push(`${file}:${i + 1}: ${r.message.replace("$1", m[1] ?? "")}`);
      }
      if (/\.(tsx?|jsx?)$/.test(file)) {
        if (!hover && /["'`\s]hover:/.test(line)) hover = `${file}:${i + 1}`;
        if (/["'`\s]active:/.test(line)) active = true;
      }
    });
  }
  if (hover && !active) {
    out.push(`${hover}: Uses hover: styles but no active: styles. Phones have no hover, so taps give no feedback; add active: states (e.g. active:opacity-70).`);
  }
  return out;
}
