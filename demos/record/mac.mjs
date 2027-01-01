// Films the real Mac app (DEMO_WORK=<scratch> node demos/record/mac.mjs, with the API on $API): the preview following the folder's files as
// they're saved, then pushing them. This script changes the files, where a person or an AI would.
import fs from "fs"; import { pw, Film, POINTER, S } from "./film.mjs";
const here = new URL("../..", import.meta.url).pathname, API = process.env.API ?? "http://localhost:8798";
const D = "/Users/Shared/Apps"; if (!fs.existsSync(D)) fs.mkdirSync(D); else if (!fs.existsSync(D + "/.film")) throw new Error(D + " isn't mine"); fs.writeFileSync(D + "/.film", ""); fs.rmSync(D + "/good-dog", { recursive: true, force: true });
fs.rmSync(S + "/rec/desk", { recursive: true, force: true }); fs.mkdirSync(S + "/rec/desk", { recursive: true });
const app = await pw._electron.launch({ args: [here + "apps/desktop", `--user-data-dir=${S}/rec/desk/data`, "--force-device-scale-factor=2"], env: { ...process.env, XDG_CONFIG_HOME: S + "/rec/desk/config", LINEFORM_DESKTOP_PICK_FILE: S + "/rec/desk/pick.txt", LINEFORM_DESKTOP_HIDDEN: "1" }, cwd: here + "apps/desktop" });
const w = await app.firstWindow(); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800)); await w.waitForTimeout(500); await w.evaluate(`(${POINTER})()`);
await w.getByLabel("Email").fill(process.env.WHO ?? "mike@example.com"); await w.getByLabel("Server").fill(API); await w.getByRole("button", { name: "Sign in" }).click(); await w.getByText("Your apps", { exact: true }).waitFor({ timeout: 15000 }); await w.waitForTimeout(1200);
fs.writeFileSync(S + "/rec/desk/pick.txt", D); const f = new Film(w);
try {
  await w.getByText("Good Dog").first().click(); await w.getByRole("button", { name: /Download to this Mac/ }).click(); await w.getByText(/Up to date with/).waitFor({ timeout: 15000 });
  await w.getByRole("button", { name: "Live preview" }).click(); await w.waitForTimeout(3500);
  await f.start(); await f.wait(1500); const css = D + "/good-dog/src/index.css", t = fs.readFileSync(css, "utf8"); if (!t.includes("#e5262b")) throw new Error("the collar's color moved");
  for (const c of ["#0a8f4e", "#1f5fd0"]) { fs.writeFileSync(css, t.replaceAll("#e5262b", c)); await f.wait(2400); }
  await f.click(w.getByPlaceholder("What changed? (optional)")); await f.type("Blue collar", 55); await f.wait(300); await f.click(w.getByRole("button", { name: "Push as new version" })); await w.getByText(/Saved version/).waitFor({ timeout: 20000 }); await f.wait(2200); await f.stop("mac");
} catch (e) { console.log("FAILED", e.message.slice(0, 400)); await w.screenshot({ path: S + "/film/fail-mac.png" }); }
await app.close();
