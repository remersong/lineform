// Drives the real desktop app with Playwright against a running API (DEV_AUTH=1): sign in → new app → push live →
// edit on disk (the app notices) → push a draft → someone else saves a version → push conflicts → pull and merge →
// push again. Uses a scratch config and folder, so your own settings aren't touched. Build first (pnpm build).
// Usage: node scripts/e2e.mjs [apiUrl]
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron as electron } from "playwright";

const apiUrl = process.argv[2] ?? "http://localhost:8787";
const root = path.resolve(import.meta.dirname, "..");
const scratch = mkdtempSync(path.join(tmpdir(), "euclid-desktop-e2e-"));
const shots = process.env.SHOTS ?? path.join(root, "e2e-shots");
const step = (m) => console.log(`• ${m}`);

const app = await electron.launch({
  args: [root],
  env: { ...process.env, XDG_CONFIG_HOME: path.join(scratch, "config"), EUCLID_DESKTOP_PICK_DIR: scratch },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1100, height: 720 });
const errors = [];
win.on("pageerror", (e) => errors.push(e.message));
const shot = (name) => win.screenshot({ path: `${shots}/${name}.png` });

try {
  await win.getByLabel("Email").fill(`desktop-${Date.now()}@example.com`);
  await win.getByLabel("Server").fill(apiUrl);
  await win.getByRole("button", { name: "Sign in" }).click();
  await win.getByText("Apps on this Mac").waitFor();
  step("signed in");

  await win.getByRole("button", { name: "Add" }).click();
  await win.getByRole("button", { name: "New app…" }).click();
  await win.getByLabel("Name").fill("Desktop Test");
  await win.getByRole("button", { name: "Create" }).click();
  await win.getByRole("heading", { name: "Desktop Test" }).waitFor();
  await win.getByText("Changes (5)").waitFor();
  const dir = path.join(scratch, "desktop-test");
  if (!existsSync(path.join(dir, ".euclid/types/node_modules/@euclid/sdk/index.d.ts"))) throw new Error("type definitions weren't written");
  const tsconfig = JSON.parse(readFileSync(path.join(dir, "tsconfig.json"), "utf8"));
  if (tsconfig.extends) throw new Error("the template's repo-relative tsconfig should have been replaced");
  await shot("1-new-app");
  step("created an app folder from the template, with editor types and a working tsconfig");

  await win.getByLabel("Make it live").check();
  await win.getByRole("button", { name: "Push as new version" }).click();
  await win.getByText(/Version 1.*is live/).waitFor({ timeout: 60_000 });
  await win.getByLabel("Make it live").uncheck();
  step("pushed version 1 and made it live");

  // Edit on disk, as in any editor: the app notices on its own.
  const appFile = path.join(dir, "src/App.tsx");
  writeFileSync(appFile, readFileSync(appFile, "utf8").replace(">My App<", ">From the desktop<"));
  await win.getByText("Changes (1)").waitFor({ timeout: 10_000 });
  await win.getByText("src/App.tsx").waitFor();
  await shot("2-change-detected");
  step("noticed a file edited on disk");
  await win.getByPlaceholder("What changed? (optional)").fill("New heading");
  await win.getByRole("button", { name: "Push as new version" }).click();
  await win.getByText(/Saved version 2.*as a draft/).waitFor({ timeout: 60_000 });
  step("pushed version 2 as a draft");

  // Someone else saves version 3 (say, in the web editor).
  const { token } = JSON.parse(readFileSync(path.join(scratch, "config/euclid/config.json"), "utf8"));
  const project = JSON.parse(readFileSync(path.join(dir, ".euclid/project.json"), "utf8"));
  const css = readFileSync(path.join(dir, "src/index.css"), "utf8").replace("#2563eb", "#16a34a");
  const res = await fetch(`${apiUrl}/v1/apps/${project.appId}/deployments`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ baseDeploymentId: project.baseDeploymentId, files: { "src/index.css": css }, message: "Green theme" }),
  });
  if (!res.ok) throw new Error(`couldn't save version 3: ${await res.text()}`);

  writeFileSync(appFile, readFileSync(appFile, "utf8").replace(">From the desktop<", ">Edited again<"));
  await win.getByText("Changes (1)").waitFor({ timeout: 10_000 });
  await win.getByRole("button", { name: "Refresh" }).click();
  await win.getByText(/Version 3.*is newer than your folder/).waitFor();
  await shot("3-behind");
  step("shows that version 3 is newer than the folder");

  await win.getByRole("button", { name: "Push as new version" }).click();
  await win.getByRole("dialog", { name: "The app changed" }).waitFor({ timeout: 60_000 });
  await shot("4-conflict");
  await win.getByRole("button", { name: "Pull and merge it into my folder" }).click();
  await win.getByText(/now starts from version 3/).waitFor({ timeout: 30_000 });
  if (!readFileSync(path.join(dir, "src/index.css"), "utf8").includes("#16a34a")) throw new Error("version 3's change wasn't merged in");
  if (!readFileSync(appFile, "utf8").includes("Edited again")) throw new Error("the local change was lost in the merge");
  step("push was refused; pull merged version 3 and kept the local edit");

  // Version 3 arrived as source only (like Claude's); the desktop app builds it.
  await win.getByRole("button", { name: "Needs build · Build" }).click();
  await win.getByText("Needs build · Build").waitFor({ state: "detached", timeout: 60_000 });
  step("built version 3, which arrived without a build");

  await win.getByRole("button", { name: "Push as new version" }).click();
  await win.getByText(/Saved version 4.*as a draft/).waitFor({ timeout: 60_000 });
  await shot("5-pushed-after-merge");
  step("pushed version 4 after merging");

  if (errors.length) throw new Error(`errors in the app:\n${errors.join("\n")}`);
  console.log(`PASS (screenshots in ${shots})`);
} catch (e) {
  await shot("failure").catch(() => {});
  console.error(`FAIL: ${e.message}`);
  if (errors.length) console.error(errors.join("\n"));
  process.exitCode = 1;
} finally {
  await app.close();
}
