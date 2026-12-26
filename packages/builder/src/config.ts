// The only bare imports an app may use. Versions are pinned in this package's package.json, and the snapshot is
// generated from exactly those.
export const ALLOWED_IMPORTS = [
  "react",
  "react/jsx-runtime",
  "react-dom",
  "react-dom/client",
  "@lineform/sdk",
  "@lineform/sdk/react",
  "@lineform/ui",
  "lucide-react",
  "date-fns",
  "clsx",
  "recharts",
  "zod",
  "zod/mini",
] as const;

/**
 * What an app's card (src/card.tsx, ADR-029) may import: React to draw with, its types, icons and date helpers. Not the
 * SDK: a card gets its data passed in and can't call anything.
 */
export const CARD_IMPORTS = ["react", "react/jsx-runtime", "react-dom/client", "@lineform/card", "lucide-react", "date-fns", "clsx"] as const;
export const CARD_ENTRIES = ["/src/card.tsx", "/src/card.ts"];

/** What an app's backend (server/, ADR-031) may import. Not React, the SDK or the kit: it runs on Lineform's servers. */
export const SERVER_IMPORTS = ["@lineform/server", "zod", "zod/mini", "date-fns"] as const;
export const SERVER_ENTRIES = ["/server/index.ts", "/server/index.js"];
/** Workers run current V8, so the backend isn't held back to the hub's Safari. */
export const SERVER_TARGET = ["es2022"];

/**
 * The shared runtime (ADR-028): imports served by the shells from _runtime/<major>/ instead of being bundled into
 * each app. Keep in sync with packages/runtime/scripts/build.mjs.
 */
export const RUNTIME_MAJOR = "1";
export const RUNTIME_MODULES: Record<string, string> = {
  react: "react",
  "react/jsx-runtime": "react-jsx-runtime",
  "react-dom": "react-dom",
  "react-dom/client": "react-dom-client",
  "@lineform/sdk": "lineform-sdk",
  "@lineform/sdk/react": "lineform-sdk-react",
  "@lineform/ui": "lineform-ui",
};

export const DEFINE = { "process.env.NODE_ENV": '"production"' };

// Safari 16.4 is the oldest WebKit we expect in the hub (iOS 16.4+).
export const TARGET = ["safari16.4"];
