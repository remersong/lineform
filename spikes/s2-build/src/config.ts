// The only bare imports an app may use. Pinned by this package's lockfile.
export const ALLOWED_IMPORTS = [
  "react",
  "react/jsx-runtime",
  "react-dom",
  "react-dom/client",
  "lucide-react",
  "date-fns",
  "clsx",
  "recharts",
  "zod",
] as const;

export const DEFINE = { "process.env.NODE_ENV": '"production"' };

// Safari 16.4 is the oldest WebKit we expect in the hub (iOS 16.4+).
export const TARGET = ["safari16.4"];
