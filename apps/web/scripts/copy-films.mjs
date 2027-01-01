// Copies the recordings the landing page, /demo and /start show, and the one for OpenAI's reviewers (docs/plugin.md), from demos/ into public/films/, each with the picture shown before it plays.
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";

const FILMS = ["ios-freezer", "ios-apps", "ios-share", "ios-hub", "ios-dial", "ios-fav", "ios-icon", "ios-ideas", "web-versions", "web-apps", "web-editor", "start-freezer", "codex-packing", "mac", "review"];
const demos = path.resolve(import.meta.dirname, "../../../demos");
const out = path.resolve(import.meta.dirname, "../public/films");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const name of FILMS) {
  copyFileSync(path.join(demos, "films", `${name}.mp4`), path.join(out, `${name}.mp4`));
  copyFileSync(path.join(demos, "stills", `${name}.jpg`), path.join(out, `${name}.jpg`));
}
console.log(`copied ${FILMS.length} films to public/films/`);
