// Native feel applied by the builder to every app (ADR-026): a base stylesheet and viewport settings. Apps
// can override the styles. The warnings about webby patterns are in @lineform/contracts (sourceAdvice).

/**
 * Injected first, in its own cascade layer, so it has the lowest priority: Tailwind's layers and any app CSS win.
 * Each rule removes a "this is a website" tell on iPhone.
 */
export const BASE_CSS = `@layer lineform-base {
  /* Screens fit the phone: the page itself never scrolls, like a native screen. Lists scroll inside their own area
     (@lineform/ui's Scroll, or overflow-y-auto). If content still doesn't fit, @lineform/sdk lets the page scroll and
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
