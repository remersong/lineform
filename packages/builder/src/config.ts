// The only bare imports an app may use. Versions are pinned in this package's package.json, and the snapshot is
// generated from exactly those.
export const ALLOWED_IMPORTS = [
  "react",
  "react/jsx-runtime",
  "react-dom",
  "react-dom/client",
  "@euclid/sdk",
  "@euclid/sdk/react",
  "@euclid/ui",
  "lucide-react",
  "date-fns",
  "clsx",
  "recharts",
  "zod",
  "zod/mini",
] as const;

export const DEFINE = { "process.env.NODE_ENV": '"production"' };

// Safari 16.4 is the oldest WebKit we expect in the hub (iOS 16.4+).
export const TARGET = ["safari16.4"];
