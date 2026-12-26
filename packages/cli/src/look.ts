// `lineform look`: pictures of the app at phone size, for an AI that can't open the preview in a browser. It runs the preview
// in the Chrome or Edge that's already on the computer, hidden, and can tap and type first. Talks to it over a pipe (the
// DevTools protocol), so no port is opened and nothing is installed.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { LocalError } from "@lineform/local";

export type Action = { do: "tap" | "type"; text: string };

function findBrowser() {
  const home = homedir();
  const env = process.env;
  const candidates =
    process.platform === "darwin"
      ? ["Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"].flatMap((n) => [`/Applications/${n}.app/Contents/MacOS/${n}`, `${home}/Applications/${n}.app/Contents/MacOS/${n}`])
      : process.platform === "win32"
        ? [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [`${d}\\Google\\Chrome\\Application\\chrome.exe`, `${d}\\Microsoft\\Edge\\Application\\msedge.exe`])
        : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"];
  return [env.CHROME_PATH, ...candidates].find((c): c is string => !!c && existsSync(c));
}

/** Runs in the page: the app's own document is in the frame. */
const FIND = `(text) => {
  const frame = document.getElementById("frame"), doc = frame.contentDocument, want = text.trim().toLowerCase();
  const name = (e) => (e.getAttribute("aria-label") || e.innerText || e.placeholder || (e.labels && e.labels[0] && e.labels[0].innerText) || "").trim().toLowerCase();
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest("[inert]"); };
  const all = [...doc.querySelectorAll("button,a,input,textarea,select,label,[role=button],[role=tab],[role=switch]")].filter(shown).reverse();
  const el = all.find((e) => name(e) === want) || all.find((e) => name(e).startsWith(want)) || all.find((e) => name(e).includes(want));
  if (!el) return { names: [...new Set(all.map(name).filter(Boolean))].reverse().slice(0, 40) };
  el.scrollIntoView({ block: "center" });
  const r = el.getBoundingClientRect(), f = frame.getBoundingClientRect();
  return { x: f.x + r.x + r.width / 2, y: f.y + r.y + r.height / 2 };
}`;

export async function look(url: string, out: string, actions: Action[], dark: boolean) {
  const exe = findBrowser();
  if (!exe) throw new LocalError("This needs Chrome or Edge on this computer. Without one, open the preview in a browser instead.");
  const profile = mkdtempSync(path.join(tmpdir(), "lineform-look-"));
  const child = spawn(exe, ["--headless=new", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--hide-scrollbars", "--mute-audio", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const [input, output] = [child.stdio[3] as Writable, child.stdio[4] as Readable];
  const waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  let id = 0;
  let buffer = "";
  const gone = (why: string) => {
    for (const w of waiting.values()) w.no(new LocalError(`The browser ${why}. If you run commands in a sandbox, allow this one to run outside it.`));
    waiting.clear();
  };
  child.on("error", () => gone("couldn't start"));
  child.on("exit", () => gone("stopped before it finished"));
  input.on("error", () => {});
  output.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    for (let end; (end = buffer.indexOf("\0")) >= 0; buffer = buffer.slice(end + 1)) {
      const msg = JSON.parse(buffer.slice(0, end)) as { id?: number; result?: unknown; error?: { message: string } };
      const w = msg.id ? waiting.get(msg.id) : undefined;
      if (!w) continue;
      waiting.delete(msg.id!);
      if (msg.error) w.no(new Error(msg.error.message));
      else w.ok(msg.result);
    }
  });
  let sessionId: string | undefined;
  const send = (method: string, params: object = {}) =>
    new Promise<any>((ok, no) => {
      waiting.set(++id, { ok, no });
      input.write(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }) + "\0");
    });
  const run = async <T>(expression: string) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new LocalError(`Couldn't read the app: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value as T;
  };
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const timer = setTimeout(() => (gone("took too long"), child.kill()), 45_000);

  try {
    const { targetInfos } = await send("Target.getTargets");
    const page = targetInfos.find((t: { type: string }) => t.type === "page");
    ({ sessionId } = await send("Target.attachToTarget", { targetId: page.targetId, flatten: true }));
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    await send("Page.navigate", { url: `${url}/?bare` });
    // Drawn: the app has something on the screen, or the page has something to say about why not.
    const drawn = `(() => { const d = document.getElementById("frame")?.contentDocument; return !!d?.getElementById("root")?.childElementCount || document.getElementById("problem")?.hidden === false; })()`;
    for (let i = 0; i < 60 && !(await run<boolean>(drawn)); i++) await wait(200);
    await wait(900); // its data, and any opening animation

    for (const a of actions) {
      if (a.do === "type") await send("Input.insertText", { text: a.text });
      else {
        const at = await run<{ x?: number; y?: number; names?: string[] }>(`(${FIND})(${JSON.stringify(a.text)})`);
        if (at.x === undefined) throw new LocalError(`There's nothing called "${a.text}" to tap. On the screen now: ${at.names!.join(", ") || "nothing that can be tapped"}`);
        await wait(150);
        for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
      }
      await wait(600);
    }
    const { problem, text } = await run<{ problem: string; text: string }>(`({ problem: document.getElementById("problem").hidden ? "" : document.getElementById("problem").innerText, text: (document.getElementById("frame").contentDocument?.body?.innerText ?? "").slice(0, 1500) })`);
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, Buffer.from(data, "base64"));
    return { problem, text };
  } finally {
    clearTimeout(timer);
    waiting.clear();
    child.removeAllListeners("exit");
    const closed = new Promise((r) => child.once("exit", r));
    // Asked to close, so its own helpers stop too; they can still be writing to the profile for a moment after.
    sessionId = undefined;
    if (child.exitCode === null) send("Browser.close").catch(() => {});
    await Promise.race([closed, wait(3000)]);
    child.kill();
    for (let i = 0; i < 10; i++) {
      try {
        rmSync(profile, { recursive: true, force: true });
        break;
      } catch {
        await wait(200); // a leftover temporary folder isn't worth failing over
      }
    }
  }
}
