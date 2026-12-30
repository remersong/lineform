import fs from "fs"; import { pw, Film, POINTER, S, repo } from "./film.mjs";
const D = "/Users/Shared/Apps"; if (!fs.existsSync(D)) fs.mkdirSync(D); else if (!fs.existsSync(D + "/.film")) throw new Error(D + " isn't mine"); fs.writeFileSync(D + "/.film", ""); fs.rmSync(D + "/good-dog", { recursive: true, force: true });
fs.rmSync(S + "/rec/desk", { recursive: true, force: true }); fs.mkdirSync(S + "/rec/desk", { recursive: true });
const app = await pw._electron.launch({ args: [repo + "/apps/desktop", `--user-data-dir=${S}/rec/desk/data`, "--force-device-scale-factor=2"], env: { ...process.env, XDG_CONFIG_HOME: S + "/rec/desk/config", LINEFORM_DESKTOP_PICK_FILE: S + "/rec/desk/pick.txt", LINEFORM_DESKTOP_HIDDEN: "1" }, cwd: repo + "/apps/desktop" });
const w = await app.firstWindow(); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800)); await w.waitForTimeout(500); await w.evaluate(`(${POINTER})()`);
await w.getByLabel("Email").fill("mike@example.com"); await w.getByLabel("Server").fill("http://localhost:8798"); await w.getByRole("button", { name: "Sign in" }).click(); await w.getByText("Your apps", { exact: true }).waitFor({ timeout: 15000 }); await w.waitForTimeout(1200);
fs.writeFileSync(S + "/rec/desk/pick.txt", D); const f = new Film(w);
try {
  await f.start(); await f.wait(600); await f.click(w.getByText("Good Dog").first()); await f.wait(700); await f.click(w.getByRole("button", { name: /Download to this Mac/ })); await w.getByText(/Up to date with/).waitFor({ timeout: 15000 }); await f.wait(1000);
  await f.click(w.getByRole("button", { name: "Live preview" })); await f.wait(4500);
  const css = D + "/good-dog/src/index.css", t = fs.readFileSync(css, "utf8"); for (const c of ["#0a8f4e", "#e88a00"]) { fs.writeFileSync(css, t.replaceAll("#1f5fd0", c)); await f.wait(2400); }
  console.log((await w.locator("body").innerText()).replace(/\s+/g, " ").slice(150, 620)); await f.stop("mac");
} catch (e) { console.log("FAILED", e.message.slice(0, 400)); await w.screenshot({ path: S + "/film/fail-mac.png" }); }
await app.close();
