import { pw, Film, POINTER, ids, B } from "./film.mjs";
const b = await pw.chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", args: ["--force-device-scale-factor=2", "--hide-scrollbars", "--window-size=1280,887"] });
const c = await b.newContext({ viewport: null, colorScheme: "light" }); await c.request.post(B + "/v1/auth/dev-login", { data: { email: "mike@example.com", surface: "web" } }); await c.addInitScript(POINTER);
const p = await c.newPage(), f = new Film(p), g = ids.freezer, t0 = () => ((Date.now() - f.t) / 1000).toFixed(1);
if (process.argv[2] === "versions") {
  await p.goto(`${B}/apps/${g}`); await f.wait(5000); await f.start(); f.t = Date.now(); await f.wait(1800);
  await f.click(p.getByRole("button", { name: "Try it" }).or(p.getByRole("link", { name: "Try it" })), 800); console.log("try", t0()); await f.wait(3800);
  console.log((await p.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 200));
  await f.click(p.getByRole("button", { name: "Use this version" }), 800); console.log("use", t0()); await f.wait(4500); await f.stop("web-versions");
} else {
  await p.goto(`${B}/apps/${ids["et-tu"]}`); await f.wait(2500); await p.goto(`${B}/apps/${ids.pedalboard}`); await f.wait(2500); await p.goto(`${B}/apps/${ids["window-seat"]}`); await f.wait(2500);
  await p.goto(`${B}/apps/${g}`); await f.wait(2500); await p.goto(B + "/"); await f.wait(4500); await f.start(); await f.wait(900);
  await f.click(p.getByRole("link", { name: "Apps", exact: true })); await f.wait(2000); await f.click(p.locator("main").getByText("Pedalboard").first(), 800); console.log(p.url().replace(ids.pedalboard, "PEDALBOARD")); await f.wait(4200); await f.stop("web-apps");
}
await b.close();
