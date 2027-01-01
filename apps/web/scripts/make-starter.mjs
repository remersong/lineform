// The template, built and packed into one page, so the app on /start runs at once instead of being built in the browser.
// public/starter/app.txt: start/Starter.tsx puts the site's own address in place of ORIGIN and runs it in a sandbox. It's .txt so nobody opens it as a page of ours.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const ORIGIN = "https://starter.invalid";
const root = path.resolve(import.meta.dirname, "../../..");
const { register } = await import(createRequire(`${root}/packages/cli/package.json`).resolve("tsx/esm/api"));
register();
const { buildFolder } = await import(`${root}/packages/local/src/index.ts`);
const { previewDocument } = await import(`${root}/packages/shell-kit/src/preview-document.ts`);

const work = mkdtempSync(path.join(tmpdir(), "lineform-starter-"));
try {
  cpSync(`${root}/templates/react`, work, { recursive: true, filter: (f) => !/node_modules|\.lineform$/.test(f) });
  const { result } = await buildFolder(work);
  if (!result.ok) throw new Error(`The template doesn't build:\n${result.errors.join("\n")}`);
  const html = previewDocument(result.files, ORIGIN);
  if (!html.includes(ORIGIN)) throw new Error("The packed template doesn't name the site it talks to, so its address can't be filled in");
  const out = path.resolve(import.meta.dirname, "../public/starter");
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, "app.txt"), html);
  console.log(`starter app: ${Math.round(html.length / 1024)} KB`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(0); // the builder keeps Node running otherwise
