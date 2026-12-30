/* Films a page as it's used: smooth pointer, frames from the browser itself, one mp4 and one still. */
import { createRequire } from "module"; import fs from "fs"; import { spawnSync } from "child_process";
export const S = process.env.DEMO_WORK, repo = process.env.HOME + "/Desktop/Projects/Software/GitHub/euclid", B = "http://localhost:8798", OUT = S + "/film";
export const pw = createRequire(repo + "/apps/web/x.js")("playwright"); export const { ids, who } = JSON.parse(fs.readFileSync(S + "/rec/ids.json"));
export const POINTER = () => { if (window !== top) return; const put = () => { const d = document.createElement("div"); d.id = "film-pointer"; d.style.cssText = "position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:22px;height:22px;transform:translate(-50px,-50px)"; d.innerHTML = '<svg width="22" height="28" viewBox="0 0 22 28"><path d="M2 2v20l5-5 3.5 8 4-1.7-3.5-7.8H18z" fill="#111" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>'; document.documentElement.append(d); return d; }; let d; window.__point = (x, y) => { d = document.getElementById("film-pointer") ?? put(); d.style.transform = `translate(${x - 2}px,${y - 2}px)`; }; };
export class Film {
  at = [700, 480];
  constructor(page) { this.p = page; }
  wait = (ms) => this.p.waitForTimeout(ms);
  async show() { await this.p.evaluate(([x, y]) => window.__point?.(x, y), this.at).catch(() => {}); }
  async move(x, y, ms = 550) { const [a, b] = this.at, t0 = Date.now(); for (;;) { const t = Math.min(1, (Date.now() - t0) / ms), k = t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2; this.at = [a + (x - a) * k, b + (y - b) * k]; await this.p.mouse.move(...this.at); await this.show(); if (t >= 1) break; await new Promise(r => setTimeout(r, 12)); } }
  async to(l, ms) { const b = await l.first().boundingBox({ timeout: 6000 }); if (!b) throw new Error("nothing at " + l); await this.move(b.x + b.width / 2, b.y + b.height / 2, ms); return b; }
  async click(l, ms) { await this.to(l, ms); await this.wait(120); await this.p.mouse.down(); await this.wait(60); await this.p.mouse.up(); await this.wait(60); await this.show(); }
  async type(t, d = 55) { await this.p.keyboard.type(t, { delay: d }); }
  async scroll(dy, ms = 900) { const n = Math.round(ms / 16); let done = 0; for (let i = 1; i <= n; i++) { const t = i / n, k = t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2, to = dy * k; await this.p.mouse.wheel(0, to - done); done = to; await this.wait(12); } }
  async start() { this.dir = fs.mkdtempSync(S + "/rec/f-"); this.frames = []; this.c = await this.p.context().newCDPSession(this.p); this.c.on("Page.screencastFrame", async (f) => { if (this.over) return; const n = this.dir + "/" + String(this.frames.length).padStart(5, "0") + ".jpg"; this.frames.push([n, f.metadata.timestamp]); fs.writeFileSync(n, Buffer.from(f.data, "base64")); this.c.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {}); }); await this.c.send("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: 2880, maxHeight: 2000, everyNthFrame: 1 }); await this.show(); }
  async stop(name, { width = 1600, crop = "" } = {}) {
    await this.wait(300); this.over = true; const end = Date.now() / 1000; await this.c.send("Page.stopScreencast"); fs.mkdirSync(OUT, { recursive: true });
    const f = this.frames, list = f.map(([n, t], i) => `file '${n}'\nduration ${Math.max(.01, (f[i + 1]?.[1] ?? end) - t).toFixed(4)}`).join("\n") + `\nfile '${f.at(-1)[0]}'\n`; fs.writeFileSync(this.dir + "/l.txt", list);
    const vf = `${crop ? crop + "," : ""}scale=${width}:-2:flags=lanczos:in_range=full:out_range=limited:in_color_matrix=bt601:out_color_matrix=bt709,fps=30`, r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", this.dir + "/l.txt", "-vf", vf, "-c:v", "libx264", "-crf", "23", "-preset", "slow", "-tune", "animation", "-pix_fmt", "yuv420p", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", "-an", `${OUT}/${name}.mp4`]); if (r.status) throw new Error(String(r.stderr).slice(0, 300));
    fs.rmSync(this.dir, { recursive: true, force: true }); console.log(name, f.length, "frames", (end - f[0][1]).toFixed(1) + "s", Math.round(fs.statSync(`${OUT}/${name}.mp4`).size / 1024) + " KB");
  }
}
