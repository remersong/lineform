// What's likely wrong in an app's source, found by reading it (no build needed). Every message says how to fix it, because
// it's usually an AI that reads it (ADR-040): the builder adds these to its warnings, and the MCP server returns them from
// `deploy`, which can't build. They're advice, not errors: a pattern in a string or an unused file can trip one.
import type { Manifest } from "./manifest";

type Rule = { pattern: RegExp; files: RegExp; message: string };

const RULES: Rule[] = [
  { pattern: /(?<![.\w])(?:window\.)?(alert|confirm|prompt)\s*\(/, files: /\.(tsx?|jsx?)$/, message: "$1() is blocked in Lineform apps. Use lineform.ui.dialog() for a native dialog." },
  { pattern: /navigator\.vibrate\??\.?\s*\(/, files: /\.(tsx?|jsx?)$/, message: "navigator.vibrate doesn't work on iPhone. Use lineform.haptics.impact() / .notification() / .selection()." },
  { pattern: /\b(localStorage|sessionStorage|indexedDB)\b/, files: /\.(tsx?|jsx?)$/, message: "$1 doesn't sync between devices and may be cleared. Save data with lineform.data." },
  { pattern: /target=["'{]_blank|window\.open\s*\(/, files: /\.(tsx?|jsx?|html)$/, message: "Links that open other pages don't work inside Lineform. Use lineform.ui.open(url) from a tap." },
];

// The collection's name, when it's written out: useQuery("chores"), lineform.data.insert<Chore>("chores", …), ctx.data.as(id).get("chores", …).
const GENERIC = "(?:<[^()]*>)?";
const COLLECTION_USE = [
  new RegExp(`\\buseQuery${GENERIC}\\(\\s*["'\`]([a-z][a-z0-9_]*)["'\`]`, "g"),
  new RegExp(`\\b(?:lineform|ctx)\\.data(?:\\.as\\([^)]*\\))?\\.(?:insert|set|update|remove|query|get|count|onChange)${GENERIC}\\(\\s*["'\`]([a-z][a-z0-9_]*)["'\`]`, "g"),
];
const hostAllowed = (host: string, allowed: string[]) => allowed.some((a) => (a.startsWith("*.") ? host.endsWith(a.slice(1)) : host === a));

/** "file:line: what's wrong, and the fix", for an app's own source (paths like "src/App.tsx"). */
export function sourceAdvice(files: Record<string, string>, manifest: Manifest): string[] {
  const out: string[] = [];
  const declared = new Set(Object.keys(manifest.collections ?? {}));
  const services = manifest.services ?? {};
  const hosts = [...(manifest.connects ?? []), ...Object.values(services).map((s) => new URL(s.url).hostname)];
  const missing = new Set<string>();
  let hover: string | null = null;
  let active = false;

  for (const [file, content] of Object.entries(files)) {
    const code = /\.(tsx?|jsx?)$/.test(file);
    content.split("\n").forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // comments
      const at = `${file}:${i + 1}: `;
      for (const r of RULES) {
        if (!r.files.test(file)) continue;
        const m = line.match(r.pattern);
        if (m) out.push(at + r.message.replace("$1", m[1] ?? ""));
      }
      if (!code) return;
      if (!hover && /["'`\s]hover:/.test(line)) hover = `${file}:${i + 1}`;
      if (/["'`\s]active:/.test(line)) active = true;
      for (const use of COLLECTION_USE)
        for (const [, name] of line.matchAll(use)) {
          if (declared.has(name!) || missing.has(name!)) continue;
          missing.add(name!);
          out.push(`${at}Collection "${name}" isn't in lineform.json, so this fails when it runs. Add "${name}": { "access": "shared" } to "collections" (or "private" if only the person who adds an item should see it).`);
        }
      const service = line.match(/lineform\.services\.fetch\(\s*["'`]([\w-]+)["'`]/)?.[1];
      if (service && !(service in services)) out.push(`${at}Service "${service}" isn't in lineform.json. Add it to "services" with its url and where the key goes.`);
      const host = line.match(/(?<!services\.)\bfetch\(\s*["'`]https?:\/\/([^/"'`$?]+)/)?.[1];
      if (host && !hostAllowed(host, hosts)) out.push(`${at}Requests to ${host} are blocked until lineform.json lists it. Add "connects": ["${host}"].`);
    });
  }

  if (hover && !active) out.push(`${hover}: Uses hover: styles but no active: styles. Phones have no hover, so taps give no feedback; add active: states (e.g. active:opacity-70).`);
  const main = files["src/main.tsx"];
  if (main !== undefined && !/import\s+["']@lineform\/sdk["']/.test(main)) out.push('src/main.tsx: Add import "@lineform/sdk" at the top. Without it Lineform can\'t tell that the app started.');
  const callsServer = Object.entries(files).find(([f, c]) => f.startsWith("src/") && c.includes("lineform.server.fetch("));
  if (callsServer && !("server/index.ts" in files) && !("server/index.js" in files)) out.push(`${callsServer[0]}: Calls lineform.server.fetch, but there's no server/index.ts. Add one, or read the data with lineform.data.`);
  return out;
}
