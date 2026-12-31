// App source → static bundle, entirely in memory. No filesystem or Node APIs: the CLI runs it with native esbuild,
// the web shell with esbuild-wasm. Both resolve dependencies from the same snapshot, so output is byte-identical.
import { contentTypeFor, LOCK_FILE, manifestWarnings, MAX_BUNDLE_BYTES, MAX_BUNDLE_FILE_BYTES, MAX_BUNDLE_FILES, SERVER_FILE, sha256Hex, sourceAdvice, validateSource, type FileEntry, type Manifest } from "@lineform/contracts";
import type { Plugin, PluginBuild } from "esbuild-wasm";
import { compile } from "tailwindcss";
import { CARD_FILE } from "@lineform/contracts";
import { ALLOWED_IMPORTS, CARD_ENTRIES, CARD_IMPORTS, DEFINE, NPM_DEFINE, NPM_PRELUDE, RUNTIME_MAJOR, RUNTIME_MODULES, SERVER_ENTRIES, SERVER_IMPORTS, SERVER_TARGET, TARGET } from "./config";
import { FILES_CODE, FILES_MODULE, makeFiles, type Files } from "./files";
import { BASE_CSS, VIEWPORT } from "./native-feel";
import { isNodeOnly, isPackageName, NpmError, openPackages, parseLock, splitSpecifier, type Npm, type NpmOptions, type PackageInfo } from "./npm";

type Esbuild = { build: PluginBuild["esbuild"]["build"] };

export type Snapshot = {
  version: 1;
  bare: Record<string, string>; // allowed specifier → snapshot path
  resolve: Record<string, string>; // `${importer}\0${kind}\0${specifier}` → snapshot path
  files: Record<string, string>;
  sideEffectFree: string[]; // files whose package declares "sideEffects": false
  tailwind: Record<string, string>; // stylesheet id → css
  versions?: Record<string, string>; // library → its version, for the ones apps may import
};

export type BuildResult =
  | {
      ok: true;
      files: Record<string, Uint8Array>;
      filesJson: FileEntry[];
      manifest: Manifest;
      runtime: string | null;
      warnings: string[];
      /** What lineform.lock.json should be (ADR-042), to keep with the source. Null: the app uses no npm packages, so no file. */
      lock: string | null;
      /** The npm packages the app uses, biggest first. */
      packages: PackageInfo[];
    }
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
  /** Where npm packages are kept between builds, and how to reach npm. */
  npm?: NpmOptions;
};

export async function build(esbuild: Esbuild, snapshot: Snapshot, input: Record<string, string>, options: BuildOptions = {}): Promise<BuildResult> {
  const checked = validateSource(input);
  if (!checked.ok) return { ok: false, errors: checked.errors, warnings: [] };

  // Internally every app path is absolute ("/src/App.tsx").
  const sources = new Map(Object.entries(input).map(([p, c]) => [`/${p}`, c]));
  const candidates = tailwindCandidates(sources);

  const wanted = await wantedPackages(esbuild, snapshot, sources, checked.manifest);
  let npm: Npm | null = null;
  const bundle = async (npm: Npm | null) => {
    const beside = makeFiles();
    const result = await esbuild.build({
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
      define: npm ? NPM_DEFINE : DEFINE,
      ...(npm && { banner: { js: NPM_PRELUDE } }),
      metafile: true,
      logLevel: "silent",
      plugins: [virtualFs(snapshot, sources, candidates, options.runtime ?? false, allowed, "app", npm, beside)],
    });
    return { ...result, ...(await buildBeside(esbuild, snapshot, sources, npm, beside, result.outputFiles)) };
  };
  let result;
  try {
    const open = (extra?: Map<string, string>) => openPackages(wanted, checked.manifest.packages ?? {}, npm?.lock ?? parseLock(input[LOCK_FILE]), options.npm ?? {}, extra);
    if (wanted.size) npm = await open();
    // A package may need one it only calls optional. That shows when it's used, so add it and go again.
    for (const extra = new Map<string, string>(); ; ) {
      try {
        result = await bundle(npm);
        break;
      } catch (e) {
        const more = [...(npm?.needsPeer ?? [])].filter(([n]) => !extra.has(n));
        if (!more.length) throw e;
        for (const [n, range] of more) extra.set(n, range);
        npm = await open(extra);
      }
    }
  } catch (e) {
    if (e instanceof NpmError) return { ok: false, errors: [whereImported(sources, [...wanted.keys()].find((n) => e.message.includes(n))) + e.message], warnings: [] };
    const errors = (e as { errors?: Message[] }).errors ?? [{ text: String(e) }];
    return { ok: false, errors: npm ? packageErrors(npm, sources, errors) : errors.map(formatMessage), warnings: [] };
  }

  const files: Record<string, Uint8Array> = {};
  for (const out of result.outputFiles) files[out.path.replace(/^\/out\//, "")] = out.contents;
  const js = Object.keys(files).find((p) => p.endsWith(".js"));
  const css = Object.keys(files).find((p) => p.endsWith(".css"));
  for (const [name, bytes] of result.beside) files[`assets/${name}`] = bytes;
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
  const packages = npm ? npm.sizes({ ...result.metafile.outputs, ...result.besideOutputs }) : [];
  const tooBig = filesJson.find((f) => f.size > MAX_BUNDLE_FILE_BYTES);
  if (tooBig && packages.length) {
    const biggest = packages.slice(0, 3).map((p) => `${p.name} (${Math.round(p.bytes / 1024)} KB)`).join(", ");
    return { ok: false, errors: [`The app is ${(tooBig.size / 1024 / 1024).toFixed(1)} MB, and the limit is 5 MB. The biggest packages: ${biggest}. Import only the parts you use, or use a smaller one.`], warnings: [] };
  }
  const total = filesJson.reduce((n, f) => n + f.size, 0);
  if (tooBig || total > MAX_BUNDLE_BYTES || filesJson.length > MAX_BUNDLE_FILES) {
    const biggest = [...filesJson].sort((a, b) => b.size - a.size).slice(0, 3).map((f) => `${f.path} (${(f.size / 1024 / 1024).toFixed(1)} MB)`).join(", ");
    return { ok: false, errors: [`The app is ${(total / 1024 / 1024).toFixed(1)} MB in ${filesJson.length} files. The limits are 10 MB, 5 MB for one file and 100 files. The biggest: ${biggest}.`], warnings: [] };
  }
  const used = Object.values({ ...result.metafile.outputs, ...result.besideOutputs }).flatMap((o) => Object.entries(o.inputs)).filter(([p, i]) => p.startsWith("npm:") && i.bytesInOutput > 0).map(([p]) => p.slice(4));
  const warnings = [
    ...manifestWarnings(checked.manifest),
    ...(server.js ? [] : Object.entries(checked.manifest.collections).filter(([, c]) => c.write === "server").map(([name]) => `lineform.json: only the app's server can write "${name}", and this app has no server/index.ts, so nothing can`)),
    ...[...result.warnings, ...result.besideWarnings].filter((w) => !w.location?.file.startsWith("npm:")).map(formatMessage), // nobody can fix what's inside a package
    ...(npm?.warnings(used) ?? []).map((w) => (cantWork(w.split(":")[0]!) ? `${w} ${cantWork(w.split(":")[0]!)}` : w)),
    ...sourceAdvice(input, checked.manifest),
  ];
  return { ok: true, files, filesJson, manifest: checked.manifest, runtime: options.runtime ? RUNTIME_MAJOR : null, warnings, lock: npm ? `${JSON.stringify(npm.lock, null, 2)}\n` : null, packages };
}

/** Builds the workers and collects the files the code asks for by address (ADR-051), and what those ask for in turn. */
async function buildBeside(esbuild: Esbuild, snapshot: Snapshot, sources: Map<string, string>, npm: Npm | null, files: Files, main: { path: string; contents: Uint8Array }[]) {
  const decoder = new TextDecoder();
  const beside = new Map<string, Uint8Array>();
  const besideOutputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }> = {};
  const besideWarnings: Message[] = [];
  // Unused parts of libraries are dropped from the code, and what only they asked for shouldn't be kept either.
  const code = main.filter((f) => f.path.endsWith(".js")).map((f) => decoder.decode(f.contents));
  for (let i = 0; i < code.length; i++)
    for (const job of [...files.jobs.values()]) {
      if (beside.has(job.name) || !code[i]!.includes(job.name)) continue;
      if ("bytes" in job) {
        beside.set(job.name, job.bytes);
        besideOutputs[job.name] = { inputs: { [`npm:${job.from}`]: { bytesInOutput: job.bytes.byteLength } } };
        continue;
      }
      const building = esbuild.build({
        entryPoints: [`${WORKER_ENTRY}${job.worker.namespace}:${job.worker.path}`],
        bundle: true,
        write: false,
        outdir: "/out",
        entryNames: "worker",
        format: "iife",
        platform: "browser",
        target: TARGET,
        jsx: "automatic",
        minify: true,
        legalComments: "eof",
        // A plain script has no import.meta; the code that starts it says where it is (files.ts).
        define: { ...(npm ? NPM_DEFINE : DEFINE), "import.meta.url": "self.__lineformBase" },
        metafile: true,
        logLevel: "silent",
        // Not the shared runtime: a worker has no page to draw on, so it's rare for one to want React.
        plugins: [virtualFs(snapshot, sources, [], false, allowed, "app", npm, files)],
      });
      // A library's worker that can't be built shouldn't stop an app that may never start it.
      const result = await building.catch((e) => {
        if (job.worker.namespace === "app") throw e;
        const root = npm!.rootOf(job.worker.path.split("!/")[0]!);
        besideWarnings.push({ text: `${root}: its background worker can't be built for apps (${(e as { errors?: Message[] }).errors?.[0]?.text ?? e}). If something in it doesn't work, this is why.` });
        return null;
      });
      if (!result) {
        files.jobs.delete(job.name);
        continue;
      }
      const js = result.outputFiles.find((f) => f.path.endsWith(".js"))!;
      beside.set(job.name, js.contents);
      besideOutputs[job.name] = Object.values(result.metafile.outputs)[0]!;
      besideWarnings.push(...result.warnings);
      code.push(decoder.decode(js.contents));
    }
  return { beside, besideOutputs, besideWarnings };
}
const WORKER_ENTRY = "lineform-worker:";

// --- npm packages (ADR-042) ---

const IMPORT_LIKE = /(?:\bfrom|\bimport|\bimport\s*\(|\brequire\s*\(|@import(?:\s+url\()?)\s*["']([^"'./][^"']*)["']/g;
const OURS = /^(react|react-dom|@lineform\/[^/]+|tailwindcss)(\/|$)/;

/** The npm packages the app's code uses (not the ones that come with Lineform), and the version lineform.json asks for. */
async function wantedPackages(esbuild: Esbuild, snapshot: Snapshot, sources: Map<string, string>, manifest: Manifest) {
  const pinned = manifest.packages ?? {};
  const fromNpm = (s: string) => !OURS.test(s) && isPackageName(splitSpecifier(s)[0]) && !isNodeOnly(s) && (!allowed.has(s) || Object.hasOwn(pinned, splitSpecifier(s)[0]));
  const wanted = new Map<string, string | undefined>();
  // Most apps have none, and reading the text is enough to know.
  if (![...sources.values()].some((text) => [...text.matchAll(IMPORT_LIKE)].some(([, s]) => fromNpm(s!)))) return wanted;
  // Then let esbuild say which are real: not in a comment, only a type, or in a file nothing uses.
  await esbuild
    .build({
      entryPoints: ["/src/main.tsx"],
      bundle: true,
      write: false,
      outdir: "/out",
      format: "esm",
      jsx: "automatic",
      logLevel: "silent",
      plugins: [
        {
          name: "lineform-find-packages",
          setup(b) {
            b.onResolve({ filter: /.*/ }, (args) => {
              const found = appFile(sources, args.importer, args.path);
              if (found) return { path: found, namespace: "app" };
              if (args.kind !== "url-token" && !/^[./]/.test(args.path) && fromNpm(args.path)) {
                const [name] = splitSpecifier(args.path);
                wanted.set(name, pinned[name] ?? snapshot.versions?.[name]);
              }
              return { path: args.path, external: true };
            });
            b.onLoad({ filter: /.*/, namespace: "app" }, (args) => ({ contents: sources.get(args.path)!, loader: extensionOf(args.path) }));
          },
        },
      ],
    })
    .catch(() => {}); // the real build reports mistakes in the code
  return wanted;
}

/** "src/App.tsx:3:1: " for the line that imports a package, or nothing. */
function whereImported(sources: Map<string, string>, name: string | undefined) {
  if (!name) return "";
  for (const [file, text] of sources) {
    if (!/\.([jt]sx?|css)$/.test(file)) continue;
    const lines = text.split("\n");
    const i = lines.findIndex((l) => !/^\s*(\/\/|\*)/.test(l) && [`"${name}"`, `'${name}'`, `"${name}/`, `'${name}/`].some((s) => l.includes(s)));
    if (i >= 0) return `${file.slice(1)}:${i + 1}:1: `;
  }
  return "";
}

/** What to use in place of packages that can't work in an app. */
const CANT_WORK: [RegExp, string][] = [
  [/^(pg|postgres|mysql2?|mongodb|mongoose|sqlite3|sql\.js|better-sqlite3|redis|ioredis|knex|sequelize|typeorm|drizzle-orm|@prisma\/.*|prisma)$/, "Lineform is the database: use lineform.data."],
  [/^(express|fastify|koa|hono|socket\.io|ws)$/, "For code that runs on a server, use server/index.ts. Apps already update live."],
  [/^(sharp|jimp|canvas|node-canvas)$/, "Use a <canvas> to change pictures."],
  [/^(node-fetch|got|request|undici|superagent)$/, "Use fetch."],
  [/^(dotenv|nodemailer|jsonwebtoken|bcrypt)$/, 'Keys and secrets can\'t be in an app. Use "services" in lineform.json.'],
  [/^(ajv|joi)$/, "Use zod."],
  [/^(next|next-.*|@remix-run\/.*|gatsby|nuxt)$/, "Apps have no pages or server rendering. Use Navigator from @lineform/ui to move between screens."],
  [/^(react-native|react-native-.*|expo|expo-.*|@react-native.*)$/, "Lineform apps are React for the web. Use the controls in @lineform/ui."],
  [/^(fs-extra|glob|chokidar|rimraf|execa)$/, "Apps can't use files on the device. Use lineform.data."],
];

const cantWork = (name: string) => CANT_WORK.find(([p]) => p.test(name))?.[1];

/** One clear message per package that can't be used, at the line that imports it, instead of one per file inside it. */
function packageErrors(npm: Npm, sources: Map<string, string>, messages: Message[]) {
  const out = new Set<string>();
  for (const m of messages) {
    const file = m.location?.file ?? "";
    if (!file.startsWith("npm:")) {
      out.add(formatMessage(m));
      continue;
    }
    const root = npm.rootOf(file.slice(4, file.indexOf("!/")));
    if (npm.needsNode.has(root)) continue;
    out.add(`${whereImported(sources, root)}"${root}" doesn't work in an app: ${m.text}.${cantWork(root) ? ` ${cantWork(root)}` : ""}`);
  }
  for (const [root, parts] of npm.needsNode)
    out.add(`${whereImported(sources, root)}"${root}" can't run in an app: it's made for Node and needs ${[...parts].slice(0, 4).join(", ")}, which phones and browsers don't have. ${cantWork(root) ?? "Look for a version made for browsers."}`);
  return [...out];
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

/** What to use in place of packages people often reach for, in cards and servers, which only have what comes with Lineform. */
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

const extensionOf = (path: string) => path.slice(path.lastIndexOf(".") + 1) as "ts" | "tsx" | "js" | "jsx" | "css" | "json";

/** The app's own file that "./x" or "/src/x" means. */
function appFile(sources: Map<string, string>, importer: string, specifier: string) {
  if (!/^[./]/.test(specifier)) return undefined;
  const base = specifier.startsWith("/") ? specifier : joinPath(dirname(importer), specifier);
  return RESOLVE_SUFFIXES.map((s) => base + s).find((p) => sources.has(p));
}

const SNAP_LOADERS: Record<string, "js" | "ts" | "tsx" | "json"> = { ts: "ts", tsx: "tsx", json: "json" };

function virtualFs(snapshot: Snapshot, sources: Map<string, string>, candidates: string[], runtime: boolean, allow: Set<string>, kind: "app" | "card" | "server" = "app", npm: Npm | null = null, files: Files | null = null): Plugin {
  const pure = new Set(snapshot.sideEffectFree);
  const pinned = (specifier: string) => !!npm && Object.hasOwn(npm.lock.imports, splitSpecifier(specifier)[0]);
  const snap = (p: string) => ({ path: p, namespace: "snap", sideEffects: !pure.has(p) });
  return {
    name: "lineform-virtual-fs",
    setup(b) {
      /** Code with the files it asks for by address pointed at where they're kept. */
      const withFiles = async (code: string, namespace: "app" | "npm", path: string) => {
        if (!files) return { code, missing: [] };
        return files.rewrite(code, (specifier) => {
          if (namespace === "npm") {
            const hit = npm!.beside(path, specifier);
            return hit ? { namespace, path: hit, bytes: npm!.bytes(hit) } : null;
          }
          const hit = appFile(sources, path, /^[./]/.test(specifier) ? specifier : `./${specifier}`);
          return hit ? { namespace, path: hit, bytes: encoder.encode(sources.get(hit)!) } : null;
        });
      };

      b.onResolve({ filter: /.*/ }, (args) => {
        if (files && args.path === FILES_MODULE) return { path: args.path, namespace: "files" };
        if (files && args.kind === "entry-point" && args.path.startsWith(WORKER_ENTRY)) {
          const [namespace, ...path] = args.path.slice(WORKER_ENTRY.length).split(":");
          return { path: path.join(":"), namespace };
        }
        if (files && npm && args.path.endsWith("?url") && !(args.namespace === "app" && /^[./]/.test(args.path))) {
          const hit = npm.resolve(args.namespace === "npm" ? args.importer : null, args.path.slice(0, -4), args.kind);
          if (hit) return hit.namespace === "npm" ? { path: hit.path, namespace: "npm-file" } : hit;
        }
        // Shared runtime: these come from the shell, for the app and for libraries alike (one React, one SDK). The app's
        // code lives in assets/, so the runtime is one level up.
        if (args.namespace === "shared") return { path: args.path, external: true };
        const shared = runtime && Object.hasOwn(RUNTIME_MODULES, args.path) ? RUNTIME_MODULES[args.path] : undefined;
        if (shared) {
          const url = `../_runtime/${RUNTIME_MAJOR}/${shared}.js`;
          // There's no require() where apps run, so older libraries get it through a module that imports it.
          return args.kind === "require-call" ? { path: url, namespace: "shared" } : { path: url, external: true };
        }
        // Fonts and pictures written into the CSS (the apps' security policy allows them).
        if (args.kind === "url-token" && /^(data:|#)/.test(args.path)) return { path: args.path, external: true };
        if (args.namespace === "snap") {
          const hit = snapshot.resolve[`${args.importer}\0${args.kind}\0${args.path}`];
          return hit ? snap(hit) : { errors: [{ text: `Internal: unresolved "${args.path}" in ${args.importer}` }] };
        }
        const inPackage = args.namespace === "npm";
        if (args.path === "react/compiler-runtime" && kind === "app") return { path: args.path, namespace: "react-compiler" };
        if (npm && (inPackage || (!allow.has(args.path) || pinned(args.path)))) {
          // React and the SDK, for a package that asks: ours.
          if (inPackage && OURS.test(args.path) && snapshot.bare[args.path]) return snap(snapshot.bare[args.path]!);
          if (inPackage && /^react(-dom)?\//.test(args.path)) return { errors: [{ text: `it needs "${args.path}", which isn't part of apps` }] };
          const hit = /^[./]/.test(args.path) && !inPackage ? null : npm.resolve(inPackage ? args.importer : null, args.path, args.kind);
          if (hit) return hit;
        }
        if (args.path.startsWith(".") || args.path.startsWith("/")) {
          const found = appFile(sources, args.importer, args.path);
          return found
            ? { path: found, namespace: "app" }
            : { errors: [{ text: `Can't find "${args.path}" imported from ${args.importer.slice(1) || "entry"}` }] };
        }
        if (!allow.has(args.path)) {
          if (kind === "app") {
            const text = OURS.test(args.path)
              ? `"${args.path}" isn't part of Lineform. These are: ${ALLOWED_IMPORTS.join(", ")}`
              : isNodeOnly(args.path)
                ? `"${args.path}" is part of Node, and apps run on phones and in browsers, which don't have it.`
                : `"${args.path}" isn't a file or an npm package. For the app's own files use a path that starts with "./".`;
            return { errors: [{ text }] };
          }
          const what = kind === "card" ? "cards" : "an app's server";
          const list = kind === "card" ? CARD_IMPORTS : SERVER_IMPORTS;
          return { errors: [{ text: `"${args.path}" isn't available to ${what} (imported from ${args.importer.slice(1)}).${instead(args.path)} Allowed imports: ${list.join(", ")}` }] };
        }
        return snap(snapshot.bare[args.path]!);
      });

      b.onLoad({ filter: /.*/, namespace: "snap" }, (args) => ({
        contents: snapshot.files[args.path],
        loader: SNAP_LOADERS[args.path.slice(args.path.lastIndexOf(".") + 1)] ?? "js",
      }));

      b.onLoad({ filter: /.*/, namespace: "shared" }, (args) => ({ contents: `export * from ${JSON.stringify(args.path)};${/\/react[^/]*$/.test(args.path) ? `export { default } from ${JSON.stringify(args.path)};` : ""}`, loader: "js" }));
      b.onLoad({ filter: /.*/, namespace: "react-compiler" }, () => ({ contents: 'import * as React from "react"; export const c = React.__COMPILER_RUNTIME.c;', loader: "js" }));
      b.onLoad({ filter: /.*/, namespace: "files" }, () => ({ contents: FILES_CODE, loader: "js" }));
      b.onLoad({ filter: /.*/, namespace: "npm-file" }, async (args) => ({ contents: await files!.address(args.path, npm!.bytes(args.path)), loader: "js" }));
      b.onLoad({ filter: /.*/, namespace: "npm" }, async (args) => {
        if (files && npm!.isBeside(args.path)) return { contents: await files.address(args.path, npm!.bytes(args.path)), loader: "js" };
        const { contents, loader } = npm!.load(args.path);
        if (!["js", "jsx", "ts", "tsx"].includes(loader)) return { contents, loader };
        // What a library asks for and didn't ship is left as it was: often it's for tools other than ours.
        const { code } = await withFiles(typeof contents === "string" ? contents : new TextDecoder().decode(contents), "npm", args.path);
        return { contents: code, loader };
      });
      b.onLoad({ filter: /.*/, namespace: "npm-none" }, () => ({ contents: "", loader: "js" }));
      b.onLoad({ filter: /.*/, namespace: "npm-missing" }, (args) => ({ contents: `throw new Error(${JSON.stringify(`"${args.path}" isn't available in this app`)});`, loader: "js" }));

      b.onLoad({ filter: /.*/, namespace: "app" }, async (args) => {
        const contents = sources.get(args.path)!;
        const ext = extensionOf(args.path);
        if (ext === "css" && /@import\s+["']tailwindcss["']/.test(contents)) {
          return { contents: await compileTailwind(snapshot, contents, candidates, npm), loader: "css" };
        }
        if (ext === "css" || ext === "json") return { contents, loader: ext };
        const { code, missing } = await withFiles(contents, "app", args.path);
        const warnings = missing.map(({ specifier, index }) => {
          const before = contents.slice(0, index).split("\n");
          return { text: `There's no "${specifier}" here, so this address leads nowhere`, location: { file: args.path, line: before.length, column: before.at(-1)!.length, lineText: contents.split("\n")[before.length - 1]! } };
        });
        return { contents: code, loader: ext, warnings };
      });
    },
  };
}

const TAILWIND_CSS = /@(theme|utility|custom-variant|variant|apply|plugin|source|import\s+["']tailwindcss)\b/;

async function compileTailwind(snapshot: Snapshot, css: string, candidates: string[], npm: Npm | null) {
  // A package's stylesheet goes to Tailwind only if it's written for it. Any other is left to esbuild, which brings its pictures along.
  const plain: string[] = [];
  const rest = css.replace(/@import\s+(["'])([^"'./][^"':]*)\1[^;]*;/g, (whole, _q, id: string) => {
    if (/^tailwindcss(\/|$)/.test(id)) return whole;
    const sheet = npm?.stylesheet(null, id);
    if (!sheet || TAILWIND_CSS.test(sheet.text)) return whole;
    plain.push(whole);
    return "";
  });
  const compiler = await compile(rest, {
    base: "/",
    loadStylesheet: async (id, base) => {
      const content = snapshot.tailwind[id];
      if (content !== undefined) return { path: id, base, content };
      const sheet = npm?.stylesheet(base === "/" ? null : base, id);
      if (!sheet) throw new Error(`Can't load stylesheet "${id}"`);
      return { path: sheet.path, base: sheet.path, content: sheet.text }; // its own @imports are looked up from there
    },
    loadModule: async (id) => {
      throw new Error(`Tailwind plugins ("${id}") don't work in Lineform apps. Write the styles in src/index.css.`);
    },
  });
  return [...plain, compiler.build(candidates)].join("\n");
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
