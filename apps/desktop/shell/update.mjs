// Gets the newest Lineform for Mac from the site: checks its hash, unpacks it beside the old one, and makes it the one that opens
// next. The installer runs this file directly (with Electron as Node); boot.mjs calls it while the app is open.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
/** The site this copy was installed from. */
export const ORIGIN = readFileSync(path.join(here, "origin.txt"), "utf8").trim();
const HOME = process.env.LINEFORM_DESKTOP_HOME ?? path.join(homedir(), "Library", "Application Support", "Lineform");
const VERSIONS = path.join(HOME, "versions");
const CURRENT = path.join(HOME, "current.json");

/** The versions to open, best first: the newest, then the one before it. */
export function installed() {
  try {
    const { version, previous } = JSON.parse(readFileSync(CURRENT, "utf8"));
    return [version, previous].filter((v) => v && existsSync(path.join(VERSIONS, v, "dist/main.mjs"))).map((v) => ({ version: v, main: path.join(VERSIONS, v, "dist/main.mjs") }));
  } catch {
    return [];
  }
}

export async function update() {
  const res = await fetch(`${ORIGIN}/desktop.json`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`${ORIGIN} answered ${res.status}`);
  const latest = await res.json();
  const now = installed()[0]?.version;
  // A newer Electron comes with the installer, not with an update.
  const reinstall = !!process.versions.electron && process.versions.electron !== latest.electron.version;
  if (now === latest.version) return { version: now, changed: false, reinstall };

  const file = latest.app[process.arch];
  const bytes = Buffer.from(await (await fetch(ORIGIN + file.path)).arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== file.sha256) throw new Error("The download was damaged. Try again.");
  mkdirSync(VERSIONS, { recursive: true });
  const tmp = mkdtempSync(path.join(HOME, "new-"));
  try {
    writeFileSync(path.join(tmp, "app.tar.gz"), bytes);
    mkdirSync(path.join(tmp, "app"));
    execFileSync("/usr/bin/tar", ["-xzf", path.join(tmp, "app.tar.gz"), "-C", path.join(tmp, "app")]);
    const dir = path.join(VERSIONS, latest.version);
    rmSync(dir, { recursive: true, force: true });
    renameSync(path.join(tmp, "app"), dir);
    writeFileSync(`${CURRENT}.new`, JSON.stringify({ version: latest.version, previous: now }));
    renameSync(`${CURRENT}.new`, CURRENT);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  for (const v of readdirSync(VERSIONS)) if (v !== latest.version && v !== now) rmSync(path.join(VERSIONS, v), { recursive: true, force: true });
  return { version: latest.version, changed: true, reinstall };
}

// Real paths, because macOS's temporary folder, where the installer runs this, is behind a link.
if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const { version } = await update();
  console.log(`Version ${version}`); // the installer checks for this
}
