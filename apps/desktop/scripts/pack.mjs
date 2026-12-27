// Packs the Mac app for the site to offer (ADR-043), into apps/web/public: desktop.json says what's newest, desktop/ has the files.
// Runs with the web shell's build, so a deploy always carries the matching app. Installing: apps/api/src/mac-install.ts.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const repo = path.resolve(root, "../..");
const pub = path.join(repo, "apps/web/public");
const out = path.join(pub, "desktop");
const work = path.join(root, "dist-pack");
const require = createRequire(path.join(root, "package.json"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

execFileSync(process.execPath, [path.join(root, "scripts/build.mjs")], { stdio: "inherit", cwd: root });
rmSync(out, { recursive: true, force: true });
rmSync(work, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const esbuildDir = path.dirname(require.resolve("esbuild/package.json"));
const esbuildVersion = require("esbuild/package.json").version;

/** esbuild's program for one kind of Mac. Only this Mac's is installed, so the other comes from npm, checked against the lockfile. */
async function esbuildBinary(arch) {
  const name = `@esbuild/darwin-${arch}`;
  const file = path.join(root, "node_modules/.cache/lineform", `esbuild-${esbuildVersion}-${arch}`);
  if (existsSync(file)) return file;
  const lock = readFileSync(path.join(repo, "pnpm-lock.yaml"), "utf8");
  const integrity = lock.split(`'${name}@${esbuildVersion}':`)[1]?.match(/integrity: sha512-([^}\s]+)/)?.[1];
  if (!integrity) throw new Error(`${name}@${esbuildVersion} isn't in the lockfile`);
  const bytes = Buffer.from(await (await fetch(`https://registry.npmjs.org/${name}/-/darwin-${arch}-${esbuildVersion}.tgz`)).arrayBuffer());
  if (createHash("sha512").update(bytes).digest("base64") !== integrity) throw new Error(`${name} doesn't match the lockfile`);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.tgz`, bytes);
  execFileSync("tar", ["-xzf", `${file}.tgz`, "-C", path.dirname(file), "package/bin/esbuild"]);
  cpSync(path.join(path.dirname(file), "package/bin/esbuild"), file);
  rmSync(`${file}.tgz`);
  return file;
}

function template(to) {
  for (const f of ["CLAUDE.md", "index.html", "lineform.json", "package.json", "tsconfig.json", "src", "server"]) cpSync(path.join(repo, "templates/react", f), path.join(to, f), { recursive: true });
}

const walk = (dir, rel = "") => readdirSync(path.join(dir, rel)).sort().flatMap((n) => (statSync(path.join(dir, rel, n)).isDirectory() ? walk(dir, path.join(rel, n)) : [path.join(rel, n)]));

const app = {};
const hash = createHash("sha256");
for (const arch of ["arm64", "x64"]) {
  const dir = path.join(work, arch);
  cpSync(path.join(root, "dist"), path.join(dir, "dist"), { recursive: true });
  template(path.join(dir, "template"));
  copyFileSync(path.join(repo, "THIRD_PARTY_NOTICES.md"), path.join(dir, "THIRD_PARTY_NOTICES.md"));
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "lineform-desktop-app", type: "module" }));
  // What main.mjs finds with require at run time: esbuild, and the builder's snapshot of what apps can import.
  const modules = path.join(dir, "node_modules");
  for (const f of ["package.json", "lib/main.js", "LICENSE.md"]) cpSync(path.join(esbuildDir, f), path.join(modules, "esbuild", f));
  cpSync(await esbuildBinary(arch), path.join(modules, `@esbuild/darwin-${arch}/bin/esbuild`));
  writeFileSync(path.join(modules, `@esbuild/darwin-${arch}/package.json`), JSON.stringify({ name: `@esbuild/darwin-${arch}`, version: esbuildVersion }));
  mkdirSync(path.join(modules, "@lineform/builder/dist"), { recursive: true });
  writeFileSync(path.join(modules, "@lineform/builder/package.json"), JSON.stringify({ name: "@lineform/builder" }));
  copyFileSync(path.join(repo, "packages/builder/dist/snapshot.json"), path.join(modules, "@lineform/builder/dist/snapshot.json"));

  for (const f of walk(dir)) hash.update(f).update(readFileSync(path.join(dir, f)));
  execFileSync("tar", ["--no-xattrs", "-czf", path.join(out, `app-${arch}.tar.gz`), "-C", dir, "."], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
  const bytes = readFileSync(path.join(out, `app-${arch}.tar.gz`));
  if (bytes.length > 25 * 1024 * 1024) throw new Error("Over Cloudflare's 25 MB limit for one file");
  app[arch] = { path: `/desktop/app-${arch}.tar.gz`, sha256: sha256(bytes) };
}
rmSync(work, { recursive: true, force: true });

const shell = {};
for (const [name, from] of [["boot.mjs", "shell/boot.mjs"], ["update.mjs", "shell/update.mjs"], ["package.json", "shell/package.json"], ["icon.icns", "assets/icon.icns"]]) {
  copyFileSync(path.join(root, from), path.join(out, name));
  shell[name.split(".")[0]] = sha256(readFileSync(path.join(out, name)));
}

const electronDir = path.dirname(require.resolve("electron/package.json"));
const electron = require("electron/package.json").version;
const sums = JSON.parse(readFileSync(path.join(electronDir, "checksums.json"), "utf8"));
const zip = (arch) => sums[`electron-v${electron}-darwin-${arch}.zip`];
const version = hash.digest("hex").slice(0, 12);
writeFileSync(path.join(pub, "desktop.json"), JSON.stringify({ version, electron: { version: electron, arm64: zip("arm64"), x64: zip("x64") }, app, shell }, null, 2));
console.log(`desktop ${version}: ${["arm64", "x64"].map((a) => `${a} ${(statSync(path.join(out, `app-${a}.tar.gz`)).size / 1e6).toFixed(1)} MB`).join(", ")}, Electron ${electron}`);
