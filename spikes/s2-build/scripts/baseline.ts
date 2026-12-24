// Same fixture, native esbuild on the real filesystem: the size/speed reference for the in-memory builder.
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { DEFINE, TARGET } from "../src/config";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const t = performance.now();
const r = await esbuild.build({
  entryPoints: [path.join(root, "fixtures/good-app/src/main.tsx")],
  bundle: true, write: false, outdir: "/tmp/baseline", minify: true, format: "esm", target: TARGET,
  jsx: "automatic", define: DEFINE, nodePaths: [path.join(root, "node_modules")], metafile: true,
  loader: { ".css": "empty" },
});
console.log(`native esbuild: ${(performance.now() - t).toFixed(0)} ms`);
const byPkg: Record<string, number> = {};
for (const o of Object.values(r.metafile.outputs))
  for (const [p, i] of Object.entries(o.inputs)) {
    const m = p.match(/.*node_modules\/((?:@[^/]+\/)?[^/]+)\//);
    byPkg[m ? m[1]! : "app"] = (byPkg[m ? m[1]! : "app"] ?? 0) + i.bytesInOutput;
  }
for (const f of r.outputFiles) console.log(`${path.basename(f.path)} ${(f.contents.length / 1024).toFixed(1)} KB`);
console.log(Object.entries(byPkg).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `  ${k} ${(v / 1024).toFixed(0)} KB`).join("\n"));
