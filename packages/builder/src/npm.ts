// npm packages in apps (ADR-042): finds the versions an app needs, downloads them on the developer's device and answers the
// builder's module lookups, in memory. Only web APIs, so it's the same in Node and a browser. A package's own scripts never run.
import { LOCK_FILE } from "@lineform/contracts";
import type { Loader, OnResolveResult } from "esbuild-wasm";
import maxSatisfying from "semver/ranges/max-satisfying.js";
import satisfies from "semver/functions/satisfies.js";
import validRange from "semver/ranges/valid.js";

const REGISTRY = "https://registry.npmjs.org/";
const MAX_PACKAGES = 1000;
const MAX_DOWNLOAD = 100 * 1024 * 1024;

/** Where downloads are kept between builds. Optional, and allowed to fail: they're checked against the lock either way. */
export type NpmCache = { get(key: string): Promise<Uint8Array | null | undefined>; put(key: string, bytes: Uint8Array): Promise<void> };
export type NpmOptions = { cache?: NpmCache; fetch?: typeof fetch };

/** `dependencies`: the name each dependency is imported by → its key in `packages`, which is "name@version". */
type LockedPackage = { integrity: string; tarball?: string; dependencies?: Record<string, string> };
/**
 * lineform.lock.json. `imports`: the packages the app itself uses. `added`: the ones among them that no app code imports, there because a
 * package needs them (MUI and Emotion).
 */
export type Lock = { about: string; version: 1; imports: Record<string, string>; added?: string[]; packages: Record<string, LockedPackage> };
const ABOUT = "The exact npm packages this app is built with. Made by Lineform: don't edit it. To pick a version, add it to \"packages\" in lineform.json.";

export type PackageJson = {
  main?: string; module?: string; types?: string; typings?: string; browser?: string | Record<string, string | false>;
  exports?: unknown; imports?: Record<string, unknown>; sideEffects?: boolean | string[]; peerDependencies?: Record<string, string>;
};
export type Package = { key: string; name: string; version: string; json: PackageJson; files: Map<string, Uint8Array> };
type Meta = { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; peerDependencies?: Record<string, string>; peerDependenciesMeta?: Record<string, { optional?: boolean }>; dist: { tarball: string; integrity?: string; shasum?: string } };
type Packument = { name: string; "dist-tags": Record<string, string>; versions: Record<string, Meta> };

/** Something the person building the app can read and act on. */
export class NpmError extends Error {}

const decoder = new TextDecoder();
export const splitKey = (key: string) => ({ name: key.slice(0, key.lastIndexOf("@")), version: key.slice(key.lastIndexOf("@") + 1) });
/** "@scope/name/path" → ["@scope/name", "path"] */
export function splitSpecifier(s: string): [name: string, subpath: string] {
  const parts = s.replace(/\/$/, "").split("/");
  const n = s.startsWith("@") ? 2 : 1;
  return [parts.slice(0, n).join("/"), parts.slice(n).join("/")];
}
/** Comes with Lineform: a package that asks for one gets ours, and it's never downloaded. */
export const PROVIDED = new Set(["react", "react-dom"]);

// Kept while the page or process lives, so a live preview doesn't look anything up twice.
const packuments = new Map<string, Promise<Packument>>();
let unpacked = new Map<string, Promise<Package>>();

async function request(url: string, options: NpmOptions, headers?: Record<string, string>): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await (options.fetch ?? fetch)(url, { headers });
      if (res.status < 500 && res.status !== 429) return res;
      throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      if (attempt === 3) throw new NpmError(`Couldn't reach npm (${(e as Error).message}). This app uses npm packages that aren't on this device yet: allow access to registry.npmjs.org, then try again.`);
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
  }
}

function packument(name: string, options: NpmOptions): Promise<Packument> {
  let p = packuments.get(name);
  if (!p) {
    p = (async () => {
      const res = await request(REGISTRY + name.replace("/", "%2f"), options, { Accept: "application/vnd.npm.install-v1+json" });
      if (res.status === 404) throw new NpmError(`npm has no package called "${name}"`);
      if (!res.ok) throw new NpmError(`Couldn't look up ${name} on npm (HTTP ${res.status})`);
      return (await res.json()) as Packument;
    })();
    packuments.set(name, p);
    p.catch(() => packuments.delete(name));
  }
  return p;
}

const tarballUrl = (name: string, version: string) => `${REGISTRY}${name}/-/${name.split("/").pop()}-${version}.tgz`;
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

/** Works out every package and version an app needs. Versions already in `old` are kept where they still fit. */
async function resolveTree(wanted: Map<string, string | undefined>, pinned: Record<string, string>, added: string[], old: Lock | null, options: NpmOptions): Promise<Lock> {
  const versions = new Map<string, Set<string>>(); // chosen so far, plus what the old lock had: tried first, so there are few copies
  const seen = (name: string, version: string) => versions.set(name, (versions.get(name) ?? new Set()).add(version));
  for (const key of Object.keys(old?.packages ?? {})) seen(splitKey(key).name, splitKey(key).version);

  const packages: Lock["packages"] = {};
  const metas = new Map<string, Meta>();
  type Want = { as: string; name: string; range: string; into: Record<string, string>; by: string | null };
  const want = (as: string, range: string, into: Record<string, string>, by: string | null): Want => {
    const alias = /^npm:((?:@[^/@]+\/)?[^@]+)(?:@(.+))?$/.exec(range);
    return alias ? { as, name: alias[1]!, range: alias[2] ?? "latest", into, by } : { as, name: as, range: range || "*", into, by };
  };

  const choose = async ({ name, range, by }: Want) => {
    const p = await packument(name, options);
    const tag = p["dist-tags"][range];
    if (tag) return { p, version: tag };
    const from = by ? ` (needed by ${splitKey(by).name})` : "";
    if (validRange(range) === null) throw new NpmError(`${name}${from} is set to "${range}", which isn't a version on npm`);
    const latest = p["dist-tags"].latest!;
    const known = [...(versions.get(name) ?? [])].filter((v) => p.versions[v]);
    const version = maxSatisfying(known, range) ?? (satisfies(latest, range) ? latest : maxSatisfying(Object.keys(p.versions), range));
    if (!version) throw new NpmError(`npm has no version of ${name} that fits "${range}"${from}. The newest is ${latest}.`);
    return { p, version };
  };

  const settle = async (level: Want[]) => {
    while (level.length) {
      await Promise.all(level.map((w) => packument(w.name, options).catch(() => {}))); // together, then in order so the result is always the same
      const next: Want[] = [];
      for (const w of level) {
        const { p, version } = await choose(w);
        const key = `${w.name}@${version}`;
        w.into[w.as] = key;
        seen(w.name, version);
        if (packages[key]) continue;
        const m = p.versions[version]!;
        const { tarball, integrity, shasum } = m.dist;
        const hash = integrity?.split(/\s+/).find((h) => h.startsWith("sha512-")) ?? (shasum ? `sha1-${base64(fromHex(shasum))}` : undefined);
        if (!hash) throw new NpmError(`npm lists no checksum for ${key}, so it can't be used`);
        const dependencies: Record<string, string> = {};
        packages[key] = { integrity: hash, ...(tarball !== tarballUrl(w.name, version) && { tarball }), dependencies };
        metas.set(key, m);
        if (metas.size > MAX_PACKAGES) throw new NpmError(`These packages need more than ${MAX_PACKAGES} others, which is too many for an app`);
        for (const [n, range] of Object.entries(m.dependencies ?? {})) {
          if (PROVIDED.has(n) || n.startsWith("@types/") || m.optionalDependencies?.[n]) continue;
          next.push(want(n, range, dependencies, key));
        }
      }
      level = next;
    }
  };

  const imports: Record<string, string> = {};
  // The app's own come first, so everything else shares their versions. No version given: the one it had, else the newest.
  await settle([...wanted].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, range]) => {
    const had = old?.imports[name];
    return want(name, range ?? (had ? splitKey(had).version : "latest"), imports, null);
  }));
  // Then what packages expect the app to have (peers): the app's own version, else one already here, else the newest that fits.
  for (const done = new Set<string>(); ; ) {
    const level: Want[] = [];
    for (const [key, m] of metas) {
      if (done.has(key)) continue;
      done.add(key);
      for (const [n, range] of Object.entries(m.peerDependencies ?? {})) {
        const into = packages[key]!.dependencies!;
        if (PROVIDED.has(n) || n.startsWith("@types/") || into[n]) continue;
        if (imports[n]) into[n] = imports[n];
        else if (!m.peerDependenciesMeta?.[n]?.optional) level.push(want(n, pinned[n] ?? range, into, key));
      }
    }
    if (!level.length) break;
    await settle(level);
  }
  return tidy({ about: ABOUT, version: 1, imports, added, packages });
}

/** Only what's reachable, in a fixed order, so the file changes only when a package does. */
function tidy(lock: Lock): Lock {
  const keep = new Set<string>();
  const visit = (key: string) => {
    if (keep.has(key)) return;
    keep.add(key);
    Object.values(lock.packages[key]?.dependencies ?? {}).forEach(visit);
  };
  Object.values(lock.imports).forEach(visit);
  const added = lock.added?.filter((n) => lock.imports[n]).sort();
  const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const packages = Object.fromEntries(
    [...keep].sort().map((key) => {
      const { integrity, tarball, dependencies = {} } = lock.packages[key]!;
      return [key, { integrity, ...(tarball && { tarball }), ...(Object.keys(dependencies).length && { dependencies: sorted(dependencies) }) }];
    }),
  );
  return { about: ABOUT, version: 1, imports: sorted(lock.imports), ...(added?.length && { added }), packages };
}

/** The lock file, or null if it isn't one we can use (someone edited it, or two were merged). Then it's made again. */
export function parseLock(text: string | undefined): Lock | null {
  try {
    const lock = JSON.parse(text ?? "") as Lock;
    const isKey = (k: unknown) => typeof k === "string" && k.lastIndexOf("@") > 0;
    const known = (deps: Record<string, string>) => Object.values(deps).every((k) => isKey(k) && Object.hasOwn(lock.packages, k));
    const fine = lock.version === 1 && known(lock.imports) && Object.entries(lock.packages).every(([k, p]) => isKey(k) && /^sha(512|1)-/.test(p.integrity) && (p.tarball === undefined || p.tarball.startsWith(REGISTRY)) && known(p.dependencies ?? {}));
    return fine ? lock : null;
  } catch {
    return null;
  }
}

/** A package that isn't in the lock, for its types: the newest version that fits, and what else it needs. */
export async function fetchPackage(name: string, range: string, options: NpmOptions): Promise<{ files: Map<string, Uint8Array>; dependencies: Record<string, string> } | null> {
  const p = await packument(name, options).catch(() => null);
  const latest = p?.["dist-tags"].latest;
  const version = p && (maxSatisfying(Object.keys(p.versions), range) ?? latest);
  const meta = version ? p.versions[version] : undefined;
  if (!version || !meta?.dist.integrity) return null;
  const { files } = await download(`${name}@${version}`, { integrity: meta.dist.integrity, tarball: meta.dist.tarball }, options);
  return { files, dependencies: meta.dependencies ?? {} };
}

/** A locked package's files, from this page's or process's last build if it has them. */
export const lockedPackage = (key: string, locked: LockedPackage, options: NpmOptions) => unpacked.get(`${key} ${locked.integrity}`) ?? download(key, locked, options);

/** A package's .tgz unpacked, without what a build never reads. */
export async function untar(tgz: Uint8Array): Promise<Map<string, Uint8Array>> {
  const stream = new Blob([tgz as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("gzip"));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer());
  const files = new Map<string, Uint8Array>();
  let longName = "";
  for (let at = 0; at + 512 <= raw.length && raw[at]; ) {
    const field = (from: number, to: number) => decoder.decode(raw.subarray(at + from, at + to)).split("\0")[0]!;
    const size = parseInt(field(124, 136).trim(), 8) || 0;
    const type = field(156, 157);
    const body = raw.subarray(at + 512, at + 512 + size);
    if (type === "x") longName = /\d+ path=(.+)\n/.exec(decoder.decode(body))?.[1] ?? "";
    else if (type === "L") longName = decoder.decode(body).replace(/\0+$/, "");
    else {
      const prefix = field(257, 262) === "ustar" ? field(345, 500) : "";
      const name = longName || (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
      longName = "";
      const inside = name.replace(/^\.\//, "").replace(/^[^/]+\//, ""); // everything sits in one folder, usually "package"
      if ((type === "0" || type === "") && !/\.(map|md|markdown|flow)$/i.test(inside)) files.set(inside, body);
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

async function matches(bytes: Uint8Array, integrity: string) {
  const [algorithm, hash] = [integrity.slice(0, integrity.indexOf("-")), integrity.slice(integrity.indexOf("-") + 1)];
  return base64(new Uint8Array(await crypto.subtle.digest(algorithm === "sha1" ? "SHA-1" : "SHA-512", bytes as Uint8Array<ArrayBuffer>))) === hash;
}

async function download(key: string, locked: LockedPackage, options: NpmOptions): Promise<Package> {
  const { name, version } = splitKey(key);
  const cacheKey = `${key.replace(/[^\w.@-]/g, "+")}-${locked.integrity.replace(/[^\w]/g, "").slice(0, 24)}.tgz`;
  let bytes = (await options.cache?.get(cacheKey).catch(() => null)) ?? null;
  if (bytes && !(await matches(bytes, locked.integrity))) bytes = null;
  if (!bytes) {
    const res = await request(locked.tarball ?? tarballUrl(name, version), options);
    if (!res.ok) throw new NpmError(`Couldn't download ${key} from npm (HTTP ${res.status})`);
    if (Number(res.headers.get("Content-Length")) > MAX_DOWNLOAD) throw new NpmError(`${key} is over 100 MB, which is too big for an app`);
    bytes = new Uint8Array(await res.arrayBuffer());
    if (!(await matches(bytes, locked.integrity))) throw new NpmError(`The download of ${key} isn't the file ${LOCK_FILE} expects, so it wasn't used. Try again; if it keeps happening, delete ${LOCK_FILE}.`);
    await options.cache?.put(cacheKey, bytes).catch(() => {});
  }
  const files = await untar(bytes);
  const text = files.get("package.json");
  if (!text) throw new NpmError(`${key} has no package.json, so it can't be used`);
  return { key, name, version, json: JSON.parse(decoder.decode(text).replace(/^\uFEFF/, "")) as PackageJson, files };
}

// --- looking things up inside packages ---

const SUFFIXES = ["", ".js", ".mjs", ".cjs", ".json", ".jsx", ".ts", ".tsx", ".css", "/index.js", "/index.mjs", "/index.cjs", "/index.json", "/index.ts", "/index.tsx"];
const LOADERS: Record<string, Loader> = {
  js: "js", mjs: "js", cjs: "js", jsx: "jsx", ts: "ts", mts: "ts", tsx: "tsx", json: "json", css: "css", txt: "text",
  png: "dataurl", jpg: "dataurl", jpeg: "dataurl", gif: "dataurl", webp: "dataurl", svg: "dataurl", woff: "dataurl", woff2: "dataurl", ttf: "dataurl", otf: "dataurl", eot: "dataurl",
};
/** Saved next to the app's code, and importing one gives its address (ADR-051). */
const BESIDE = new Set(["wasm", "bin", "data", "onnx", "tflite", "traineddata", "gz", "br", "zst", "mp3", "m4a", "wav", "ogg", "mp4", "webm"]);
const NODE = new Set(
  "assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring readline repl stream string_decoder timers tls tty url util v8 vm worker_threads zlib".split(" "),
);
/** Node's own parts that also have a browser version on npm under the same name. An app that imports one of the others means Node's. */
const ALSO_ON_NPM = new Set(["assert", "buffer", "events", "process", "punycode", "querystring", "string_decoder", "url", "util"]);
export const isNodeOnly = (specifier: string) => {
  const [name] = specifier.replace(/^node:/, "").split("/");
  return specifier.startsWith("node:") || (NODE.has(name!) && !ALSO_ON_NPM.has(name!));
};
export const isPackageName = (name: string) => /^(@[a-z0-9~-][\w.~-]*\/)?[a-z0-9~-][\w.~-]*$/i.test(name);
const extension = (f: string) => f.slice(f.lastIndexOf(".") + 1).toLowerCase();
/** "a/b" + "../c" → "a/c" */
const join = (dir: string, rel: string) => decodeURIComponent(new URL(rel, `http://x/${dir}`).pathname.slice(1));

/** The value for the first condition that applies, as Node does it: null means "not for you". */
export function pickCondition(target: unknown, conditions: Set<string>): string | null | undefined {
  if (typeof target === "string" || target === null) return target;
  if (Array.isArray(target)) {
    for (const t of target) {
      const hit = pickCondition(t, conditions);
      if (hit) return hit;
    }
  } else if (target && typeof target === "object") {
    for (const [k, v] of Object.entries(target)) {
      if (k !== "default" && !conditions.has(k)) continue;
      const hit = pickCondition(v, conditions);
      if (hit !== undefined) return hit;
    }
  }
  return undefined;
}

function matchMap(map: Record<string, unknown>, subpath: string, conditions: Set<string>) {
  if (Object.hasOwn(map, subpath) && !subpath.includes("*")) return pickCondition(map[subpath], conditions);
  let best: { key: string; before: number; star: string } | null = null;
  for (const key of Object.keys(map)) {
    const star = key.indexOf("*");
    if (star < 0 || !subpath.startsWith(key.slice(0, star)) || !subpath.endsWith(key.slice(star + 1)) || subpath.length < key.length) continue;
    if (!best || star > best.before) best = { key, before: star, star: subpath.slice(star, subpath.length - (key.length - star - 1)) };
  }
  return best ? pickCondition(map[best.key], conditions)?.replaceAll("*", best.star) : undefined;
}

export function exportsMap(json: PackageJson): Record<string, unknown> | null {
  if (json.exports === undefined || json.exports === null) return null;
  const e = json.exports;
  return typeof e === "string" || Array.isArray(e) || !Object.keys(e as object)[0]?.startsWith(".") ? { ".": e } : (e as Record<string, unknown>);
}

function findFile(p: Package, rel: string): string | undefined {
  const base = rel.replace(/^\.?\//, "").replace(/\/$/, "");
  const hit = SUFFIXES.map((s) => (base ? base + s : s.replace(/^\//, ""))).find((f) => p.files.has(f));
  if (hit) return hit;
  // A folder with its own package.json, the way packages had entry points before "exports".
  const nested = base && p.files.get(`${base}/package.json`);
  if (!nested) return undefined;
  const j = JSON.parse(decoder.decode(nested)) as PackageJson;
  const main = (typeof j.browser === "string" && j.browser) || j.module || j.main;
  return main ? findFile(p, join(`${base}/`, main)) : undefined;
}

function entryFile(p: Package, subpath: string, conditions: Set<string>): string | undefined {
  const map = exportsMap(p.json);
  if (map) {
    const hit = matchMap(map, subpath ? `./${subpath}` : ".", conditions);
    return hit ? findFile(p, hit) : undefined;
  }
  if (subpath) return findFile(p, subpath);
  const j = p.json;
  const style = conditions.has("style") && (j as { style?: string }).style;
  return findFile(p, style || (typeof j.browser === "string" && j.browser) || j.module || j.main || "index") ?? findFile(p, "index");
}

/** package.json's "browser" can swap files and packages for others, or for nothing (false). */
function browserSwap(p: Package, names: string[]): string | false | undefined {
  const b = p.json.browser;
  if (!b || typeof b !== "object") return undefined;
  const hit = names.find((n) => Object.hasOwn(b, n));
  return hit === undefined ? undefined : b[hit];
}

const globs = new Map<string, RegExp>();
function matchesGlob(file: string, glob: string) {
  let re = globs.get(glob);
  if (!re) {
    const g = glob.replace(/^\.\//, "");
    const body = g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?|\*/g, (m) => (m === "*" ? "[^/]*" : "(?:.*/)?"));
    globs.set(glob, (re = new RegExp(`${g.includes("/") ? "^" : "(^|/)"}${body}$`)));
  }
  return re.test(file);
}

export type PackageInfo = { name: string; version: string; /** What it adds to the app, with everything it brings. */ bytes: number };

export type Npm = {
  lock: Lock;
  /** A module lookup from the app (importer null) or from a file in a package. Null: not a package's, so the builder answers. */
  resolve(importer: string | null, specifier: string, kind: string): OnResolveResult | null;
  load(path: string): { contents: Uint8Array | string; loader: Loader };
  bytes(path: string): Uint8Array;
  /** Whether a file is kept next to the code instead of going into it. */
  isBeside(path: string): boolean;
  /** The file a path written inside a package means, exactly as written or with the usual endings. */
  beside(importer: string, specifier: string): string | null;
  /** A stylesheet's text, for @import in CSS that Tailwind has to see. */
  stylesheet(importer: string | null, specifier: string): { path: string; text: string } | null;
  /** The app's import that brought this package in. */
  rootOf(key: string): string;
  /** Packages the app can't have because they need Node: app import → the parts of Node it asked for. */
  needsNode: Map<string, Set<string>>;
  /** Packages one of these can use but didn't bring (an optional peer), and turned out to need: name → version range. */
  needsPeer: Map<string, string>;
  /** Worth knowing about, for the files that ended up in the app. */
  warnings(used: string[]): string[];
  sizes(outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }>): PackageInfo[];
};

/**
 * Gets every package the app imports. `imported`: package name → version or range, or undefined for "whichever". `extra`: packages those need
 * the app to have. `pinned`: lineform.json's "packages". Uses the lock when it still fits, and works it out again (keeping what it can) when
 * it doesn't.
 */
export async function openPackages(imported: Map<string, string | undefined>, pinned: Record<string, string>, old: Lock | null, options: NpmOptions, extra: Map<string, string> = new Map()): Promise<Npm> {
  const wanted = new Map(imported);
  for (const [name, range] of extra) if (!wanted.has(name)) wanted.set(name, pinned[name] ?? range);
  // What was added last time is still needed as long as the app imports the same packages.
  const before = Object.keys(old?.imports ?? {}).filter((n) => !old!.added?.includes(n));
  if (old?.added && before.length === imported.size && before.every((n) => imported.has(n))) for (const n of old.added) if (!wanted.has(n)) wanted.set(n, pinned[n]);
  const added = [...wanted.keys()].filter((n) => !imported.has(n));
  const fits = (l: Lock) =>
    [...wanted].every(([name, range]) => {
      const key = l.imports[name];
      return key && (range === undefined || range === splitKey(key).version || validRange(range) === null || satisfies(splitKey(key).version, range));
    });
  const lock =
    old && fits(old)
      ? tidy({ ...old, added, imports: Object.fromEntries([...wanted.keys()].map((n) => [n, old.imports[n]!])) })
      : await resolveTree(wanted, pinned, added, old, options);

  const kept = new Map<string, Promise<Package>>();
  const queue = Object.entries(lock.packages);
  const packages = new Map<string, Package>();
  // A few at a time: some apps bring hundreds.
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      for (let next; (next = queue.shift()); ) {
        const [key, locked] = next;
        const id = `${key} ${locked.integrity}`;
        const loading = unpacked.get(id) ?? download(key, locked, options);
        kept.set(id, loading);
        packages.set(key, await loading);
      }
    }),
  );
  unpacked = kept; // only the last app's, so memory doesn't grow

  const roots = new Map<string, string>();
  for (const [name, key] of Object.entries(lock.imports)) {
    const visit = (k: string) => {
      if (roots.has(k)) return;
      roots.set(k, name);
      Object.values(lock.packages[k]!.dependencies ?? {}).forEach(visit);
    };
    roots.set(key, name);
    Object.values(lock.packages[key]!.dependencies ?? {}).forEach(visit);
  }
  const rootOf = (key: string) => roots.get(key) ?? splitKey(key).name;
  const needsNode = new Map<string, Set<string>>();
  const needsPeer = new Map<string, string>();

  const at = (path: string) => {
    const i = path.indexOf("!/");
    return { p: packages.get(path.slice(0, i))!, file: path.slice(i + 2) };
  };
  const sideEffects = (p: Package, file: string) => {
    const own = nestedJson(p, file)?.sideEffects ?? p.json.sideEffects;
    return typeof own === "boolean" ? own : Array.isArray(own) ? own.some((g) => matchesGlob(file, g)) : undefined;
  };
  const found = (p: Package, file: string | undefined): OnResolveResult | null => {
    if (!file) return null;
    const swapped = browserSwap(p, [`./${file}`, file, `./${file.replace(/\.js$/, "")}`]);
    if (swapped === false) return EMPTY;
    const final = swapped ? (findFile(p, swapped) ?? file) : file;
    return { path: `${p.key}!/${final}`, namespace: "npm", sideEffects: sideEffects(p, final) };
  };
  const error = (text: string): OnResolveResult => ({ errors: [{ text }] });

  function resolve(importer: string | null, specifier: string, kind: string): OnResolveResult | null {
    const from = importer ? at(importer) : null;
    const css = kind === "import-rule" || kind === "url-token";
    const conditions = new Set(["browser", "module", "production", kind === "require-call" || kind === "require-resolve" ? "require" : "import", ...(kind === "import-rule" ? ["style"] : [])]);
    let spec = specifier;
    if (from) {
      const swapped = browserSwap(from.p, [spec]);
      if (swapped === false) return EMPTY;
      if (swapped) spec = swapped;
      if (spec.startsWith("#") && !css) {
        const hit = matchMap(from.p.json.imports ?? {}, spec, conditions);
        if (!hit) return error(`${from.p.key} has a mistake in it: "${specifier}" isn't in its package.json`);
        spec = hit.startsWith("./") ? `/${hit.slice(2)}` : hit;
      }
      if (kind === "url-token" && /^(#|data:|https?:|\/\/)/.test(spec)) return { path: specifier, external: true };
      const relative = /^\.{0,2}\//.test(spec) || spec === "." || spec === "..";
      if (relative || css) {
        const hit = found(from.p, findFile(from.p, join(from.file, spec.replace(/[?#].*$/, ""))));
        if (hit) return hit;
        if (relative || kind === "url-token") {
          if (kind === "url-token") return { path: specifier, external: true }; // a picture it doesn't ship: only that is missing
          return optional(from.p, from.file, specifier, kind) ?? error(`${from.p.key} has a mistake in it: "${specifier}" isn't there (from ${from.file})`);
        }
      }
    }

    const [name, subpath] = splitSpecifier(spec);
    const key = from ? (lock.packages[from.p.key]!.dependencies?.[name] ?? (name === from.p.name ? from.p.key : undefined)) : lock.imports[name];
    if (!key) {
      const builtin = spec.replace(/^node:/, "").split("/")[0]!;
      const isNode = spec.startsWith("node:") || NODE.has(builtin);
      if (!from) return null;
      const skip = optional(from.p, from.file, specifier, kind);
      if (skip) return skip;
      if (isNode) {
        const root = rootOf(from.p.key);
        needsNode.set(root, (needsNode.get(root) ?? new Set()).add(builtin));
        return error(`${from.p.key} needs Node's "${builtin}"`);
      }
      const peer = from.p.json.peerDependencies?.[name];
      if (peer && !PROVIDED.has(name)) needsPeer.set(name, peer);
      return error(`${from.p.key} uses "${specifier}" but doesn't list it, so it wasn't downloaded`);
    }
    const p = packages.get(key)!;
    const hit = found(p, entryFile(p, subpath, conditions));
    if (hit) return hit;
    if (from) return optional(from.p, from.file, specifier, kind) ?? error(`${from.p.key} uses "${specifier}", which ${key} doesn't have`);
    if (/[?!]/.test(spec)) return error(`"${specifier}": the only ending like that here is "?url", for the address of a package's file`);
    if (!subpath) return error(p.json.types || p.json.typings ? `${key} only has types, no code. Use: import type { … } from "${name}"` : `${key} has no code that runs in an app`);
    return error(`${key} has no "${subpath}" to import`);
  }

  return {
    lock,
    rootOf,
    needsNode,
    needsPeer,
    resolve,
    load(path) {
      const { p, file } = at(path);
      const loader = LOADERS[extension(file)] ?? "js";
      return { contents: p.files.get(file)!, loader };
    },
    bytes: (path) => at(path).p.files.get(at(path).file)!,
    isBeside: (path) => BESIDE.has(extension(path)),
    beside(importer, specifier) {
      const { p, file } = at(importer);
      const hit = findFile(p, join(file, specifier));
      return hit ? `${p.key}!/${hit}` : null;
    },
    stylesheet(importer, specifier) {
      const hit = resolve(importer, specifier, "import-rule");
      if (!hit?.path || hit.namespace !== "npm") return null;
      const { p, file } = at(hit.path);
      return { path: hit.path, text: decoder.decode(p.files.get(file)!) };
    },
    warnings(used) {
      const out: string[] = [];
      const risky = new Map<string, Set<string>>();
      for (const path of used) {
        const { p, file } = at(path);
        if (!/^[cm]?[jt]sx?$/.test(extension(file))) continue;
        const code = decoder.decode(p.files.get(file)!);
        for (const [what, pattern] of RISKS) if (pattern.test(code)) risky.set(p.key, (risky.get(p.key) ?? new Set()).add(what));
      }
      for (const [key, what] of risky) {
        const root = rootOf(key);
        out.push(`${root}: ${key === lock.imports[root] ? "it" : splitKey(key).name} can use ${[...what].join(" and ")}, which apps don't have. Often that's a part you don't use, or it manages without. If something in it doesn't work, this is why.`);
      }
      return out;
    },
    sizes(outputs) {
      const bytes = new Map(Object.keys(lock.imports).map((n) => [n, 0]));
      for (const output of Object.values(outputs))
        for (const [input, { bytesInOutput }] of Object.entries(output.inputs)) {
          if (!input.startsWith("npm:")) continue;
          const root = rootOf(input.slice(4, input.indexOf("!/")));
          bytes.set(root, (bytes.get(root) ?? 0) + bytesInOutput);
        }
      return [...bytes].map(([name, n]) => ({ name, version: splitKey(lock.imports[name] ?? `${name}@`).version, bytes: n })).sort((a, b) => b.bytes - a.bytes);
    },
  };
}

const EMPTY: OnResolveResult = { path: "empty", namespace: "npm-none", sideEffects: false };
/** Stands in for something a package can do without: it fails when asked for, which the package expects. */
const missing = (what: string): OnResolveResult => ({ path: what, namespace: "npm-missing" });

function nestedJson(p: Package, file: string): PackageJson | null {
  for (let dir = file; (dir = dir.slice(0, Math.max(0, dir.lastIndexOf("/")))); ) {
    const text = p.files.get(`${dir}/package.json`);
    if (text) return JSON.parse(decoder.decode(text)) as PackageJson;
  }
  return null;
}

/** `try { require("x") } catch {}` and `import("x")` are how packages ask for things that may not be there. */
function optional(p: Package, file: string, specifier: string, kind: string): OnResolveResult | null {
  if (kind === "dynamic-import") return missing(specifier);
  if (kind !== "require-call" && kind !== "require-resolve") return null;
  const quoted = specifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`try\\s*\\{[^{}]*require\\w*\\(\\s*["'\`]${quoted}["'\`]`).test(decoder.decode(p.files.get(file)!)) ? missing(specifier) : null;
}

/** What Lineform's security rules or the web's sandbox stop. Seeing it in a file doesn't mean it runs, so these are only warnings. */
const RISKS: [string, RegExp][] = [
  ["eval", /\bnew Function\(|(?<![\w$.])eval\(/],
  ["shared workers", /\bnew SharedWorker\(/],
  ["IndexedDB", /\bindexedDB\b/],
];
