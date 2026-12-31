// The Claude Code plugin (plugins/claude, ADR-058) as one zip with the helper inside, and the list Claude Code installs it from:
//   claude plugin install lineform --marketplace <site>/claude/marketplace.json
// The site's address comes from the plugin's homepage. Runs after copy-helper.mjs, which builds the helper.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";

const plugin = path.resolve(import.meta.dirname, "../../../plugins/claude");
const pub = path.resolve(import.meta.dirname, "../public");
const out = path.join(pub, "claude");
const read = (f) => readFileSync(path.join(plugin, f), "utf8");
const manifest = JSON.parse(read(".claude-plugin/plugin.json"));
const site = manifest.homepage;

const files = {
  ".claude-plugin/plugin.json": read(".claude-plugin/plugin.json"),
  "skills/app/SKILL.md": read("skills/app/SKILL.md"),
  "lineform.mjs": `globalThis.LINEFORM_ORIGIN = ${JSON.stringify(site)};\n${readFileSync(path.join(pub, "helper/lineform.txt"), "utf8")}`,
};
// The same files always make the same zip: Claude Code takes the version from its hash, so people only get an update when something changed.
const zip = zipSync(Object.fromEntries(Object.entries(files).map(([f, text]) => [f, strToU8(text)])), { level: 9, mtime: new Date(2026, 0, 1) });

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, "lineform.zip"), zip);
writeFileSync(
  path.join(out, "marketplace.json"),
  JSON.stringify({ name: "lineform", owner: { name: manifest.author.name }, metadata: { description: "Lineform's plugin for Claude Code" }, plugins: [{ name: manifest.name, description: manifest.description, source: { source: "archive", url: `${site}/claude/lineform.zip` } }] }, null, 2) + "\n",
);
console.log(`Claude Code plugin: ${(zip.length / 1024).toFixed(0)} KB`);
