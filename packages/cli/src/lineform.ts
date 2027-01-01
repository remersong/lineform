// The Lineform helper (ADR-040): what an AI coding tool downloads as lineform.mjs to make apps on someone's computer. One
// file, needs only Node. Its output is read by an AI as often as by a person, so it says what happened and what to run next.
// The operations are the CLI's and desktop app's (@lineform/local); the builder and template come from the site.
import { spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  Api,
  browserSignIn,
  buildFolder,
  BuildFailedError,
  ConflictError,
  createProject,
  describePackages,
  downloadApp,
  findProject,
  LocalChangesError,
  LocalError,
  promote,
  pull,
  push,
  Remote,
  saveProject,
  signInMethods,
  VIA,
  writeTypeDefinitions,
  type App,
  type Deployment,
} from "@lineform/local";
import { look, type Action } from "./look";
import { startPreview } from "./preview";
import { HOME, ORIGIN, siteFiles, typeDefinitions, typeProblems } from "./site-host";

declare const __VERSION__: string; // a hash of this file, set by build-helper.mjs
const RUN = "node lineform.mjs";
const SELF = fileURLToPath(import.meta.url);

const HELP = `Lineform helper: make an app and put it on phones. Run it from the app's folder.

  ${RUN} login                 sign in, in the browser. --link if the person is at another computer than this one
  ${RUN} new "App name"        make an app, in its own folder. --in "folder" says where
  ${RUN} open <app>            get an app you already have, to change it
  ${RUN} apps                  list your apps
  ${RUN} check                 build it and list errors and warnings. Saves nothing
  ${RUN} preview [--port N]    show it at a local address with test data, updating on every save
  ${RUN} look                  take a picture of it at phone size. First: --tap "Add", --type "Milk", --dark
  ${RUN} save "what changed"   save a new version as a draft. Nobody else sees it yet
  ${RUN} live                  make the newest draft live, for everyone in the app. Ask the person first
  ${RUN} logs [--drafts]       what the app's server printed and its errors, live or for drafts
  ${RUN} pull [--force]        replace this folder's files with the newest version
  ${RUN} update                get the newest helper
`;

// --- signing in: one token per site, in ~/.lineform/config.json ---

type Config = { sites?: Record<string, { token: string; email: string }>; /** Sign-in links nobody has answered yet. */ links?: Record<string, { secret: string; url: string; expiresAt: string }> };
const CONFIG = path.join(HOME, "config.json");
const readConfig = (): Config => (existsSync(CONFIG) ? (JSON.parse(readFileSync(CONFIG, "utf8")) as Config) : {});

function writeConfig(config: Config) {
  mkdirSync(HOME, { recursive: true });
  writeFileSync(CONFIG, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  chmodSync(CONFIG, 0o600);
}
function saveSignIn(token: string, email: string) {
  const { links, ...config } = readConfig();
  writeConfig({ ...config, sites: { ...config.sites, [ORIGIN]: { token, email } } });
}

/** How long to wait for an answer before saying there isn't one yet: AI tools stop commands that take long. */
const LINK_WAIT_MS = 20_000;

/**
 * Signing in when the person is at another computer (ADR-049). The first run prints a link and stops, because many AI tools can't pass on
 * what a command says until it ends. The next run finishes.
 */
async function signInByLink(label: string) {
  const site = new Api(ORIGIN);
  const waiting = readConfig().links?.[ORIGIN];
  if (waiting && waiting.expiresAt > new Date().toISOString()) {
    for (const until = Date.now() + LINK_WAIT_MS; ; await new Promise((r) => setTimeout(r, 2000))) {
      let answer: { status: string; token?: string };
      try {
        answer = await site.post<{ status: string; token?: string }>("/v1/auth/link/token", { secret: waiting.secret });
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (status !== 403 && status !== 404) throw e;
        writeConfig({ ...readConfig(), links: {} });
        throw new LocalError(status === 403 ? `They said no to signing in. If they change their mind, run: ${RUN} login --link` : `That link was already used or ran out. For a new one, run: ${RUN} login --link`);
      }
      if (answer.token) {
        const me = await new Api(ORIGIN, answer.token).get<{ email: string }>("/v1/me");
        saveSignIn(answer.token, me.email);
        return console.log(`Signed in as ${me.email}.`);
      }
      if (Date.now() > until) break;
    }
    return console.log(`Not signed in yet. The person has to open this link in their own browser and press Allow:\n${waiting.url}\nWhen they say they have, run this again: ${RUN} login --link`);
  }
  const link = await site.post<{ secret: string; url: string; expiresAt: string }>("/v1/auth/link", { label });
  writeConfig({ ...readConfig(), links: { [ORIGIN]: { secret: link.secret, url: link.url, expiresAt: link.expiresAt } } });
  console.log(`Give the person this link to open in their own browser, on any device. It works for 15 minutes:\n${link.url}\nThey sign in there and press Allow. Don't open it or sign in for them. When they say they're done, finish with: ${RUN} login --link`);
}

function api(origin = ORIGIN) {
  const site = readConfig().sites?.[origin];
  if (!site) throw new LocalError(`Not signed in. Run: ${RUN} login`);
  return new Api(origin, site.token);
}

function here() {
  let project;
  try {
    project = findProject();
  } catch (e) {
    // Run by its full path from somewhere else: the app it sits in.
    if (!existsSync(path.join(path.dirname(SELF), ".lineform", "project.json"))) throw e;
    project = findProject(path.dirname(SELF));
  }
  const a = api(project.config.apiUrl);
  return { project, api: a, remote: new Remote(a, project.config.appId), page: `${project.config.apiUrl}/apps/${project.config.appId}` };
}

/** The folder that holds an app, if it isn't linked to one on Lineform yet: downloaded from /start or an app's page, or written here. */
function unlinked() {
  const dir = [process.cwd(), path.dirname(SELF)].find((d) => existsSync(path.join(d, "lineform.json")));
  return dir && !existsSync(path.join(dir, ".lineform", "project.json")) ? dir : undefined;
}

/** As here(). A folder that isn't linked yet gets its app now: the one it was downloaded from, or a new one. */
async function hereOrNew() {
  const dir = unlinked();
  if (!dir) return here();
  const a = api();
  const from = path.join(dir, ".lineform", "download.json");
  if (existsSync(from)) {
    const { appId, deploymentId, number } = JSON.parse(readFileSync(from, "utf8")) as { appId: string; deploymentId: string; number: number };
    saveProject(dir, { appId, apiUrl: a.baseUrl, baseDeploymentId: deploymentId, baseNumber: number });
  } else {
    let name = "";
    try {
      name = String((JSON.parse(readFileSync(path.join(dir, "lineform.json"), "utf8")) as { name?: string }).name ?? "").trim();
    } catch {}
    if (!name || name.length > 40) throw new LocalError('lineform.json needs a "name" of up to 40 characters.');
    const app = await a.post<App>("/v1/apps", { name });
    saveProject(dir, { appId: app.id, apiUrl: a.baseUrl });
    console.log(`This folder is now the app "${app.name}" on Lineform. Only you can see it.`);
  }
  await equip(dir);
  return here();
}

const openBrowser = (url: string) => (process.platform === "win32" ? start("rundll32", "url.dll,FileProtocolHandler", url) : openPath(url));
const openPath = (target: string) => start(process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open", target);
function start(cmd: string, ...args: string[]) {
  const child = spawn(cmd, args, { stdio: "ignore", detached: true });
  child.on("error", () => {}); // the address is printed too
  child.unref();
}

// --- setting up a folder ---

/**
 * What Claude Code may run in an app's folder without asking each time (ADR-058). None of it changes anything for anyone else: `live`
 * does, so it isn't here. Neither is `update`, which replaces this file.
 */
const ROUTINE = ["check", "look", "preview", "save", "logs", "versions"];
const claudeSettings = () => ({ permissions: { allow: ["Bash", "PowerShell"].flatMap((tool) => ROUTINE.map((c) => `${tool}(${RUN} ${c} *)`)) } });

/** Everything a folder needs besides the app itself: this helper, types for editors and AI, and Claude Code's preview button and settings. */
async function equip(dir: string) {
  const copy = path.join(dir, "lineform.mjs");
  if (path.resolve(copy) !== path.resolve(SELF)) copyFileSync(SELF, copy);
  const launch = path.join(dir, ".claude", "launch.json");
  if (!existsSync(launch)) {
    mkdirSync(path.dirname(launch), { recursive: true });
    writeFileSync(launch, JSON.stringify({ version: "0.0.1", configurations: [{ name: "app", runtimeExecutable: "node", runtimeArgs: ["lineform.mjs", "preview", "--port", "4321"], port: 4321 }] }, null, 2) + "\n");
  }
  const settings = path.join(dir, ".claude", "settings.json");
  if (!existsSync(settings)) writeFileSync(settings, JSON.stringify(claudeSettings(), null, 2) + "\n");
  writeTypeDefinitions(dir, await typeDefinitions());
}

/** A folder counts as empty if it only has this helper and hidden files. */
const isEmpty = (dir: string) => readdirSync(dir).every((f) => f === "lineform.mjs" || f.startsWith("."));

/** Where apps go when the AI was opened somewhere the person would never find, or that gets cleaned up. */
const APPS = process.env.LINEFORM_APPS ?? path.join(homedir(), "Documents", "Lineform");

/** A folder an AI tool made for itself, not one the person chose: temporary, hidden, or inside the system's own folders. */
const isHiddenAway = (dir: string) => /^(\/private)?\/(tmp|var)\/|[\\/](\.[^\\/]+|Library|AppData)([\\/]|$)/.test(dir) && !dir.includes("/Library/Mobile Documents/"); // iCloud Drive
/** Codex names a folder in Documents after the date and the first message. Fine to work in, but not the app's name. */
const isDated = (dir: string) => /[\\/]\d{4}-\d\d-\d\d[\\/]/.test(dir);

function freeFolder(parent: string, name: string) {
  const base = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "") || "App";
  let dir = path.join(parent, base);
  for (let n = 2; existsSync(dir); n++) dir = path.join(parent, `${base} ${n}`);
  return dir;
}

/** The app's own folder, which is the person's to keep: the one they chose if it's empty, else a new one with the app's name. */
function pickFolder(name: string, chosen?: string) {
  const cwd = process.cwd();
  if (chosen) return { dir: freeFolder(path.resolve(chosen), name), existing: false };
  let inApp = true;
  try {
    findProject(cwd);
  } catch {
    inApp = false;
  }
  if (inApp || isHiddenAway(cwd)) return { dir: freeFolder(APPS, name), existing: false };
  return isEmpty(cwd) && !isDated(cwd) ? { dir: cwd, existing: true } : { dir: freeFolder(cwd, name), existing: false };
}

/** Makes the folder first, so nothing is made on Lineform if it can't be. */
function makeFolder(dir: string) {
  try {
    mkdirSync(dir, { recursive: true });
  } catch (e) {
    throw new LocalError(`Can't make the app's folder at ${dir} (${(e as Error).message}). Allow this command to write there, or ask the person where they want it: --in "folder"`);
  }
}

function showFolder(did: string, dir: string) {
  console.log(`${did} It's in its own folder, which is the person's to keep: ${dir}`);
  if (path.resolve(dir) !== process.cwd()) console.log(`Work there from now on: cd "${dir}"`);
  console.log("Tell them where it is. They can move it anywhere, and everything in it still works.");
  if (process.env.CLAUDECODE) console.log(`Tell them this too: in this folder, Claude Code can ${ROUTINE.slice(0, 4).join(", ")} without asking each time. Making the app live still asks. To be asked every time, delete .claude/settings.json.\nRead, search and change the files with your file tools. They have to approve most other shell commands.`);
  console.log("Read AGENTS.md there before changing anything.");
  if (!process.env.LINEFORM_NO_OPEN) openPath(dir);
}
const list = (title: string, lines: string[]) => lines.length && console.log(`${title}\n${lines.map((l) => `  ${l}`).join("\n")}`);

const commands: Record<string, (args: string[]) => Promise<void>> = {
  async login(args) {
    const { values } = parseArgs({ args, options: { email: { type: "string" }, link: { type: "boolean" } } });
    const known = readConfig().sites?.[ORIGIN];
    if (known && !values.email) {
      const me = await new Api(ORIGIN, known.token).get<{ email: string }>("/v1/me").catch(() => null);
      if (me) return console.log(`Already signed in as ${me.email}.`);
    }
    const label = `Lineform helper on ${hostname()}`.slice(0, 60);
    if (values.link) return signInByLink(label);
    if (values.email) {
      // Only works on a development server.
      const session = await new Api(ORIGIN).post<{ token: string }>("/v1/auth/dev-login", { email: values.email, surface: "cli" });
      const { token } = await new Api(ORIGIN, session.token).post<{ token: string }>("/v1/tokens", { label });
      saveSignIn(token, values.email);
      return console.log(`Signed in as ${values.email}.`);
    }
    if (!(await signInMethods(ORIGIN)).google) throw new LocalError(`This server only has development sign-in. Run: ${RUN} login --email you@example.com`);
    const { token, me } = await browserSignIn(ORIGIN, (url) => {
      openBrowser(url);
      console.log(`A browser window is opening. Sign in there. If it didn't open, go to:\n${url}\nWaiting (up to 5 minutes)… If the person is at another computer than this one, stop this and run: ${RUN} login --link`);
    }, label);
    saveSignIn(token, me.email);
    console.log(`Signed in as ${me.email}.`);
  },

  async new(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { in: { type: "string" } } });
    const name = positionals.join(" ").trim();
    if (!name) throw new LocalError(`Give the app a name: ${RUN} new "App name"`);
    if (name.length > 40) throw new LocalError("App names can be up to 40 characters.");
    const a = api();
    const { dir } = pickFolder(name, values.in);
    makeFolder(dir);
    await createProject(a, name, dir, { here: true });
    await equip(dir);
    showFolder(`Made "${name}".`, dir);
  },

  async apps() {
    const { owned, shared } = await api().get<{ owned: App[]; shared: App[] }>("/v1/apps");
    const mine = [...owned, ...shared].filter((a) => a.role !== "member");
    if (!mine.length) return console.log(`No apps yet. Make one with: ${RUN} new "App name"`);
    for (const a of mine) console.log(`${a.slug}  ${a.name}`);
  },

  async open(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { in: { type: "string" } } });
    const target = positionals.join(" ").trim();
    if (!target) throw new LocalError(`Which app? List them with: ${RUN} apps`);
    const { owned, shared } = await api().get<{ owned: App[]; shared: App[] }>("/v1/apps");
    const match = [...owned, ...shared].filter((a) => a.role !== "member" && (a.id === target || a.slug === target || a.name.toLowerCase() === target.toLowerCase()));
    if (match.length !== 1) throw new LocalError(match.length ? `More than one app is called "${target}". Use its short name from: ${RUN} apps` : `You don't have an app called "${target}" that you can change. List them with: ${RUN} apps`);
    const app = match[0]!;
    const { dir } = pickFolder(app.name, values.in);
    makeFolder(dir);
    await downloadApp(api(), app, dir, undefined, true);
    // An app's versions hold only its own files; add the guides next to them.
    const { files } = await api().get<{ files: Record<string, string> }>("/v1/template");
    for (const [f, content] of Object.entries(files)) if (/^[A-Z]+\.md$/.test(f)) writeFileSync(path.join(dir, f), content);
    await equip(dir);
    showFolder(`Got the newest version of "${app.name}".`, dir);
  },

  async check() {
    const { files, result } = await buildFolder(unlinked() ?? here().project.dir); // no account needed for a folder that has no app yet
    if (!result.ok) throw new BuildFailedError(result.errors);
    const problems = await typeProblems(files);
    if (problems.length) throw new LocalError(`It builds, but these are likely to break when it runs:\n${[...problems, ...result.warnings].map((p) => `  ${p}`).join("\n")}`);
    console.log("It builds, and the code checks out.");
    if (result.packages.length) console.log(`npm packages: ${describePackages(result.packages)}`);
    list("Worth fixing:", result.warnings);
    console.log(`See it with: ${RUN} look`);
  },

  async preview(args) {
    const { values } = parseArgs({ args, options: { port: { type: "string" } } });
    const { project, api: a } = await hereOrNew();
    const asked = values.port ?? process.env.PORT;
    const p = await startPreview({ project, api: a, port: Number(asked ?? 4321), portFixed: !!asked });
    console.log(`Preview: ${p.url}\nIt updates when a file changes. Anything the app logs shows up here. Ctrl+C stops it.`);
    await new Promise<void>((stop) => ["SIGINT", "SIGTERM"].forEach((s) => process.on(s, stop)));
    p.close();
  },

  async look(args) {
    const { values, tokens } = parseArgs({ args, tokens: true, options: { tap: { type: "string", multiple: true }, type: { type: "string", multiple: true }, dark: { type: "boolean" }, out: { type: "string" } } });
    const actions = tokens.flatMap((t): Action[] => (t.kind === "option" && (t.name === "tap" || t.name === "type") ? [{ do: t.name, text: t.value ?? "" }] : []));
    const { project, api: a } = await hereOrNew();
    const logs: string[] = [];
    const p = await startPreview({ project, api: a, port: 0, portFixed: true, watching: false, print: (l) => void (/^\[(app|server)/.test(l) && logs.push(l)) });
    try {
      const file = path.resolve(values.out ?? path.join(project.dir, ".lineform", "look.png"));
      const { problem, text } = await look(p.url, file, actions, !!values.dark);
      await p.printServerLog().catch(() => {});
      console.log(`Picture: ${file}\nOpen it to see the screen. It shows test data, which stays between looks.`);
      if (problem) console.log(`\n${problem}`);
      list("\nThe app logged:", logs);
      console.log(`\nText on the screen:\n${text || "(none)"}`);
    } finally {
      p.close();
    }
  },

  async save(args) {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { force: { type: "boolean" }, message: { type: "string", short: "m" } } });
    const message = (values.message ?? positionals.join(" ")).trim().slice(0, 200);
    if (!message) throw new LocalError(`Say what changed: ${RUN} save "Add reminders"`);
    const { project, remote, page } = await hereOrNew();
    try {
      const r = await push(project, remote, { message, force: values.force });
      if (!r.pushed) return console.log(`Nothing changed since version ${r.base.number}.`);
      console.log(`Saved version ${r.deployment.number} as a draft. Nobody else sees it yet.\nTry it: ${page}/preview/${r.deployment.id}`);
      list("Worth fixing:", r.warnings);
      console.log(`When the person says it's good: ${RUN} live`);
    } catch (e) {
      if (e instanceof ConflictError)
        throw new LocalError(`${e.message}\nAsk the person which to keep:\n  ${RUN} save "…" --force   these files become the newest version\n  ${RUN} pull --force       get version ${e.latest.number}; changes in this folder are lost`);
      throw e;
    }
  },

  async live(args) {
    const { remote, page } = here();
    const dep = await promote(remote, args[0] ? Number(args[0]) : undefined);
    console.log(`Version ${dep.number} is live: ${page}\nShare it from ${page}/manage`);
  },

  async logs(args) {
    const { values } = parseArgs({ args, options: { drafts: { type: "boolean" } } });
    const { project, api: a } = here();
    type Call = { name: string; status: number; error: string | null; lines: { level: string; text: string }[]; version: number | null; at: string };
    const { calls } = await a.get<{ calls: Call[] }>(`/v1/apps/${project.config.appId}/server/calls?env=${values.drafts ? "preview" : "prod"}`);
    if (!calls.length) return console.log("Nothing yet. Webhooks, jobs, errors and what the server prints with console.log show up here.");
    for (const c of calls.slice(0, 30).reverse()) {
      console.log(`${c.at}  ${c.version ? `version ${c.version}` : "preview"}  ${c.name}  ${c.status || "no answer"}`);
      for (const l of c.lines.length ? c.lines : c.error ? [{ level: "error", text: c.error }] : []) console.log(`  [${l.level}] ${l.text}`);
    }
  },

  async versions() {
    const { remote } = here();
    for (const d of (await remote.deployments()) as Deployment[]) console.log(`${String(d.number).padEnd(4)} ${d.live ? "live" : d.status === "ready" ? "draft or earlier" : d.status === "failed" ? "didn't build" : "not built"}  ${VIA[d.createdVia] ?? d.createdVia}  ${d.message ?? ""}`);
  },

  async pull(args) {
    const { values } = parseArgs({ args, options: { force: { type: "boolean" } } });
    const { project, remote } = here();
    try {
      const r = await pull(project, remote, { discardLocal: values.force });
      console.log(`This folder now has version ${r.target.number}.`);
    } catch (e) {
      if (e instanceof LocalChangesError) throw new LocalError(`${e.message}\nSave them first (${RUN} save "…"), or lose them with: ${RUN} pull --force`);
      throw e;
    }
  },

  async update() {
    const text = await fetch(`${ORIGIN}/lineform.mjs`).then((r) => (r.ok ? r.text() : ""), () => "").catch(() => "");
    if (!text.includes("LINEFORM_ORIGIN")) throw new LocalError(`Couldn't get the helper from ${ORIGIN}. This one still works. Allow this command to use the network, or try again.`);
    writeFileSync(SELF, text);
    console.log("The helper is up to date.");
  },
};

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd || ["help", "--help", "-h"].includes(cmd)) return console.log(HELP);
  const run = Object.hasOwn(commands, cmd) ? commands[cmd] : undefined;
  if (!run) throw new LocalError(`There's no "${cmd}" command.\n\n${HELP}`);
  if (!ORIGIN) throw new LocalError("This copy of the helper doesn't know its site. Download it again from Lineform.");
  await run(args);
  if (cmd === "update" || cmd === "preview") return;
  const newest = await siteFiles().catch(() => null);
  if (newest && newest.version !== __VERSION__) console.log(`(There's a newer helper. Get it with: ${RUN} update)`);
}

main().then(
  () => process.exit(0), // the builder keeps Node running otherwise
  (e) => {
    console.error(e instanceof LocalError ? e.message : e);
    process.exit(1);
  },
);
