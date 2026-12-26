// The helper AI coding tools download (packages/cli/src/lineform.ts), and lineform.json: which files it needs from this
// site, by hash. Runs last, since it describes what the other build scripts made. The API serves it at /lineform.mjs with the
// site's address added (apps/api/src/start.ts); it's kept here as .txt so nothing mistakes this copy for the real one.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const pub = path.resolve(import.meta.dirname, "../public");
const cli = path.resolve(import.meta.dirname, "../../../packages/cli");
execFileSync(process.execPath, [path.join(cli, "scripts/build-helper.mjs")], { stdio: "inherit" });
mkdirSync(path.join(pub, "helper"), { recursive: true });
copyFileSync(path.join(cli, "dist/lineform.mjs"), path.join(pub, "helper/lineform.txt"));

execFileSync(process.execPath, [path.join(cli, "../builder/scripts/make-typecheck.mjs"), path.join(pub, "builder/typecheck.mjs")], { stdio: "inherit" });

const file = (url) => ({ path: url, sha256: createHash("sha256").update(readFileSync(path.join(pub, url))).digest("hex") });
const { version } = JSON.parse(readFileSync(path.join(cli, "dist/version.json"), "utf8"));
writeFileSync(path.join(pub, "lineform.json"), JSON.stringify({ version, esbuild: file("/builder/esbuild.wasm"), snapshot: file("/builder/snapshot.json"), types: file("/editor/types.json"), typecheck: file("/builder/typecheck.mjs") }));
