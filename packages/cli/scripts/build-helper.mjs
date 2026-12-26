// Packs the helper (src/lineform.ts) into one file, dist/lineform.mjs, that runs on any computer with Node. The web shell's
// build copies it to public/ and describes the big files it fetches in lineform.json (apps/web/scripts/copy-builder-assets.mjs).
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";

const root = path.resolve(import.meta.dirname, "..");
const src = path.join(root, "src");

const client = await esbuild.build({ entryPoints: [path.join(src, "preview-client.ts")], bundle: true, write: false, format: "esm", platform: "browser", target: "es2022", minify: true });

const result = await esbuild.build({
  entryPoints: [path.join(src, "lineform.ts")],
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  target: "node18",
  minify: true,
  legalComments: "eof",
  define: { "process.env.LINEFORM_COMMAND": '"node lineform.mjs"' },
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url); globalThis.crypto ??= require('node:crypto').webcrypto; /* Node 18 has it behind a flag */" },
  logLevel: "warning",
  plugins: [
    {
      name: "helper",
      setup(b) {
        b.onResolve({ filter: /^\.\/host$/ }, (a) => (a.importer.includes(`${path.sep}local${path.sep}src`) ? { path: path.join(src, "site-host.ts") } : undefined));
        b.onResolve({ filter: /^preview-client-code$/ }, () => ({ path: "client", namespace: "client" }));
        b.onLoad({ filter: /.*/, namespace: "client" }, () => ({ contents: client.outputFiles[0].text, loader: "text" }));
      },
    },
  ],
});

const text = result.outputFiles[0].text;
const version = createHash("sha256").update(text).digest("hex").slice(0, 12);
mkdirSync(path.join(root, "dist"), { recursive: true });
writeFileSync(path.join(root, "dist/lineform.mjs"), text.replaceAll("__VERSION__", JSON.stringify(version)));
writeFileSync(path.join(root, "dist/version.json"), JSON.stringify({ version }));
console.log(`helper ${version}: ${(text.length / 1024).toFixed(0)} KB`);
