// Drives the real desktop app with Playwright against a running API (DEV_AUTH=1), covering the account-centric
// flows (ADR-023) and overwrite-only syncing (ADR-022): new app → push live → edit on disk → push → get a newer
// version → both sides changed: upload mine / discard mine → download an app that isn't on this Mac → choose a
// folder you already have. Uses a scratch config and folders. Build first (pnpm build).
// Usage: node scripts/e2e.mjs [apiUrl]
// LINEFORM_DESKTOP_APP=<Lineform.app> tests an installed copy instead (it signs in to the server it was installed from).
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { _electron as electron } from "playwright";

const apiUrl = process.argv[2] ?? "http://localhost:8787";
const root = path.resolve(import.meta.dirname, "..");
const testApp = path.resolve(root, "../../scripts/e2e-app");
const scratch = mkdtempSync(path.join(tmpdir(), "lineform-desktop-e2e-"));
const pickFile = path.join(scratch, "pick.txt");
const pick = (dir) => writeFileSync(pickFile, dir);
const shots = process.env.SHOTS ?? path.join(root, "e2e-shots");
const step = (m) => console.log(`• ${m}`);

const installed = process.env.LINEFORM_DESKTOP_APP;
const app = await electron.launch({
  ...(installed ? { executablePath: path.join(installed, "Contents/MacOS/Lineform"), args: [`--user-data-dir=${path.join(scratch, "data")}`] } : { args: [root] }),
  env: { ...process.env, XDG_CONFIG_HOME: path.join(scratch, "config"), LINEFORM_DESKTOP_PICK_FILE: pickFile, LINEFORM_DESKTOP_HIDDEN: "1" },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1100, height: 760 });
const errors = [];
win.on("pageerror", (e) => errors.push(e.message));
const shot = (name) => win.screenshot({ path: `${shots}/${name}.png` });
const refresh = () => win.getByRole("button", { name: "Refresh" }).click();
const refocus = () => win.evaluate(() => window.dispatchEvent(new Event("focus"))); // what switching back to the app does

// API helpers, as someone else (the web editor, Claude, another Mac) would change things.
let token;
const api = async (method, p, body) => {
  const res = await fetch(`${apiUrl}${p}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${p}: ${await res.text()}`);
  return res.json();
};
const read = (f) => readFileSync(f, "utf8");

try {
  await win.getByLabel("Email").fill(`desktop-${Date.now()}@example.com`);
  if (!installed) await win.getByLabel("Server").fill(apiUrl);
  await win.getByRole("button", { name: "Sign in" }).click();
  await win.getByText("Your apps", { exact: true }).waitFor(); // the sign-in tagline also says "Your apps"
  token = JSON.parse(read(path.join(scratch, "config/lineform/config.json"))).token;
  step("signed in");

  // A new app: on the account and in a folder.
  pick(scratch);
  await win.getByRole("button", { name: "New app" }).click();
  await win.getByLabel("Name").fill("Desktop Test");
  await win.getByRole("button", { name: "Create" }).click();
  await win.getByRole("heading", { name: "Desktop Test" }).waitFor();
  await win.getByText(/Changes in this folder/).first().waitFor();
  const dir = path.join(scratch, "desktop-test");
  if (!existsSync(path.join(dir, ".lineform/types/node_modules/@lineform/sdk/index.d.ts"))) throw new Error("type definitions weren't written");
  if (JSON.parse(read(path.join(dir, "tsconfig.json"))).extends) throw new Error("the template's repo-relative tsconfig should have been replaced");
  // From here on it's the tests' own app instead of the starter one.
  for (const f of ["src", "server"]) rmSync(path.join(dir, f), { recursive: true, force: true });
  cpSync(testApp, dir, { recursive: true });
  await win.getByText("Changes in this folder (6)").waitFor({ timeout: 10_000 });
  await win.getByLabel("Make it live").check();
  await win.getByRole("button", { name: "Push as new version" }).click();
  await win.getByText(/Version 1.*is live/).waitFor({ timeout: 60_000 });
  step("new app created in a folder and pushed live");

  const appFile = path.join(dir, "src/App.tsx");
  const cssFile = path.join(dir, "src/index.css");
  writeFileSync(appFile, read(appFile).replace(">Test app<", ">From the desktop<"));
  await win.getByText("1 change to push").waitFor({ timeout: 10_000 });
  await win.getByLabel("Make it live").uncheck();
  await win.getByRole("button", { name: "Push as new version" }).click();
  await win.getByText(/Saved version 2.*as a draft/).waitFor({ timeout: 60_000 });
  step("edit on disk noticed (sidebar too) and pushed as version 2");

  // Handing the folder to an AI: it opens there with the request written, the guide is in the folder, and the preview opens here.
  rmSync(path.join(dir, "CLAUDE.md"), { force: true });
  await win.getByLabel("What do you want to change?").fill("Bigger buttons & a + sign");
  for (const [name, start, folder, text] of [["Ask Claude Code", "claude://code/new?", "folder", "q"], ["Ask Codex", "codex://new?", "path", "prompt"]]) {
    rmSync(`${pickFile}.opened`, { force: true });
    await win.getByRole("button", { name }).click();
    for (let i = 0; i < 50 && !existsSync(`${pickFile}.opened`); i++) await new Promise((r) => setTimeout(r, 100));
    const url = new URL(read(`${pickFile}.opened`));
    if (!url.href.startsWith(start) || url.searchParams.get(folder) !== dir || !url.searchParams.get(text).endsWith("Bigger buttons & a + sign")) throw new Error(`wrong link for ${name}: ${url.href}`);
  }
  if (!existsSync(path.join(dir, "CLAUDE.md"))) throw new Error("the guide wasn't added to the folder");
  await win.getByRole("button", { name: "Live preview", pressed: true }).waitFor();
  await shot("0-ask-an-ai");
  await win.getByRole("button", { name: "Live preview" }).click();
  if (await win.getByText(/change(s)? to push/).count()) throw new Error("the guide counted as a change to the app");
  step("asking an AI opens the folder there, with the request written");

  // Someone else saves version 3; with no local changes, getting it is a plain replace.
  const { appId } = JSON.parse(read(path.join(dir, ".lineform/project.json")));
  const v2 = (await api("GET", `/v1/apps/${appId}/deployments`))[0];
  const v3 = await api("POST", `/v1/apps/${appId}/deployments`, { baseDeploymentId: v2.id, files: { "src/index.css": read(cssFile).replace("#2563eb", "#16a34a") }, message: "Green theme" });
  await refresh();
  await win.getByText(/Version 3.*is available/).waitFor();
  await shot("1-version-available");
  await win.getByRole("button", { name: "Get version 3" }).click();
  await win.getByText(/Your folder now has.*version 3/).waitFor();
  if (!read(cssFile).includes("#16a34a")) throw new Error("version 3 wasn't written to the folder");
  step("got version 3 (no local changes, so a plain replace)");

  // Both sides changed → upload mine.
  await api("POST", `/v1/apps/${appId}/deployments`, { baseDeploymentId: v3.id, files: { "src/index.css": read(cssFile).replace("#16a34a", "#dc2626") }, message: "Red theme" });
  writeFileSync(appFile, read(appFile).replace(">From the desktop<", ">Mine wins<"));
  await win.getByText("Changed here and elsewhere").waitFor({ timeout: 10_000 }); // the sidebar knows both sides moved
  await refresh();
  await win.getByText(/Which should win\?/).waitFor();
  await shot("2-both-changed");
  await win.getByRole("button", { name: "Upload mine" }).click();
  await win.getByText(/Saved version 5.*as a draft/).waitFor({ timeout: 60_000 });
  const v5 = (await api("GET", `/v1/apps/${appId}/deployments`))[0];
  const v5src = (await api("GET", `/v1/deployments/${v5.id}/source`)).files;
  if (!v5src["src/App.tsx"].includes("Mine wins") || v5src["src/index.css"].includes("#dc2626")) throw new Error("version 5 should be exactly my files");
  step("both sides changed: 'Upload mine' made my files version 5 (nothing merged)");

  // Both sides changed → discard mine.
  await api("POST", `/v1/apps/${appId}/deployments`, { baseDeploymentId: v5.id, files: { "src/App.tsx": v5src["src/App.tsx"].replace(">Mine wins<", ">Theirs wins<") }, message: "Their heading" });
  writeFileSync(cssFile, read(cssFile) + "\n/* local tweak */\n");
  await win.getByText("Changed here and elsewhere").waitFor({ timeout: 10_000 });
  await refresh();
  await win.getByRole("button", { name: "Discard mine and get version 6" }).click();
  await win.getByRole("dialog", { name: "Discard your changes?" }).waitFor();
  await shot("3-discard-confirm");
  await win.getByRole("button", { name: "Discard and get version 6" }).click();
  await win.getByText(/Your folder now has.*version 6/).waitFor();
  if (read(cssFile).includes("local tweak") || !read(appFile).includes("Theirs wins")) throw new Error("folder should be exactly version 6");
  step("both sides changed: 'Discard mine' replaced the folder with version 6 after confirming");

  // An app made elsewhere shows up as "Not on this Mac"; download it.
  const elsewhere = await api("POST", "/v1/apps", { name: "Made Elsewhere" });
  const appFiles = { "lineform.json": read(path.join(testApp, "lineform.json")), "index.html": read(path.join(testApp, "index.html")) };
  for (const f of ["App.tsx", "main.tsx", "index.css", "card.tsx"]) appFiles[`src/${f}`] = read(path.join(testApp, "src", f));
  await api("POST", `/v1/apps/${elsewhere.id}/deployments`, { files: appFiles, message: "first" });
  await refocus();
  await win.getByRole("button", { name: /Made Elsewhere/ }).click();
  await win.getByText("Not on this Mac").first().waitFor();
  await shot("4-not-on-this-mac");
  pick(scratch);
  await win.getByRole("button", { name: "Download to this Mac…" }).click();
  await win.getByText(/Up to date with version 1/).waitFor({ timeout: 20_000 });
  if (!existsSync(path.join(scratch, "made-elsewhere/src/App.tsx"))) throw new Error("download didn't write the files");
  step("downloaded an app that wasn't on this Mac");

  // A folder you already have: choose it, and differences show up as changes.
  const located = await api("POST", "/v1/apps", { name: "Already Have It" });
  await api("POST", `/v1/apps/${located.id}/deployments`, { files: appFiles, message: "first" });
  const have = path.join(scratch, "my-copy");
  cpSync(testApp, have, { recursive: true });
  writeFileSync(path.join(have, "src/App.tsx"), read(path.join(have, "src/App.tsx")).replace(">Test app<", ">My local copy<"));
  await refocus();
  await win.getByRole("button", { name: /Already Have It/ }).click();
  pick(have);
  await win.getByRole("button", { name: "I already have it: choose folder…" }).click();
  await win.getByText(/Changes in this folder \(1\)/).waitFor({ timeout: 20_000 });
  await shot("5-located-folder");
  step("chose an existing folder; its difference from the newest version shows as a change");

  // Live preview: the app from the folder, rebuilt on every save, with test data from a dev session.
  await win.getByRole("button", { name: /Desktop Test/ }).click();
  await win.getByRole("button", { name: "Live preview" }).click();
  const preview = win.frameLocator('iframe[title="Desktop Test preview"]');
  await preview.getByRole("heading", { name: "Theirs wins" }).waitFor({ timeout: 30_000 });
  await preview.getByPlaceholder("Add something").fill("Preview item");
  await preview.getByRole("button", { name: "Add" }).click();
  await preview.getByText("Preview item").waitFor();
  step("live preview runs the folder's app and saves test data");

  let t = Date.now();
  writeFileSync(appFile, read(appFile).replace(">Theirs wins<", ">Updated live<"));
  await preview.getByRole("heading", { name: "Updated live" }).waitFor({ timeout: 10_000 });
  step(`saving a file updated the preview in ${Date.now() - t} ms`);
  await shot("6-live-preview");

  // A collection that exists only in the local lineform.json works in the preview (dev session manifest).
  const manifestFile = path.join(dir, "lineform.json");
  const m = JSON.parse(read(manifestFile));
  m.collections.notes = { access: "private" };
  writeFileSync(manifestFile, JSON.stringify(m, null, 2));
  writeFileSync(appFile, read(appFile).replaceAll('"items"', '"notes"'));
  await preview.getByPlaceholder("Add something").waitFor({ timeout: 10_000 });
  await win.waitForTimeout(1500); // let the new token for the changed lineform.json arrive
  await preview.getByPlaceholder("Add something").fill("Unpushed collection works");
  await preview.getByRole("button", { name: "Add" }).click();
  await preview.getByText("Unpushed collection works").waitFor({ timeout: 10_000 });
  step("a collection added only in the local lineform.json works in the preview");

  // A broken save keeps the last good preview and shows the errors; fixing it recovers.
  const good = read(appFile);
  t = Date.now();
  writeFileSync(appFile, good + "\nexport const broken = ;\n");
  await win.getByText(/Doesn't build/).waitFor({ timeout: 10_000 });
  await preview.getByRole("heading", { name: "Updated live" }).waitFor();
  await shot("7-preview-error");
  writeFileSync(appFile, good);
  await win.getByText(/Doesn't build/).waitFor({ state: "detached", timeout: 10_000 });
  step("a broken save showed the error over the last good preview; fixing it cleared it");

  // The card workbench: the app's card, drawn from test data at both library sizes.
  await win.getByRole("tab", { name: "Card" }).click();
  await win.getByText("Small, 167×196").waitFor({ timeout: 20_000 });
  await win.getByRole("radio", { name: "No data" }).click();
  await win.frameLocator('iframe[title="Card"]').first().getByText("Nothing yet").waitFor({ timeout: 10_000 });
  if (await win.getByRole("alert").count()) throw new Error("the card reported a problem");
  await shot("8-card");
  step("the Card tab shows the app's card from test data and with no data");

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
