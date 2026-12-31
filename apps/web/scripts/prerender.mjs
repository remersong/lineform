// Puts the text of a few pages in their HTML, for readers that don't run scripts: directories check our privacy policy and instructions that way
// (docs/claude-directory.md). The site itself still draws these pages. Runs after vite build, and writes dist/privacy.html and so on, which the site
// serves at /privacy.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");
const { homepage: site } = JSON.parse(readFileSync(path.join(root, "../../plugins/claude/.claude-plugin/plugin.json"), "utf8"));
const html = readFileSync(path.join(dist, "index.html"), "utf8");

const vite = await createServer({ root, server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error" });
try {
  globalThis.location = new URL(site);
  const { default: Legal } = await vite.ssrLoadModule("/src/pages/Legal.tsx");
  const { Ai } = await vite.ssrLoadModule("/src/docs/ai.tsx");
  const pages = [
    ["/privacy", "Privacy", Legal],
    ["/terms", "Terms", Legal],
    ["/support", "Support", Legal],
    ["/docs/ai", "Using an AI", Ai],
  ];
  for (const [at, title, Page] of pages) {
    globalThis.location = new URL(at, site);
    const text = renderToStaticMarkup(createElement(Page, { origin: site })).replace(/ (class|style)="[^"]*"/g, "").replace(/<(svg|button)\b.*?<\/\1>/gs, "");
    if (text.length < 1000) throw new Error(`${at} came out empty`);
    const page = html.replace(/<title>.*?<\/title>/, () => `<title>${title} · Lineform</title>`).replace(/(<noscript><style>.*?<\/style>).*?<\/noscript>/s, (_, style) => `${style}${at === "/docs/ai" ? `<h1>${title}</h1>` : ""}${text}</noscript>`);
    if (!page.includes(text)) throw new Error(`index.html has no <noscript> to fill for ${at}`);
    mkdirSync(path.dirname(path.join(dist, at)), { recursive: true });
    writeFileSync(path.join(dist, `${at}.html`), page);
  }
  console.log(`text in the HTML of ${pages.map(([at]) => at).join(", ")}`);
} finally {
  await vite.close();
}
