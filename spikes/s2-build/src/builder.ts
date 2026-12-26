// Source snapshot → static bundle, entirely in memory. No filesystem or Node APIs, so it can run in a Worker.
// The caller passes an initialized esbuild (native or wasm) and the dependency snapshot.
import type { Plugin, PluginBuild } from "esbuild-wasm";
import { compile } from "tailwindcss";
import { z } from "zod";
import { ALLOWED_IMPORTS, DEFINE, TARGET } from "./config";

type Esbuild = { build: PluginBuild["esbuild"]["build"] };

export type Snapshot = {
  version: 1;
  bare: Record<string, string>; // allowed specifier → snapshot path
  resolve: Record<string, string>; // `${importer}\0${kind}\0${specifier}` → snapshot path
  files: Record<string, string>;
  sideEffectFree: string[]; // files whose package declares "sideEffects": false
  tailwind: Record<string, string>; // stylesheet id → css
};

export type FileEntry = { path: string; sha256: string; size: number; contentType: string };

export type BuildResult =
  | {
      ok: true;
      files: Record<string, Uint8Array>;
      filesJson: FileEntry[];
      manifest: Manifest;
      warnings: string[];
      timings: Record<string, number>;
      inputBytes: Record<string, number>; // bytes each input contributed to the output
    }
  | { ok: false; errors: string[]; warnings: string[] };

const Manifest = z
  .object({
    name: z.string().min(1).max(40),
    icon: z.string().max(40).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    collections: z.record(
      z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, "Collection names must be lowercase letters, digits and _"),
      z.object({ access: z.enum(["private", "shared", "collect", "readonly"]) }).strict(),
    ),
  })
  .strict();
type Manifest = z.infer<typeof Manifest>;

const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const ROOT_FILES = new Set(["lineform.json", "index.html"]);
const SOURCE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".css", ".json"];
const RESOLVE_SUFFIXES = ["", ".tsx", ".ts", ".jsx", ".js", "/index.tsx", "/index.ts", "/index.js"];
const allowed = new Set<string>(ALLOWED_IMPORTS);
const encoder = new TextEncoder();

export async function build(esbuild: Esbuild, snapshot: Snapshot, input: Record<string, string>): Promise<BuildResult> {
  const t0 = performance.now();
  const errors = validateSource(input);
  if (errors.length) return { ok: false, errors, warnings: [] };

  // Internally every app path is absolute ("/src/App.tsx").
  const sources = new Map(Object.entries(input).map(([p, c]) => [`/${p}`, c]));

  const parsed = Manifest.safeParse(safeJson(sources.get("/lineform.json")!));
  if (!parsed.success) return { ok: false, errors: [`lineform.json: ${z.prettifyError(parsed.error)}`], warnings: [] };
  if (!sources.has("/src/main.tsx")) return { ok: false, errors: ["Missing entry point src/main.tsx"], warnings: [] };

  const candidates = tailwindCandidates(sources);
  const timings: Record<string, number> = {};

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
      define: DEFINE,
      logLevel: "silent",
      metafile: true,
      plugins: [virtualFs(snapshot, sources, candidates, timings)],
    });
  } catch (e) {
    const failure = e as { errors?: { text: string; location?: { file: string; line: number; column: number } | null }[] };
    return { ok: false, errors: (failure.errors ?? [{ text: String(e) }]).map(formatMessage), warnings: [] };
  }
  timings.esbuildMs = performance.now() - t0 - (timings.tailwindMs ?? 0);

  const files: Record<string, Uint8Array> = {};
  for (const out of result.outputFiles) files[out.path.replace(/^\/out\//, "")] = out.contents;
  const js = Object.keys(files).find((p) => p.endsWith(".js"));
  const css = Object.keys(files).find((p) => p.endsWith(".css"));
  files["index.html"] = encoder.encode(renderIndexHtml(sources.get("/index.html"), js, css));

  const filesJson = await Promise.all(
    Object.entries(files)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(async ([path, data]) => ({ path, sha256: await sha256(data), size: data.byteLength, contentType: contentType(path) })),
  );
  timings.totalMs = performance.now() - t0;

  const inputBytes: Record<string, number> = {};
  for (const out of Object.values(result.metafile!.outputs))
    for (const [p, i] of Object.entries(out.inputs)) inputBytes[p] = (inputBytes[p] ?? 0) + i.bytesInOutput;

  return { ok: true, files, filesJson, manifest: parsed.data, warnings: result.warnings.map(formatMessage), timings, inputBytes };
}

function validateSource(input: Record<string, string>): string[] {
  const errors: string[] = [];
  let bytes = 0;
  for (const [path, content] of Object.entries(input)) {
    bytes += content.length;
    const bad = path.startsWith("/") || path.split("/").some((seg) => seg === ".." || seg === "." || seg === "");
    if (bad) errors.push(`Invalid path "${path}": paths must be relative, with no "." or ".." segments`);
    else if (!ROOT_FILES.has(path) && !(path.startsWith("src/") && SOURCE_EXTENSIONS.some((e) => path.endsWith(e))))
      errors.push(`Unsupported file "${path}": only lineform.json, index.html and src/**/*.{${SOURCE_EXTENSIONS.map((e) => e.slice(1)).join(",")}}`);
  }
  if (bytes > MAX_SOURCE_BYTES) errors.push(`Source is ${(bytes / 1024 / 1024).toFixed(1)} MB; the limit is 2 MB`);
  if (!("lineform.json" in input)) errors.push("Missing lineform.json");
  return errors;
}

function virtualFs(snapshot: Snapshot, sources: Map<string, string>, candidates: string[], timings: Record<string, number>): Plugin {
  const pure = new Set(snapshot.sideEffectFree);
  const snap = (p: string) => ({ path: p, namespace: "snap", sideEffects: !pure.has(p) });
  return {
    name: "lineform-virtual-fs",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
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
        if (!allowed.has(args.path)) {
          return {
            errors: [
              {
                text: `"${args.path}" isn't available to Lineform apps (imported from ${args.importer.slice(1)}). ` +
                  `Allowed imports: ${ALLOWED_IMPORTS.join(", ")}`,
              },
            ],
          };
        }
        return snap(snapshot.bare[args.path]!);
      });

      b.onLoad({ filter: /.*/, namespace: "snap" }, (args) => ({
        contents: snapshot.files[args.path],
        loader: args.path.endsWith(".json") ? "json" : "js",
      }));

      b.onLoad({ filter: /.*/, namespace: "app" }, async (args) => {
        const contents = sources.get(args.path)!;
        const ext = args.path.slice(args.path.lastIndexOf(".") + 1) as "ts" | "tsx" | "js" | "jsx" | "css" | "json";
        if (ext === "css" && /@import\s+["']tailwindcss["']/.test(contents)) {
          const t = performance.now();
          const css = await compileTailwind(snapshot, contents, candidates);
          timings.tailwindMs = (timings.tailwindMs ?? 0) + performance.now() - t;
          return { contents: css, loader: "css" };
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

// Tailwind's native scanner isn't available here. Over-collecting is fine: invalid candidates are ignored.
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
  return [...out];
}

function renderIndexHtml(source: string | undefined, js: string | undefined, css: string | undefined) {
  const html =
    source ??
    `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" /></head><body><div id="root"></div></body></html>`;
  const tags = [css && `<link rel="stylesheet" href="/${css}">`, js && `<script type="module" src="/${js}"></script>`]
    .filter(Boolean)
    .join("\n    ");
  return html.replace(/<script\b[^>]*\bsrc=["']\/src\/[^"']*["'][^>]*>\s*<\/script>\s*/g, "").replace("</head>", `  ${tags}\n  </head>`);
}

function formatMessage(m: { text: string; location?: { file: string; line: number; column: number } | null }) {
  const loc = m.location && !m.location.file.includes("node_modules") ? `${m.location.file.replace(/^app:\//, "")}:${m.location.line}:${m.location.column}: ` : "";
  return loc + m.text;
}

async function sha256(data: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function contentType(path: string) {
  if (path.endsWith(".html")) return "text/html; charset=utf-8";
  if (path.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (path.endsWith(".css")) return "text/css; charset=utf-8";
  return "application/octet-stream";
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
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
