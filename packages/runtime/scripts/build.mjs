// The shared runtime (ADR-028): React, react-dom, the SDK and the UI kit as ES modules under dist/<major>/, one module
// per import an app may use, with shared chunks, so every library exists exactly once (React breaks with two copies).
// Apps built with `runtime` import these by relative URL (../_runtime/<major>/<name>.js) instead of bundling them.
// Shells serve them from their own copy: the web shell's static files, the iPhone hub's app bundle.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import * as esbuild from "esbuild";

export const RUNTIME_MAJOR = "1";
// import specifier → module file name. Keep in sync with packages/builder/src/config.ts (RUNTIME_MODULES).
const MODULES = {
  react: "react",
  "react/jsx-runtime": "react-jsx-runtime",
  "react-dom": "react-dom",
  "react-dom/client": "react-dom-client",
  "@lineform/sdk": "lineform-sdk",
  "@lineform/sdk/react": "lineform-sdk-react",
  "@lineform/ui": "lineform-ui",
};

const root = path.resolve(import.meta.dirname, "..");
const require = createRequire(path.join(root, "package.json"));
const out = path.join(root, "dist", RUNTIME_MAJOR);
const entries = path.join(root, ".entries");
rmSync(out, { recursive: true, force: true });
rmSync(entries, { recursive: true, force: true });
mkdirSync(entries, { recursive: true });

// React's packages are CommonJS, so their named exports must be listed for an ES module to re-export them.
const cjs = new Set(["react", "react/jsx-runtime", "react-dom", "react-dom/client"]);
for (const [specifier, name] of Object.entries(MODULES)) {
  let source;
  if (cjs.has(specifier)) {
    process.env.NODE_ENV = "production";
    const names = Object.keys(require(specifier)).filter((k) => k !== "default" && /^[A-Za-z_$][\w$]*$/.test(k));
    source = `import * as m from ${JSON.stringify(specifier)};\nexport default m.default ?? m;\nexport const { ${names.join(", ")} } = m;\n`;
  } else {
    source = `export * from ${JSON.stringify(specifier)};\n`;
  }
  writeFileSync(path.join(entries, `${name}.js`), source);
}

const result = await esbuild.build({
  entryPoints: Object.values(MODULES).map((name) => path.join(entries, `${name}.js`)),
  absWorkingDir: root,
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "browser",
  target: ["safari16.4"],
  minify: true,
  legalComments: "eof",
  outdir: out,
  entryNames: "[name]",
  chunkNames: "chunks/[name]-[hash]",
  define: { "process.env.NODE_ENV": '"production"' },
  metafile: true,
  logLevel: "warning",
});
rmSync(entries, { recursive: true, force: true });

// manifest.json: every file with its hash, so shells that keep their own copy (the iPhone hub) can tell when it changed
// and fetch exactly this set. `id` changes whenever any file does.
const files = Object.keys(result.metafile.outputs)
  .map((p) => path.relative(out, path.join(root, p)))
  .sort()
  .map((p) => {
    const data = readFileSync(path.join(out, p));
    return { path: p, sha256: createHash("sha256").update(data).digest("hex"), size: data.length };
  });
const id = createHash("sha256").update(files.map((f) => f.path + f.sha256).join("\n")).digest("hex").slice(0, 16);
writeFileSync(path.join(out, "manifest.json"), JSON.stringify({ major: RUNTIME_MAJOR, id, files }, null, 2));
const bytes = Object.values(result.metafile.outputs).reduce((n, o) => n + o.bytes, 0);
console.log(`runtime ${RUNTIME_MAJOR}: ${Object.keys(result.metafile.outputs).length} files, ${(bytes / 1024).toFixed(0)} KB`);
