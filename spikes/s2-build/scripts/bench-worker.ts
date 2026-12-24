// Posts the fixture to a running `wrangler dev` and times builds from the client side.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const url = process.env.BUILDER_URL ?? "http://localhost:8787";

function readDir(dir: string, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) Object.assign(out, readDir(full, `${prefix}${name}/`));
    else out[`${prefix}${name}`] = readFileSync(full, "utf8");
  }
  return out;
}

const good = readDir(path.join(root, "fixtures/good-app"));
const times: number[] = [];
let last: unknown;
for (let i = 0; i < 6; i++) {
  const t = performance.now();
  const res = await fetch(url, { method: "POST", body: JSON.stringify(good) });
  last = await res.json();
  times.push(performance.now() - t);
  if (res.status !== 200) throw new Error(JSON.stringify(last));
}
console.log(`worker builds (ms): first ${times[0]!.toFixed(0)}, then ${times.slice(1).map((t) => t.toFixed(0)).join(", ")}`);
console.log(JSON.stringify((last as { filesJson: unknown }).filesJson));

const bad = await fetch(url, {
  method: "POST",
  body: JSON.stringify({ ...good, "src/App.tsx": `import _ from "lodash";\nconsole.log(_);\n` + good["src/App.tsx"] }),
});
console.log(`bad import → ${bad.status}`, JSON.stringify(await bad.json()));
