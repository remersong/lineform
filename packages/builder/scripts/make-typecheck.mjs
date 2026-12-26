// Packs src/typecheck.ts, the TypeScript compiler and its library definitions into one module: node make-typecheck.mjs <output file>.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import * as esbuild from "esbuild";

const require = createRequire(import.meta.url);
const lib = path.dirname(require.resolve("typescript-js"));
const libs = {};
const add = (name) => {
  if (libs[name]) return;
  const text = readFileSync(path.join(lib, name), "utf8");
  libs[name] = text.replace(/\/\*\*[\s\S]*?\*\//g, ""); // their documentation isn't needed
  for (const [, ref] of text.matchAll(/<reference lib="([^"]+)"/g)) add(`lib.${ref}.d.ts`);
};
["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"].forEach(add);
if (!readdirSync(lib).includes("lib.decorators.d.ts")) throw new Error("Unexpected TypeScript layout");

const out = process.argv[2];
await esbuild.build({
  stdin: {
    contents: `import { typecheck } from "./src/typecheck.ts"; const LIBS = ${JSON.stringify(libs)}; export default (files, types) => typecheck(files, types, LIBS);`,
    resolveDir: path.resolve(import.meta.dirname, ".."),
    loader: "ts",
  },
  outfile: out,
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  legalComments: "eof",
  // The compiler has a command-line side that reads files with Node. This is only the checker, the same in a browser and in Node.
  define: { "process.browser": "true", "process.versions": "undefined" },
  plugins: [{ name: "no-node", setup(b) {
    b.onResolve({ filter: /^(node:)?(fs|path|os|inspector|crypto|source-map-support|perf_hooks|module|url)$/ }, () => ({ path: "none", namespace: "none" }));
    b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "module.exports = {};" }));
  } }],
  logLevel: "error",
});
