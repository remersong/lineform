/* Two people in one app, filmed at the same moment from two signed-in browsers, then put side by side. */
import { spawnSync } from "child_process"; import { pw, Film, POINTER, ids, B, OUT } from "./film.mjs";
const who = ["mike", "lola"], bs = [];
const all = await Promise.all(who.map(async (k) => { const b = await pw.chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", args: ["--force-device-scale-factor=2", "--hide-scrollbars", "--window-size=620,827"] }); bs.push(b); const c = await b.newContext({ viewport: null }); await c.request.post(B + "/v1/auth/dev-login", { data: { email: k + "@example.com", surface: "web" } }); await c.addInitScript(POINTER); const p = await c.newPage(); await p.goto(`${B}/apps/${ids["good-dog"]}`); const f = new Film(p); f.at = [330, 420]; return f; }));
await all[0].wait(5000); const tag = (f, n) => f.p.frames().at(-1).getByLabel(n);
await Promise.all(all.map((f) => f.start())); await all[0].wait(900);
await all[1].click(tag(all[1], "Fed the dog")); await all[0].wait(3000); await all[0].click(tag(all[0], "Walked the dog")); await all[0].wait(3000);
console.log((await Promise.all(all.map((f) => f.p.frames().at(-1).locator("body").innerText()))).map((t) => t.replace(/\s+/g, " ").slice(0, 120)));
await Promise.all(all.map((f, i) => f.stop("_" + who[i], { width: 900 }))); await Promise.all(bs.map((b) => b.close()));
const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", `${OUT}/_mike.mp4`, "-i", `${OUT}/_lola.mp4`, "-filter_complex", "[0]pad=iw+40:ih:0:0:white[a];[a][1]hstack=shortest=1", "-c:v", "libx264", "-crf", "23", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", `${OUT}/web-duo.mp4`]); console.log(String(r.stderr) || "side by side made");
