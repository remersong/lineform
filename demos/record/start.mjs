// Films the way in to making an app (DEMO_WORK=<scratch> API=<server> node demos/record/start.mjs): what you want, which AI, one way to do it, its steps.
import { pw, Film, POINTER } from "./film.mjs";
const API = process.env.API ?? "http://localhost:8798", b = await pw.chromium.launch({ channel: "chrome" }), x = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, baseURL: API }), p = await x.newPage();
await p.addInitScript(POINTER); await p.goto("/signin"); await p.getByLabel("Email").fill(process.env.WHO ?? "mike@example.com"); await p.getByRole("button", { name: "Sign in", exact: true }).click(); await p.getByRole("button", { name: "New app" }).waitFor({ timeout: 15000 });
await p.goto("/start"); await p.getByRole("button", { name: "Whose turn it is" }).waitFor(); await p.waitForTimeout(800);
const f = new Film(p); await f.start(); await f.wait(900);
await f.click(p.getByRole("button", { name: "Whose turn it is" })); await f.wait(1500); await f.click(p.getByRole("button", { name: "Next" })); await f.wait(1300);
await f.click(p.getByRole("button", { name: "Claude, and I pay for it" })); await f.wait(2400); await f.click(p.getByRole("link", { name: "Start", exact: true })); await f.wait(2600);
await f.stop("web-start"); await b.close();
