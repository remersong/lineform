// Browser smoke test of the whole web path, against a running API with DEV_AUTH=1 (cd apps/api && pnpm dev):
// sign in → create an app with a source-only deployment (like Claude via MCP) → Develop builds it in the browser →
// make live → open it → the app's SDK handshake works → data saves. Screenshots go to SHOTS (default ./e2e-shots).
// Usage: node scripts/e2e.mjs [baseUrl]
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:8787";
const shots = process.env.SHOTS ?? path.resolve("e2e-shots");
mkdirSync(shots, { recursive: true });
const templateDir = path.resolve(import.meta.dirname, "../../../templates/react");

function source(dir) {
  const files = { "euclid.json": readFileSync(path.join(dir, "euclid.json"), "utf8"), "index.html": readFileSync(path.join(dir, "index.html"), "utf8") };
  const walk = (rel) => {
    for (const name of readdirSync(path.join(dir, rel))) {
      const r = `${rel}/${name}`;
      if (statSync(path.join(dir, r)).isDirectory()) walk(r);
      else if (!name.endsWith(".d.ts")) files[r] = readFileSync(path.join(dir, r), "utf8");
    }
  };
  walk("src");
  return files;
}

const step = (msg) => console.log(`• ${msg}`);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 430, height: 860 }, colorScheme: "light" });
const errors = [];
page.on("pageerror", (e) => errors.push(`shell: ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));

try {
  await page.goto(base);
  await page.getByLabel("Email").fill(`e2e-${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Your apps").waitFor();
  errors.length = 0; // the signed-out /v1/me check before sign-in is an expected 401
  await page.screenshot({ path: `${shots}/1-library-empty.png` });
  step("signed in; library shows");

  // Like an agent deploying through MCP: source only, no bundle.
  const app = await (await page.request.post(`${base}/v1/apps`, { data: { name: "Groceries", icon: "🛒", color: "#16a34a" } })).json();
  const dep = await page.request.post(`${base}/v1/apps/${app.id}/deployments`, { data: { files: source(templateDir), message: "first version" } });
  if (!dep.ok()) throw new Error(`deploy failed: ${await dep.text()}`);
  step("created app with a source-only deployment");

  await page.goto(`${base}/apps/${app.id}/develop`);
  await page.getByText("Ready", { exact: true }).waitFor({ timeout: 60_000 });
  await page.screenshot({ path: `${shots}/2-develop-built.png` });
  step("Develop built it in the browser");

  await page.getByRole("button", { name: "Make live" }).click();
  await page.getByText("Live", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Open" }).click();

  const frame = page.frameLocator("iframe");
  await frame.getByPlaceholder("Add something").waitFor({ timeout: 20_000 });
  step("app opened; SDK handshake completed");
  await frame.getByPlaceholder("Add something").fill("Oat milk");
  await frame.getByRole("button", { name: "Add" }).click();
  await frame.getByText("Oat milk").waitFor();
  await page.screenshot({ path: `${shots}/3-app-running.png` });
  step("data saved and listed through the SDK");

  await page.getByRole("link", { name: "Library" }).click();
  await page.getByText("Groceries").waitFor();
  await page.screenshot({ path: `${shots}/4-library.png` });
  step("back in the library");

  if (errors.length) throw new Error(`errors in the page:\n${errors.join("\n")}`);
  console.log(`PASS (screenshots in ${shots})`);
} catch (e) {
  await page.screenshot({ path: `${shots}/failure.png` }).catch(() => {});
  console.error(`FAIL: ${e.message}`);
  if (errors.length) console.error(errors.join("\n"));
  process.exitCode = 1;
} finally {
  await browser.close();
}
