// App source → static bundle, entirely in memory. No filesystem or Node APIs: the CLI runs it with native esbuild,
// the web shell with esbuild-wasm. Both resolve dependencies from the same snapshot, so output is byte-identical.
import { contentTypeFor, manifestWarnings, SERVER_FILE, sha256Hex, sourceAdvice, validateSource, type FileEntry, type Manifest } from "@lineform/contracts";
import type { Plugin, PluginBuild } from "esbuild-wasm";
import { compile } from "tailwindcss";
import { CARD_FILE } from "@lineform/contracts";
import { ALLOWED_IMPORTS, CARD_ENTRIES, CARD_IMPORTS, DEFINE, RUNTIME_MAJOR, RUNTIME_MODULES, SERVER_ENTRIES, SERVER_IMPORTS, SERVER_TARGET, TARGET } from "./config";
import { BASE_CSS, VIEWPORT } from "./native-feel";

type Esbuild = { build: PluginBuild["esbuild"]["build"] };

export type Snapshot = {
  version: 1;
  bare: Record<string, string>; // allowed specifier → snapshot path
  resolve: Record<string, string>; // `${importer}\0${kind}\0${specifier}` → snapshot path
  files: Record<string, string>;
  sideEffectFree: string[]; // files whose package declares "sideEffects": false
  tailwind: Record<string, string>; // stylesheet id → css
};

export type BuildResult =
  | { ok: true; files: Record<string, Uint8Array>; filesJson: FileEntry[]; manifest: Manifest; runtime: string | null; warnings: string[] }
  | { ok: false; errors: string[]; warnings: string[] };

const RESOLVE_SUFFIXES = ["", ".tsx", ".ts", ".jsx", ".js", "/index.tsx", "/index.ts", "/index.js"];
const allowed = new Set<string>(ALLOWED_IMPORTS);
const cardAllowed = new Set<string>(CARD_IMPORTS);
const serverAllowed = new Set<string>(SERVER_IMPORTS);
const encoder = new TextEncoder();

export type BuildOptions = {
  /**
   * Use the shared runtime (ADR-028): React, the SDK and the kit are loaded from the shell's _runtime/<major>/ instead
   * of being bundled. For deployed versions; previews that pack everything into one page leave it off.
   */
  runtime?: boolean;
};

export async function build(esbuild: Esbuild, snapshot: Snapshot, input: Record<string, string>, options: BuildOptions = {}): Promise<BuildResult> {
  const checked = validateSource(input);
  if (!checked.ok) return { ok: false, errors: checked.errors, warnings: [] };

  // Internally every app path is absolute ("/src/App.tsx").
  const sources = new Map(Object.entries(input).map(([p, c]) => [`/${p}`, c]));
  const candidates = tailwindCandidates(sources);

  let result;
  try {
    result = await esbuild.build({
      entryPoints: ["/src/main.tsx"],
      bundle: true,
      write: false,
      outdir: "/out",
      entryNames: "assets/[name]-[hash]",
      assetNames: "assets/[name]-[hash]",
      format: "esm",
      platform: "browser",
      target: TARGET,
      jsx: "automatic",
      minify: true,
      legalComments: "eof", // keep libraries' license comments in every app bundle (ADR-027)
      define: DEFINE,
      logLevel: "silent",
      plugins: [virtualFs(snapshot, sources, candidates, options.runtime ?? false, allowed)],
    });
  } catch (e) {
    const failure = e as { errors?: Message[] };
    return { ok: false, errors: (failure.errors ?? [{ text: String(e) }]).map(formatMessage), warnings: [] };
  }

  const files: Record<string, Uint8Array> = {};
  for (const out of result.outputFiles) files[out.path.replace(/^\/out\//, "")] = out.contents;
  const js = Object.keys(files).find((p) => p.endsWith(".js"));
  const css = Object.keys(files).find((p) => p.endsWith(".css"));
  files["index.html"] = encoder.encode(renderIndexHtml(sources.get("/index.html"), js, css));

  const card = await buildCard(esbuild, snapshot, sources, checked.manifest);
  if (!card.ok) return { ok: false, errors: card.errors, warnings: [] };
  if (card.html) files[CARD_FILE] = card.html;

  const server = await buildServer(esbuild, snapshot, sources);
  if (!server.ok) return { ok: false, errors: server.errors, warnings: [] };
  if (server.js) files[SERVER_FILE] = server.js;

  const filesJson = await Promise.all(
    Object.entries(files)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(async ([path, data]) => ({ path, sha256: await sha256Hex(data), size: data.byteLength, contentType: contentTypeFor(path)! })),
  );
  return { ok: true, files, filesJson, manifest: checked.manifest, runtime: options.runtime ? RUNTIME_MAJOR : null, warnings: [...manifestWarnings(checked.manifest), ...result.warnings.map(formatMessage), ...sourceAdvice(input, checked.manifest)] };
}

/**
 * The library card (ADR-029): src/card.tsx, a React component the app's creator draws however they like, built into
 * one self-contained card.html (JS and CSS inlined, with the app's Tailwind theme). Shells inject the data, render it
 * at a fixed size with nothing to tap, and capture it: the hub snapshots it, the web shows it in a sandboxed frame.
 * Its security policy allows no data calls; images only from the hosts the app declares in connects.
 */
async function buildCard(esbuild: Esbuild, snapshot: Snapshot, sources: Map<string, string>, manifest: Manifest): Promise<{ ok: true; html?: Uint8Array } | { ok: false; errors: string[] }> {
  const entry = CARD_ENTRIES.find((p) => sources.has(p));
  if (!entry) {
    return manifest.card ? { ok: false, errors: ['lineform.json has a "card" section but there\'s no src/card.tsx'] } : { ok: true };
  }
  const withEntry = new Map(sources);
  withEntry.set("/__card.tsx", cardEntry(entry, sources.has("/src/index.css")));
  let result;
  try {
    result = await esbuild.build({
      entryPoints: ["/__card.tsx"],
      bundle: true,
      write: false,
      outdir: "/out",
      entryNames: "card",
      format: "esm",
      platform: "browser",
      target: TARGET,
      jsx: "automatic",
      minify: true,
      legalComments: "eof",
      define: DEFINE,
      logLevel: "silent",
      plugins: [virtualFs(snapshot, withEntry, tailwindCandidates(sources), false, cardAllowed, "card")],
    });
  } catch (e) {
    const failure = e as { errors?: Message[] };
    return { ok: false, errors: (failure.errors ?? [{ text: String(e) }]).map((m) => `card: ${formatMessage(m)}`) };
  }
  const text = (ext: string) => {
    const out = result.outputFiles.find((f) => f.path.endsWith(ext));
    return out ? new TextDecoder().decode(out.contents) : "";
  };
  const hosts = (manifest.connects ?? []).map((h) => `https://${h}`).join(" ");
  const csp = [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    `img-src data: blob:${hosts && ` ${hosts}`}`,
    "font-src data:",
    "connect-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>${BASE_CSS}</style>
    <style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}#card{width:100vw;height:100vh;overflow:hidden;pointer-events:none}</style>
    <style>${text(".css").replace(/<\/style/gi, "<\\/style")}</style>
  </head>
  <body>
    <div id="card"></div>
    <script type="module">${text(".js").replace(/<\/script/gi, "<\\/script")}</script>
  </body>
</html>
`;
  return { ok: true, html: encoder.encode(html) };
}

/**
 * The app's backend (ADR-031): server/index.ts, bundled into one module for its own isolate on Lineform's servers.
 * A generated entry wraps the app's export with serve() from @lineform/server, which turns it into a fetch handler.
 */
async function buildServer(esbuild: Esbuild, snapshot: Snapshot, sources: Map<string, string>): Promise<{ ok: true; js?: Uint8Array } | { ok: false; errors: string[] }> {
  const entry = SERVER_ENTRIES.find((p) => sources.has(p));
  if (!entry) return { ok: true };
  const withEntry = new Map(sources);
  withEntry.set("/__server.ts", `import app from "${entry.replace(/\.[jt]s$/, "")}";\nimport { serve } from "@lineform/server";\nexport default serve(app);\n`);
  try {
    const result = await esbuild.build({
      entryPoints: ["/__server.ts"],
      bundle: true,
      write: false,
      outdir: "/out",
      entryNames: "server",
      format: "esm",
      platform: "browser",
      target: SERVER_TARGET,
      minify: true,
      legalComments: "eof",
      define: DEFINE,
      logLevel: "silent",
      plugins: [virtualFs(snapshot, withEntry, [], false, serverAllowed, "server")],
    });
    return { ok: true, js: result.outputFiles.find((f) => f.path.endsWith(".js"))!.contents };
  } catch (e) {
    const failure = e as { errors?: Message[] };
    return { ok: false, errors: (failure.errors ?? [{ text: String(e) }]).map((m) => `server: ${formatMessage(m)}`) };
  }
}

/** The generated entry around src/card.tsx: render with the injected input, catch errors, say when it's ready. */
function cardEntry(entry: string, hasCss: boolean) {
  return `${hasCss ? 'import "/src/index.css";\n' : ""}import Card from "${entry.replace(/\.tsx?$/, "")}";
import { Component } from "react";
import { createRoot } from "react-dom/client";

function tell(message: { ok: boolean; error?: string }) {
  const w = window as any;
  if (w.webkit?.messageHandlers?.card) w.webkit.messageHandlers.card.postMessage(message);
  else parent.postMessage({ lineformCard: message }, "*");
}
addEventListener("error", (e) => tell({ ok: false, error: e.message }));
addEventListener("unhandledrejection", (e) => tell({ ok: false, error: String((e as PromiseRejectionEvent).reason) }));

class Boundary extends Component<{ children: any }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { error: e instanceof Error ? e.message : String(e) }; }
  componentDidCatch(e: unknown) { tell({ ok: false, error: e instanceof Error ? e.message : String(e) }); }
  render() { return this.state.error ? null : this.props.children; }
}

const root = createRoot(document.getElementById("card")!);
const NOTCH: Record<string, number> = { wide: 52, small: 42 }; // CARD_NOTCH in @lineform/contracts
function draw(input: any) {
  document.documentElement.style.setProperty("--lineform-card-notch", \`\${NOTCH[input.size] ?? 52}px\`);
  root.render(<Boundary><Card {...input} now={new Date(input.now ?? Date.now())} /></Boundary>);
  // Ready once images and fonts have loaded (or after 1.5 s), so the capture isn't half-drawn.
  requestAnimationFrame(() => requestAnimationFrame(async () => {
    const images = [...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; }));
    await Promise.race([Promise.all([...images, (document as any).fonts?.ready]), new Promise((r) => setTimeout(r, 1500))]);
    requestAnimationFrame(() => tell({ ok: true }));
  }));
}
// The input is injected before this script (iPhone, web), or sent by message once loaded (desktop).
const injected = (window as any).__lineformCardInput;
if (injected) draw(injected);
addEventListener("message", (e) => { if (e.data?.lineformCardInput) draw(e.data.lineformCardInput); });
`;
}

/** What to use in place of packages apps often reach for. */
const INSTEAD: [RegExp, string][] = [
  [/^(axios|ky|swr|@tanstack\/react-query)/, "Use fetch, or useQuery from @lineform/sdk/react for the app's own data."],
  [/^react-router/, "Use Navigator and TabBar from @lineform/ui to move between screens."],
  [/^(framer-motion|motion|gsap)/, "Use CSS transitions; the kit's Sheet, SwipeRow and Navigator already move."],
  [/^(moment|dayjs|luxon)/, "Use date-fns."],
  [/^(zustand|redux|@reduxjs\/toolkit|jotai)/, "Use React state, and useQuery for data."],
  [/^(react-icons|@heroicons\/|@radix-ui\/react-icons)/, "Use lucide-react."],
  [/^(@radix-ui\/|@\/components\/ui|@headlessui\/|vaul|sonner)/, "Use the controls in @lineform/ui."],
  [/^(chart\.js|react-chartjs-2|d3|victory)/, "Use recharts."],
  [/^(uuid|nanoid)/, "Leave the id out and Lineform makes one, or use crypto.randomUUID()."],
  [/^(firebase|@supabase\/)/, "Lineform is the database: use lineform.data."],
];
function instead(specifier: string) {
  const hit = INSTEAD.find(([p]) => p.test(specifier));
  return hit ? ` ${hit[1]}` : "";
}

const SNAP_LOADERS: Record<string, "js" | "ts" | "tsx" | "json"> = { ts: "ts", tsx: "tsx", json: "json" };

function virtualFs(snapshot: Snapshot, sources: Map<string, string>, candidates: string[], runtime: boolean, allow: Set<string>, kind: "app" | "card" | "server" = "app"): Plugin {
  const pure = new Set(snapshot.sideEffectFree);
  const snap = (p: string) => ({ path: p, namespace: "snap", sideEffects: !pure.has(p) });
  return {
    name: "lineform-virtual-fs",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        // Shared runtime: these come from the shell, for the app and for libraries alike (one React, one SDK). The app's
        // code lives in assets/, so the runtime is one level up.
        const shared = runtime ? RUNTIME_MODULES[args.path] : undefined;
        if (shared) return { path: `../_runtime/${RUNTIME_MAJOR}/${shared}.js`, external: true };
        // Fonts and pictures written into the CSS (the apps' security policy allows them).
        if (args.kind === "url-token" && args.path.startsWith("data:")) return { path: args.path, external: true };
        if (args.namespace === "snap") {
          const hit = snapshot.resolve[`${args.importer}\0${args.kind}\0${args.path}`];
          return hit ? snap(hit) : { errors: [{ text: `Internal: unresolved "${args.path}" in ${args.importer}` }] };
        }
        if (args.path.startsWith(".") || args.path.startsWith("/")) {
          const base = args.path.startsWith("/") ? args.path : joinPath(dirname(args.importer), args.path);
          const found = RESOLVE_SUFFIXES.map((s) => base + s).find((p) => sources.has(p));
          return found
            ? { path: found, namespace: "app" }
            : { errors: [{ text: `Can't find "${args.path}" imported from ${args.importer.slice(1) || "entry"}` }] };
        }
        if (!allow.has(args.path)) {
          const list = kind === "card" ? CARD_IMPORTS : kind === "server" ? SERVER_IMPORTS : ALLOWED_IMPORTS;
          const what = kind === "card" ? "cards" : kind === "server" ? "an app's server" : "Lineform apps";
          return { errors: [{ text: `"${args.path}" isn't available to ${what} (imported from ${args.importer.slice(1)}).${instead(args.path)} Allowed imports: ${list.join(", ")}` }] };
        }
        return snap(snapshot.bare[args.path]!);
      });

      b.onLoad({ filter: /.*/, namespace: "snap" }, (args) => ({
        contents: snapshot.files[args.path],
        loader: SNAP_LOADERS[args.path.slice(args.path.lastIndexOf(".") + 1)] ?? "js",
      }));

      b.onLoad({ filter: /.*/, namespace: "app" }, async (args) => {
        const contents = sources.get(args.path)!;
        const ext = args.path.slice(args.path.lastIndexOf(".") + 1) as "ts" | "tsx" | "js" | "jsx" | "css" | "json";
        if (ext === "css" && /@import\s+["']tailwindcss["']/.test(contents)) {
          return { contents: await compileTailwind(snapshot, contents, candidates), loader: "css" };
        }
        return { contents, loader: ext };
      });
    },
  };
}

async function compileTailwind(snapshot: Snapshot, css: string, candidates: string[]) {
  const compiler = await compile(css, {
    base: "/",
    loadStylesheet: async (id, base) => {
      const content = snapshot.tailwind[id];
      if (content === undefined) throw new Error(`Can't load stylesheet "${id}"`);
      return { path: id, base, content };
    },
  });
  return compiler.build(candidates);
}

// Tailwind's native scanner isn't available in a browser. Over-collecting is fine: invalid candidates are ignored.
function tailwindCandidates(sources: Map<string, string>) {
  const out = new Set<string>();
  for (const [path, content] of sources) {
    if (!/\.(tsx|ts|jsx|js|html)$/.test(path)) continue;
    for (const token of content.split(/[\s"'`]+/)) {
      if (!token) continue;
      out.add(token);
      for (const part of token.split(/[{}()<>=,;]+/)) if (part) out.add(part);
    }
  }
  return [...out].sort();
}

function renderIndexHtml(source: string | undefined, js: string | undefined, css: string | undefined) {
  const html =
    source ??
    `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" /></head><body><div id="root"></div></body></html>`;
  // Relative URLs: bundles are served under a per-launch path prefix. The base styles come first (lowest priority).
  const tags = [`<style>${BASE_CSS}</style>`, css && `<link rel="stylesheet" href="${css}">`, js && `<script type="module" src="${js}"></script>`]
    .filter(Boolean)
    .join("\n    ");
  const viewport = `<meta name="viewport" content="${VIEWPORT}" />`;
  const withViewport = /<meta\s+name=["']viewport["'][^>]*>/i.test(html)
    ? html.replace(/<meta\s+name=["']viewport["'][^>]*>/i, viewport)
    : html.replace("<head>", `<head>\n    ${viewport}`);
  return withViewport.replace(/<script\b[^>]*\bsrc=["']\/?src\/[^"']*["'][^>]*>\s*<\/script>\s*/g, "").replace("</head>", `  ${tags}\n  </head>`);
}

type Message = { text: string; location?: { file: string; line: number; column: number } | null };

function formatMessage(m: Message) {
  const loc = m.location && !m.location.file.startsWith("snap:") ? `${m.location.file.replace(/^app:\//, "")}:${m.location.line}:${m.location.column}: ` : "";
  // esbuild names the file inside the snapshot, which says nothing to whoever wrote the import.
  const icon = m.text.match(/^No matching export in ".*lucide-react.*" for import "(\w+)"/)?.[1];
  return loc + (icon ? `lucide-react has no icon called "${icon}". Use one that exists.` : m.text);
}

function dirname(p: string) {
  return p.slice(0, p.lastIndexOf("/")) || "/";
}

function joinPath(dir: string, rel: string) {
  const parts = dir.split("/").filter(Boolean);
  for (const seg of rel.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  return "/" + parts.join("/");
}
