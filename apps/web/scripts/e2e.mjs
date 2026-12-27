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
const appDir = path.resolve(import.meta.dirname, "../../../scripts/e2e-app");

function source(dir) {
  const files = { "lineform.json": readFileSync(path.join(dir, "lineform.json"), "utf8"), "index.html": readFileSync(path.join(dir, "index.html"), "utf8") };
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
  await page.goto(`${base}/signin`);
  await page.getByLabel("Email").fill(`e2e-${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("textbox").and(page.locator(":not([type=email])")).fill("Sam"); // a new account says what to call it
  await page.getByRole("button", { name: "Continue" }).click();
  // Home, with Apps and Requests in the nav.
  await page.getByRole("link", { name: "Apps", exact: true }).waitFor();
  errors.length = 0; // the signed-out /v1/me check before sign-in is an expected 401
  step("signed in");

  // Version 1, like an agent deploying through MCP: source only.
  const v1 = source(appDir);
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
  await deploy({ "src/App.tsx": v1["src/App.tsx"].replace(">Test app<", ">Version Two<") }, "Rename the heading");
  await page.goto(base);
  await page.getByText(/version 2 is ready to try/).waitFor(); // Home's Activity: a version to try
  await shot("2-home-new-version");
  await page.getByRole("link", { name: "Groceries", exact: true }).first().click(); // its card opens the app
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
  // The app page's "Drafts" group (the sidebar always has a Drafts link).
  if (await page.getByRole("heading", { name: "Drafts", exact: true }).count()) throw new Error("the rolled-back version 3 shouldn't be offered as a draft");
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

  // The web code editor: TypeScript knows the types, ⌘S checks the build, Save as draft makes a version.
  await page.setViewportSize({ width: 1280, height: 800 }); // a desktop tool
  await page.goto(`${base}/apps/${app.id}/manage`);
  await page.getByRole("button", { name: "Edit code" }).click();
  await page.locator(".monaco-editor .view-lines").waitFor({ timeout: 30_000 });
  await page.getByRole("tab", { name: /App\.tsx/ }).waitFor();
  const editorLines = page.locator(".monaco-editor .view-lines");
  const endOfFile = process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End"; // VS Code's own bindings
  const deleteCurrentLine = async () => {
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace"); // and the newline before it
  };
  await editorLines.click();
  await page.keyboard.press(endOfFile);
  await page.keyboard.type('\nexport const n: number = "not a number";');
  await page.locator(".monaco-editor .squiggly-error").first().waitFor({ timeout: 30_000 });
  step("editor: TypeScript flags a type error as you type");
  await deleteCurrentLine();
  await page.locator(".monaco-editor .squiggly-error").first().waitFor({ state: "detached", timeout: 30_000 });
  // Only an error if the SDK's types loaded (otherwise `lineform` would be `any`).
  await page.keyboard.type("\nexport const x = lineform.data.notARealMethod;");
  await page.locator(".monaco-editor .squiggly-error").first().waitFor({ timeout: 30_000 });
  step("editor: knows the SDK's types");
  await deleteCurrentLine();
  await page.keyboard.type("\nexport const broken = ;");
  await page.keyboard.press("ControlOrMeta+s");
  await page.getByRole("button", { name: /Expected|Unexpected/ }).first().waitFor({ timeout: 30_000 });
  await shot("9-editor-problem");
  step("editor: ⌘S checks the build and lists the error");
  await deleteCurrentLine();

  // Make and remove a file through the explorer.
  await page.getByRole("button", { name: "New file" }).click();
  await page.getByLabel("New file path").fill("src/scratch.ts");
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: /scratch\.ts/ }).waitFor();
  page.once("dialog", (d) => d.accept());
  await page.locator("aside li", { hasText: "scratch.ts" }).hover(); // row actions show on hover, like VS Code
  await page.getByRole("button", { name: "Delete src/scratch.ts" }).click();
  await page.locator("aside li", { hasText: "scratch.ts" }).waitFor({ state: "detached" });
  await page.getByRole("tab", { name: /App\.tsx/ }).click();
  step("editor: created and deleted a file");

  // Live preview: updates as you type, with nothing saved or uploaded.
  await page.getByRole("button", { name: "Preview" }).click();
  const previewFrame = page.frameLocator('iframe[title="Groceries preview"]');
  await previewFrame.getByRole("heading", { name: "Edited on disk" }).waitFor({ timeout: 60_000 });
  await page.locator("aside li", { hasText: "index.css" }).click();
  await editorLines.click();
  await page.keyboard.press(endOfFile);
  const typed = Date.now();
  await page.keyboard.type("\nh1 { color: rgb(255, 0, 0); }");
  const heading = previewFrame.getByRole("heading", { name: "Edited on disk" });
  for (let i = 0; i < 100 && (await heading.evaluate((el) => getComputedStyle(el).color).catch(() => "")) !== "rgb(255, 0, 0)"; i++) {
    await page.waitForTimeout(100);
  }
  if ((await heading.evaluate((el) => getComputedStyle(el).color)) !== "rgb(255, 0, 0)") throw new Error("the preview didn't pick up the CSS typed in the editor");
  await shot("11-editor-live-preview");
  step(`editor: the preview updated ${Date.now() - typed} ms after typing started (typing included)`);

  // Show on iPhone, as the App Store version of the hub opens it: a page in the browser that follows the editor.
  await page.getByRole("button", { name: "Show on iPhone" }).click();
  await page.getByRole("button", { name: /On iPhone/ }).waitFor();
  const phonePage = await browser.newPage({ viewport: { width: 390, height: 760 }, storageState: await page.context().storageState() });
  await phonePage.goto(`${base}/apps/${page.url().match(/apps\/([^/]+)/)[1]}/live`);
  const phoneHeading = phonePage.frameLocator('iframe[title="Groceries preview"]').getByRole("heading", { name: "Edited on disk" });
  await phoneHeading.waitFor({ timeout: 20_000 });
  const phoneColor = async (want) => {
    for (let i = 0; i < 150; i++) {
      if (((await phoneHeading.evaluate((el) => getComputedStyle(el).color, null, { timeout: 1000 }).catch(() => "")) === "rgb(255, 0, 0)") === want) return;
      await phonePage.waitForTimeout(100);
    }
    throw new Error("the live page didn't follow the editor");
  };
  await phoneColor(true);
  await phonePage.screenshot({ path: `${shots}/11b-live-page.png` });
  await page.bringToFront();
  await editorLines.click();
  await page.keyboard.press(endOfFile);
  await deleteCurrentLine();
  await phonePage.bringToFront();
  await phoneColor(false);
  await phonePage.close();
  await page.getByRole("button", { name: /On iPhone/ }).click();
  step("the live page for the phone opens the build and follows the editor");
  await page.getByRole("tab", { name: /App\.tsx/ }).click();

  await editorLines.click();
  await page.keyboard.press(endOfFile);
  await page.keyboard.type("\nexport const savedFromEditor = true;");
  await page.getByRole("button", { name: "Save as draft" }).click();
  await page.getByPlaceholder("What changed? (optional)").fill("Edited in the browser");
  await page.getByRole("dialog").getByRole("button", { name: "Save as draft" }).click();
  await page.getByText(/Saved as version/).first().waitFor({ timeout: 60_000 });
  await shot("10-editor-saved");
  await page.getByRole("button", { name: "Use this version" }).click();
  await frame.getByRole("heading", { name: "Edited on disk" }).waitFor({ timeout: 20_000 });
  const live = (await apiCall("GET", `/v1/apps/${app.id}/deployments`)).json.find((d) => d.live);
  const liveSrc = (await apiCall("GET", `/v1/deployments/${live.id}/source`)).json.files["src/App.tsx"];
  if (!liveSrc.includes("savedFromEditor") || /broken|not a number/.test(liveSrc)) throw new Error(`unexpected live source:\n${liveSrc}`);
  step("editor: saved as a draft and used; the live code has exactly the change");

  // What an app gets about someone (ADR-046): Alex opens Sam's app, which shows who it was told they are, and asks for a location.
  const invite = (await apiCall("POST", `/v1/apps/${app.id}/invites`, { role: "member" })).json.url;
  const src = (await apiCall("GET", `/v1/deployments/${live.id}/source`)).json.files;
  src["lineform.json"] = JSON.stringify({ ...JSON.parse(src["lineform.json"]), device: ["location"] });
  src["src/App.tsx"] = `import { lineform } from "@lineform/sdk";
import { useLineform, useMembers } from "@lineform/sdk/react";
import { useState } from "react";
export function App() {
  const { ready } = useLineform();
  const people = useMembers() ?? [];
  const [place, setPlace] = useState("");
  if (!ready) return null;
  return <main><p>me: {JSON.stringify(lineform.user.displayName)} {JSON.stringify(lineform.user.email)}</p><p>people: {people.map((p) => p.name).sort().join(", ")}</p>
    <button onClick={() => lineform.location.get().then((l) => setPlace("at " + l.latitude), (e) => setPlace(e.code))}>Where am I</button><p>place: {place}</p></main>;
}`;
  await deploy(src, "says who you are");
  await page.goto(`${base}/apps/${app.id}/manage`);
  await page.getByRole("button", { name: "Use this version" }).first().click({ timeout: 60_000 });
  await page.waitForTimeout(500);
  const alexContext = await browser.newContext({ viewport: { width: 430, height: 860 }, colorScheme: "light", geolocation: { latitude: 40.5, longitude: -74 }, permissions: ["geolocation"] });
  const alex = await alexContext.newPage();
  alex.on("pageerror", (e) => errors.push(`shell: ${e.message}`));
  const theirs = alex.frameLocator("iframe");
  await alex.goto(`${base}/signin`);
  await alex.getByLabel("Email").fill(`e2e-alex-${Date.now()}@example.com`);
  await alex.getByRole("button", { name: "Sign in" }).click();
  await alex.getByRole("textbox").and(alex.locator(":not([type=email])")).fill("Alex");
  await alex.getByRole("button", { name: "Continue" }).click();
  await alex.getByRole("link", { name: "Apps", exact: true }).waitFor();
  await alex.goto(invite);
  await alex.getByRole("button", { name: /^Join/ }).click();
  await alex.getByText("Share your name and picture with Groceries?").waitFor();
  if (await alex.locator("iframe").count()) throw new Error("the app loaded before Alex answered");
  await alex.screenshot({ path: `${shots}/12-share-name.png` });
  await alex.getByRole("button", { name: "Open without sharing" }).click();
  await theirs.getByText('me: null ""').waitFor({ timeout: 20_000 });
  await theirs.getByText("people: Sam, Someone").waitFor();
  await theirs.getByRole("button", { name: "Where am I" }).click();
  await alex.getByRole("button", { name: "Don't allow" }).click();
  await theirs.getByText("place: permission_denied").waitFor();
  await alex.getByRole("button", { name: "Groceries menu" }).click();
  await alex.getByRole("switch", { name: "Your location" }).click();
  await alex.screenshot({ path: `${shots}/13-permissions.png` });
  await alex.getByRole("switch", { name: "Your name and picture" }).click();
  await theirs.getByText('me: "Alex" ""').waitFor({ timeout: 20_000 });
  await theirs.getByText("people: Alex, Sam").waitFor();
  await alex.mouse.click(40, 700); // closes the menu
  await theirs.getByRole("button", { name: "Where am I" }).click();
  await theirs.getByText("place: at 40.5").waitFor();
  step("permissions: the app got no name, email or location until Alex said so");
  await alex.getByRole("button", { name: "Groceries menu" }).click();
  await alex.getByRole("button", { name: "Report Groceries" }).click();
  await alex.getByRole("radio", { name: "Spam or a scam" }).click();
  await alex.screenshot({ path: `${shots}/14-report-app.png` });
  await alex.getByRole("button", { name: "Send report" }).click();
  await alex.getByText("Report sent. Thanks.").waitFor();
  await alexContext.close();
  step("an app can be reported");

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
