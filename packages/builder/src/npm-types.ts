// Type definitions for an app's npm packages (ADR-042), so editors can complete and check code that uses them. Hints only: builds don't look at
// them, and a package without any still works.
import { exportsMap, fetchPackage, lockedPackage, parseLock, pickCondition, PROVIDED, splitKey, type NpmOptions, type Package } from "./npm";

const MAX_TOTAL = 12 * 1024 * 1024;
const DTS = /\.d\.[cm]?ts$/;
const CONDITIONS = new Set(["types", "import", "module", "browser", "production"]);
const decoder = new TextDecoder();

/** Files for a node_modules folder, named like types.json: "file:///node_modules/<package>/<file>". `lock`: lineform.lock.json. */
export async function packageTypes(lock: string | null, options: NpmOptions = {}): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const parsed = parseLock(lock ?? undefined);
  if (!parsed) return out;
  let total = 0;
  const add = (folder: string, files: Map<string, string>) => {
    const size = [...files.values()].reduce((n, t) => n + t.length, 0);
    if (total + size > MAX_TOTAL) return;
    total += size;
    for (const [f, text] of files) out[`file:///node_modules/${folder}/${f}`] = text;
  };

  // The app's own packages first: with two versions of one, the app's is the one that counts.
  const roots = Object.values(parsed.imports);
  const done = new Set<string>();
  const untyped: { name: string; version: string }[] = [];
  for (const key of [...roots, ...Object.keys(parsed.packages).filter((k) => !roots.includes(k))]) {
    const { name, version } = splitKey(key);
    if (done.has(name)) continue;
    done.add(name);
    const files = typesIn(await lockedPackage(key, parsed.packages[key]!, options));
    if (files) add(name, files);
    else if (roots.includes(key)) untyped.push({ name, version });
  }

  // Others describe theirs in a package of its own: @types/lodash for lodash.
  const queue = untyped.map(({ name, version }) => ({ name: `@types/${name.replace(/^@/, "").replace("/", "__")}`, range: `^${version.split(".")[0]}` }));
  const fetched = new Set([...PROVIDED].map((n) => `@types/${n}`).concat("@types/node"));
  for (let next; (next = queue.shift()); ) {
    if (fetched.has(next.name)) continue;
    fetched.add(next.name);
    const p = await fetchPackage(next.name, next.range, options).catch(() => null);
    if (!p) continue;
    add(next.name, new Map([...p.files].filter(([f]) => DTS.test(f) || f === "package.json").map(([f, bytes]) => [f, decoder.decode(bytes)])));
    for (const [name, range] of Object.entries(p.dependencies)) if (name.startsWith("@types/")) queue.push({ name, range });
  }
  return out;
}

/**
 * A package's definitions, laid out so they're found by path alone: editors differ in whether they read "exports". Null if it has none.
 */
function typesIn(p: Package): Map<string, string> | null {
  const files = new Map([...p.files].filter(([f]) => DTS.test(f)).map(([f, bytes]) => [f, decoder.decode(bytes)]));
  if (!files.size) return null;
  const typesFor = (target: string | null | undefined) => {
    const f = target?.replace(/^\.\//, "");
    return f && [f, f.replace(/\.([cm]?)[jt]sx?$/, ".d.$1ts"), `${f}.d.ts`, `${f}/index.d.ts`].find((x) => files.has(x));
  };
  const map = exportsMap(p.json) ?? {};
  const main = typesFor(p.json.types ?? p.json.typings) ?? typesFor(pickCondition(map["."], CONDITIONS)) ?? typesFor(p.json.main) ?? typesFor("index.d.ts");
  for (const [entry, target] of Object.entries(map)) {
    if (entry === "." || entry.includes("*") || !entry.startsWith("./")) continue;
    const name = entry.slice(2);
    const real = typesFor(pickCondition(target, CONDITIONS));
    if (!real || [`${name}.d.ts`, `${name}/index.d.ts`].some((f) => files.has(f))) continue;
    const up = "../".repeat(name.split("/").length - 1) || "./";
    files.set(`${name}.d.ts`, `import entry = require("${up}${real.replace(/\.d\.([cm]?)ts$/, ".$1js")}");\nexport = entry;\n`);
  }
  files.set("package.json", JSON.stringify({ name: p.name, version: p.version, ...(main && { types: `./${main}` }) }));
  return files;
}
