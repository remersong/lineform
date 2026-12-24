// Browser smoke test of the web experience, against a running API with DEV_AUTH=1 (cd apps/api && pnpm dev).
// Walks the core flows: first version built in the browser and made live → data saved → a new version shows up as
// "ready to try" → tried as a draft (test data) → used → a broken version crashes → one-click back to the previous
// version → data export. Screenshots go to SHOTS (default ./e2e-shots).
// Usage: node scripts/e2e.mjs [baseUrl]
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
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
const shot = (name) => page.screenshot({ path: `${shots}/${name}.png` });
const frame = page.frameLocator("iframe");
// API calls from inside the page, so they use the browser's own session cookie, exactly like the shell.
const apiCall = (method, url, body) =>
  page.evaluate(
    async ([method, url, body]) => {
      const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      return { ok: res.ok, status: res.status, json: await res.json().catch(() => null) };
    },
    [method, url, body],
  );

try {
  await page.goto(base);
  await page.getByLabel("Email").fill(`e2e-${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Exact match: the login page's tagline also contains "Your apps".
  await page.getByRole("heading", { name: "Your apps", exact: true }).waitFor();
  errors.length = 0; // the signed-out /v1/me check before sign-in is an expected 401
  step("signed in");

  // Version 1, like an agent deploying through MCP: source only.
  const v1 = source(templateDir);
  const app = (await apiCall("POST", "/v1/apps", { name: "Groceries", icon: "🛒", color: "#16a34a" })).json;
  const deploy = async (files, message) => {
    const res = await apiCall("POST", `/v1/apps/${app.id}/deployments`, { files, message });
    if (!res.ok) throw new Error(`deploy failed: ${JSON.stringify(res.json)}`);
  };
  await deploy(v1, "first version");

  await page.goto(`${base}/apps/${app.id}/manage`);
  await page.getByRole("button", { name: "Use this version" }).waitFor({ timeout: 60_000 });
  await shot("1-app-page-draft");
  await page.getByRole("button", { name: "Use this version" }).click();
  await page.getByText("Live", { exact: true }).waitFor();
  step("version 1 built in the browser and made live from the app page");

  await page.getByRole("button", { name: "Open" }).click();
  await frame.getByPlaceholder("Add something").fill("Oat milk");
  await frame.getByRole("button", { name: "Add" }).click();
  await frame.getByText("Oat milk").waitFor();
  step("data saved through the SDK");

  // Version 2 arrives (e.g. Claude changed the heading). The owner sees it without visiting the app page.
  await deploy({ "src/App.tsx": v1["src/App.tsx"].replace(">My App<", ">Version Two<") }, "Rename the heading");
  await page.goto(base);
  await page.getByText("New version").waitFor();
  await shot("2-library-new-version");
  await page.getByRole("link", { name: /Groceries/ }).first().click();
  await page.getByText(/is ready to try/).waitFor();
  await shot("3-ready-to-try");
  await page.getByRole("button", { name: "Build and try" }).click();
  await page.getByText(/Trying/).waitFor({ timeout: 60_000 });
  await frame.getByRole("heading", { name: "Version Two" }).waitFor();
  if (await frame.getByText("Oat milk").count()) throw new Error("draft should use test data, not real data");
  await shot("4-trying-draft");
  step("version 2: 'ready to try' → draft with test data");
  await page.getByRole("button", { name: "Use this version" }).click();
  await frame.getByRole("heading", { name: "Version Two" }).waitFor();
  await frame.getByText("Oat milk").waitFor();
  step("version 2 used; real data is still there");

  // Version 3 is broken: it crashes on render.
  await deploy({ "src/App.tsx": `export function App(): never {\n  throw new Error("Kaboom in version 3");\n}\n` }, "Broken on purpose");
  await page.goto(`${base}/apps/${app.id}/manage`);
  await page.getByRole("button", { name: "Use this version" }).waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "Use this version" }).click();
  await page.getByText("Live", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Open" }).click();
  await page.getByText("Something went wrong in this app").waitFor({ timeout: 20_000 });
  await shot("5-crash-notice");
  step("broken version 3 shows a notice instead of a blank screen");
  await page.getByRole("button", { name: "Go back to the previous version" }).click();
  await frame.getByRole("heading", { name: "Version Two" }).waitFor({ timeout: 20_000 });
  await frame.getByText("Oat milk").waitFor();
  await shot("6-back-to-previous");
  step("one click back to version 2");
  errors.length = 0; // version 3's crash logs to the console by design

  const exported = (await apiCall("GET", `/v1/apps/${app.id}/export`)).json;
  if (exported.data.items?.[0]?.text !== "Oat milk") throw new Error(`export missing data: ${JSON.stringify(exported.data)}`);
  if (exported.liveVersion?.number !== 2) throw new Error(`export should describe live version 2, got ${exported.liveVersion?.number}`);
  await page.goto(`${base}/apps/${app.id}/manage`);
  await page.getByText("Previous versions").waitFor();
  if (await page.getByText("Drafts").count()) throw new Error("the rolled-back version 3 shouldn't be offered as a draft");
  await shot("7-app-page");
  step("export has the data and the live version's source");

  // Download version 2 as a zip, edit it on disk, upload it back as a draft.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download version 2" }).click();
  const zipped = unzipSync(readFileSync(await (await download).path()));
  const appFile = Object.keys(zipped).find((p) => p.endsWith("src/App.tsx"));
  zipped[appFile] = strToU8(strFromU8(zipped[appFile]).replace(">Version Two<", ">Edited on disk<"));
  const edited = `${shots}/edited.zip`;
  writeFileSync(edited, zipSync(zipped));
  await page.getByRole("button", { name: "Upload files" }).click();
  await page.locator('input[type=file][accept=".zip"]').setInputFiles(edited);
  await page.getByText("1 file changed").waitFor();
  await page.getByText(/You downloaded version 2/).waitFor(); // version 3 (the broken one) is newer
  await shot("8-upload-summary");
  await page.getByRole("button", { name: "Save as draft" }).click();
  await page.getByRole("button", { name: "Use this version" }).waitFor({ timeout: 60_000 });
  await page.getByRole("button", { name: "Use this version" }).click();
  await page.getByRole("button", { name: "Open" }).click();
  await frame.getByRole("heading", { name: "Edited on disk" }).waitFor({ timeout: 20_000 });
  step("downloaded a version, edited it on disk, uploaded it, and it went live");

  if (errors.length) throw new Error(`errors in the page:\n${errors.join("\n")}`);
  console.log(`PASS (screenshots in ${shots})`);
} catch (e) {
  await shot("failure").catch(() => {});
  console.error(`FAIL: ${e.message}`);
  if (errors.length) console.error(errors.join("\n"));
  process.exitCode = 1;
} finally {
  await browser.close();
}
