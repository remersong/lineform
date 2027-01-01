// Electron main process: owns folders on disk, the shared local operations (@lineform/local) and the OS integration.
// The renderer only talks to it through the typed bridge in preload.ts.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { appCsp, contentTypeFor, findConflictMarkers, SERVER_FILE, GUARD, withGuard } from "@lineform/contracts";
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, shell } from "electron";
import {
  Api,
  BuildFailedError,
  buildVersion,
  ConflictError,
  createProject,
  downloadApp,
  LocalChangesError,
  LocalError,
  loadConfig,
  collectSource,
  browserSignIn,
  buildFolder,
  readTemplate,
  signInMethods,
  uploadDevBuild,
  locateFolder,
  promote,
  pull,
  push,
  Remote,
  saveConfig,
  saveProject,
  status,
  UnresolvedConflictsError,
  writeTypeDefinitions,
  type App,
  type Project,
  type ProjectConfig,
} from "@lineform/local";
import type { DesktopApi, LibraryApp, Result, UpdateReady } from "../shared";

/** The site this copy was installed from (shell/boot.mjs), or a local server when run from the repo. */
const DEFAULT_API = process.env.LINEFORM_ORIGIN ?? "http://localhost:8787";
const appRoot = path.resolve(import.meta.dirname, ".."); // this file is dist/main.mjs, in the repo and when installed
const PACKED_TEMPLATE = path.join(appRoot, "template");
const TEMPLATE_DIR = existsSync(PACKED_TEMPLATE) ? PACKED_TEMPLATE : path.resolve(appRoot, "../../templates/react");
/** The end-to-end test answers the folder picker from a file, and nothing opens other apps. */
const TESTING = !!process.env.LINEFORM_DESKTOP_PICK_FILE;
const configDir = path.join(process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"), "lineform");
const DESKTOP_CONFIG = path.join(configDir, "desktop.json");

// --- tracked folders: one per app on this Mac (ADR-023), remembered in desktop.json ---

function tracked(): Record<string, string> {
  try {
    const raw = JSON.parse(readFileSync(DESKTOP_CONFIG, "utf8")) as { apps?: Record<string, string>; folders?: string[] };
    if (raw.apps) return raw.apps;
    // The first version stored a plain folder list; convert it using each folder's app link.
    const apps: Record<string, string> = {};
    for (const dir of raw.folders ?? []) {
      const p = readProject(dir);
      if (p) apps[p.config.appId] = dir;
    }
    return apps;
  } catch {
    return {};
  }
}

function saveTracked(apps: Record<string, string>) {
  mkdirSync(configDir, { recursive: true });
  writeFileSync(DESKTOP_CONFIG, JSON.stringify({ apps }, null, 2) + "\n");
}

function track(appId: string, dir: string) {
  saveTracked({ ...tracked(), [appId]: dir });
  watchFolder(appId, dir);
}

function readProject(dir: string): Project | null {
  try {
    return { dir, config: JSON.parse(readFileSync(path.join(dir, ".lineform", "project.json"), "utf8")) as ProjectConfig };
  } catch {
    return null;
  }
}

function projectFor(appId: string) {
  const dir = tracked()[appId];
  if (!dir) throw new LocalError("This app isn't on this Mac.");
  if (!existsSync(dir)) throw new LocalError(`The folder ${dir} is missing. It may have been moved or deleted.`);
  return requireProject(dir);
}

/** A folder for a new download: <parent>/<slug>, or <slug>-2… if that exists. */
function freshFolder(parent: string, slug: string) {
  let dir = path.join(parent, slug);
  for (let n = 2; existsSync(dir); n++) dir = path.join(parent, `${slug}-${n}`);
  return dir;
}

function requireProject(dir: string) {
  const project = readProject(dir);
  if (!project) throw new LocalError("This folder isn't linked to a Lineform app.");
  return project;
}

function signedIn() {
  const config = loadConfig();
  if (!config.token) throw new LocalError("Sign in first.");
  return new Api(config.apiUrl ?? DEFAULT_API, config.token);
}

const remoteFor = (project: Project) => new Remote(new Api(project.config.apiUrl, loadConfig().token), project.config.appId);

let typesCache: Record<string, string> | null = null;
function writeTypes(dir: string) {
  try {
    typesCache ??= JSON.parse(readFileSync(path.join(appRoot, "dist", "types.json"), "utf8")) as Record<string, string>;
    writeTypeDefinitions(dir, typesCache);
  } catch {}
}

// Tests can't click native dialogs, so they supply the answer: a file holding the folder to return.
async function pickDirectory(title: string) {
  if (process.env.LINEFORM_DESKTOP_PICK_FILE) return readFileSync(process.env.LINEFORM_DESKTOP_PICK_FILE, "utf8").trim() || null;
  const r = await dialog.showOpenDialog({ title, properties: ["openDirectory", "createDirectory"] });
  return r.canceled ? null : (r.filePaths[0] ?? null);
}

// --- results across IPC: errors become data the UI can act on ---

async function wrap<T>(fn: () => Promise<T> | T): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    if (e instanceof ConflictError) return { ok: false, error: { kind: "conflict", message: e.message, latestNumber: e.latest.number } };
    if (e instanceof BuildFailedError) return { ok: false, error: { kind: "build", message: e.message, details: e.errors } };
    if (e instanceof UnresolvedConflictsError) return { ok: false, error: { kind: "markers", message: e.message, details: e.markers } };
    if (e instanceof LocalChangesError) {
      return { ok: false, error: { kind: "local-changes", message: e.message, changes: e.changes, targetNumber: e.targetNumber } };
    }
    if (e instanceof LocalError) return { ok: false, error: { kind: "message", message: e.message } };
    console.error(e);
    return { ok: false, error: { kind: "message", message: (e as Error).message ?? String(e) } };
  }
}

// --- live preview: rebuild on every save, served from a private origin (lineform-preview://<appId>/) ---

const PREVIEW_SCHEME = "lineform-preview";
// Must happen before the app is ready: a standard, secure origin that can use fetch and CORS like a real app.
protocol.registerSchemesAsPrivileged([{ scheme: PREVIEW_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

type PreviewBuild = { files: Record<string, Uint8Array>; apiUrl: string; connects: string[] };
const previews = new Map<string, PreviewBuild>();
const previewing = new Set<string>();
const onPhone = new Set<string>(); // apps whose preview builds also go to the phone
const lastManifest = new Map<string, unknown>();

/** Sends the latest preview build to the phone; reports the result to the window ("preview-phone"). */
async function sendToPhone(appId: string) {
  const preview = previews.get(appId);
  if (!preview || !onPhone.has(appId)) return null;
  const project = projectFor(appId);
  try {
    const r = await uploadDevBuild(new Api(project.config.apiUrl, loadConfig().token), appId, preview.files, lastManifest.get(appId));
    win?.webContents.send("preview-phone", { appId, ok: true, build: r.build });
    return { build: r.build };
  } catch (e) {
    win?.webContents.send("preview-phone", { appId, ok: false, error: (e as Error).message });
    throw e;
  }
}
let buildCounter = 0;

/** What each preview session has: its server code runs on Lineform, so a build with new code sends it before it's shown. */
const sentServer = new Map<string, string | null>();
async function sendServer(appId: string, files: Record<string, Uint8Array>, manifest: unknown) {
  const code = files[SERVER_FILE] ? new TextDecoder().decode(files[SERVER_FILE]) : null;
  if (sentServer.get(appId) === code) return;
  const project = projectFor(appId);
  await new Api(project.config.apiUrl, loadConfig().token).post(`/v1/apps/${appId}/dev-token`, { manifest, server: code });
  sentServer.set(appId, code);
}

async function rebuildPreview(appId: string) {
  const started = Date.now();
  const project = projectFor(appId);
  const markers = findConflictMarkers(collectSource(project.dir));
  const result = markers.length
    ? { ok: false as const, errors: markers.map((m) => `Unresolved merge conflict at ${m}`), warnings: [] }
    : (await buildFolder(project.dir)).result;
  if (result.ok) await sendServer(appId, result.files, result.manifest).catch(() => {}); // offline: the next build tries again
  const event = result.ok
    ? (previews.set(appId, { files: result.files, apiUrl: project.config.apiUrl, connects: result.manifest.connects ?? [] }),
      lastManifest.set(appId, result.manifest),
      void sendToPhone(appId).catch(() => {}),
      { appId, ok: true as const, buildId: ++buildCounter, ms: Date.now() - started, manifest: result.manifest, server: SERVER_FILE in result.files, card: result.files["card.html"] ? new TextDecoder().decode(result.files["card.html"]) : null })
    : { appId, ok: false as const, errors: result.errors, ms: Date.now() - started };
  win?.webContents.send("preview-built", event);
  return event;
}

function servePreview(request: Request) {
  const url = new URL(request.url);
  const preview = previews.get(url.hostname);
  if (!preview) return new Response("Not built yet", { status: 404 });
  let path = decodeURIComponent(url.pathname.slice(1)) || "index.html";
  if (!preview.files[path] && !path.split("/").pop()!.includes(".")) path = "index.html"; // client-side routes
  const body = preview.files[path];
  if (path === "_guard.js") return new Response(GUARD, { headers: { "Content-Type": "text/javascript" } });
  if (!body) return new Response("Not found", { status: 404 });
  const page = path.endsWith(".html") && path !== "card.html" ? withGuard(new TextDecoder().decode(body), '<script src="/_guard.js"></script>') : null;
  return new Response(page ?? (body as Uint8Array<ArrayBuffer>), {
    headers: {
      "Content-Type": contentTypeFor(path) ?? "application/octet-stream",
      // The same policy as a deployed app (docs/security.md). The library card carries its own, stricter one.
      ...(path !== "card.html" && { "Content-Security-Policy": appCsp(preview.apiUrl, preview.connects) }),
      "Access-Control-Allow-Origin": "*", // the iframe is sandboxed (opaque origin), so its modules load via CORS
      "Cache-Control": "no-store",
    },
  });
}

// --- watching folders so the UI updates as you edit ---

const watchers = new Map<string, FSWatcher>();
let win: BrowserWindow | null = null;

function watchFolder(appId: string, dir: string) {
  if (watchers.has(appId) || !existsSync(dir)) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const w = watch(dir, { recursive: true }, (_event, file) => {
      if (file && /(^|[/\\])(node_modules|\.lineform|\.git)([/\\]|$)/.test(file)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        win?.webContents.send("folder-changed", appId);
        if (previewing.has(appId)) rebuildPreview(appId).catch(() => {});
      }, 120);
    });
    watchers.set(appId, w);
  } catch {}
}

function unwatch(appId: string) {
  watchers.get(appId)?.close();
  watchers.delete(appId);
}

// --- the API the renderer can call (see shared.ts) ---

/** Set once a newer version is downloaded: it opens next time. `reinstall` means it needs the installer instead. */
let updateReady: UpdateReady | null = null;
app.on("lineform-update" as "activate", ((r: UpdateReady) => {
  updateReady = { reinstall: r.reinstall };
  win?.webContents.send("update-ready", updateReady);
}) as never);

const handlers: DesktopApi = {
  start: () => wrap(() => ({ server: DEFAULT_API, installed: !!process.env.LINEFORM_ORIGIN, update: updateReady })),

  restart: () =>
    wrap(() => {
      if (updateReady?.reinstall) shell.openExternal(`${DEFAULT_API}/download/mac`);
      else {
        app.relaunch();
        app.quit();
      }
      return null;
    }),

  account: () =>
    wrap(async () => {
      const config = loadConfig();
      if (!config.token) return null;
      const api = new Api(config.apiUrl ?? DEFAULT_API, config.token);
      const me = await api.get<{ id: string; email: string; displayName: string | null; picture?: string | null }>("/v1/me");
      return { id: me.id, email: me.email, displayName: me.displayName, picture: me.picture, apiUrl: api.baseUrl };
    }),

  signIn: (email, apiUrl) =>
    wrap(async () => {
      const base = (apiUrl || DEFAULT_API).replace(/\/$/, "");
      const session = await new Api(base).post<{ token: string }>("/v1/auth/dev-login", { email, surface: "cli" });
      const { token } = await new Api(base, session.token).post<{ token: string }>("/v1/tokens", { label: "Lineform desktop" });
      saveConfig({ apiUrl: base, token, email });
      const me = await new Api(base, token).get<{ id: string; displayName: string | null; picture?: string | null }>("/v1/me");
      return { id: me.id, email, displayName: me.displayName, picture: me.picture, apiUrl: base };
    }),

  signInWithGoogle: (apiUrl) =>
    wrap(async () => {
      const base = (apiUrl || DEFAULT_API).replace(/\/$/, "");
      const { token, me } = await browserSignIn(base, (url) => shell.openExternal(url), "Lineform desktop");
      saveConfig({ apiUrl: base, token, email: me.email });
      win?.focus();
      return { id: me.id, email: me.email, displayName: me.displayName, picture: me.picture, apiUrl: base };
    }),

  signInMethods: (apiUrl) => wrap(() => signInMethods((apiUrl || DEFAULT_API).replace(/\/$/, ""))),

  signOut: () =>
    wrap(() => {
      const { apiUrl } = loadConfig();
      saveConfig({ apiUrl });
      return null;
    }),

  library: () =>
    wrap(async () => {
      const { owned, shared } = await signedIn().get<{ owned: App[]; shared: App[] }>("/v1/apps");
      const map = tracked();
      // Apps you can change (owner or admin). Folders of apps you no longer have stay on disk but aren't listed.
      return [...owned, ...shared]
        .filter((a) => a.role === "owner" || a.role === "admin")
        .map((a): LibraryApp => {
          const dir = map[a.id] ?? null;
          if (dir) watchFolder(a.id, dir);
          return { id: a.id, name: a.name, slug: a.slug, role: a.role, dir, missing: !!dir && !existsSync(dir) };
        });
    }),

  download: (appId) =>
    wrap(async () => {
      const api = signedIn();
      const app = await api.get<App>(`/v1/apps/${appId}`);
      const parent = await pickDirectory(`Where should "${app.name}" go?`);
      if (!parent) return null;
      const project = await downloadApp(api, app, freshFolder(parent, app.slug), readTemplate(TEMPLATE_DIR));
      writeTypes(project.dir);
      track(appId, project.dir);
      return project.dir;
    }),

  locate: (appId) =>
    wrap(async () => {
      const dir = await pickDirectory("Choose the app's folder");
      if (!dir) return null;
      const project = await locateFolder(signedIn(), appId, dir);
      writeTypes(project.dir);
      track(appId, project.dir);
      return project.dir;
    }),

  createApp: (name) =>
    wrap(async () => {
      const parent = await pickDirectory("Where should the app's folder go?");
      if (!parent) return null;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app";
      const project = await createProject(signedIn(), name, freshFolder(parent, slug), { template: readTemplate(TEMPLATE_DIR) });
      writeTypes(project.dir);
      track(project.config.appId, project.dir);
      return project.config.appId;
    }),

  untrack: (appId) =>
    wrap(() => {
      unwatch(appId);
      const { [appId]: _gone, ...rest } = tracked();
      saveTracked(rest);
      return null;
    }),

  status: (appId) =>
    wrap(async () => {
      const project = projectFor(appId);
      const s = await status(project, remoteFor(project));
      return { ...s, appId, apiUrl: project.config.apiUrl, dir: project.dir };
    }),

  push: (appId, opts) =>
    wrap(async () => {
      const project = projectFor(appId);
      return push(project, remoteFor(project), { ...opts, onStep: (step) => win?.webContents.send("progress", appId, step) });
    }),

  pull: (appId, opts) =>
    wrap(async () => {
      const project = projectFor(appId);
      return pull(project, remoteFor(project), opts);
    }),

  promote: (appId, number) =>
    wrap(async () => {
      const project = projectFor(appId);
      return promote(remoteFor(project), number);
    }),

  buildVersion: (appId, number) =>
    wrap(async () => {
      const project = projectFor(appId);
      return buildVersion(remoteFor(project), number);
    }),

  previewStart: (appId) =>
    wrap(async () => {
      previewing.add(appId);
      return rebuildPreview(appId);
    }),

  previewStop: (appId) =>
    wrap(() => {
      previewing.delete(appId);
      previews.delete(appId);
      sentServer.delete(appId);
      onPhone.delete(appId);
      return null;
    }),

  devConsole: (appId, after) => wrap(() => signedIn().get(`/v1/apps/${appId}/dev-build/console?after=${after}`)),

  serverCalls: (appId, after) => wrap(() => signedIn().get(`/v1/apps/${appId}/server/calls?env=preview&after=${after}`)),

  appErrors: (appId) => wrap(() => signedIn().get(`/v1/apps/${appId}/errors`)),

  previewPhone: (appId, on) =>
    wrap(async () => {
      if (!on) {
        onPhone.delete(appId);
        return null;
      }
      onPhone.add(appId);
      return sendToPhone(appId);
    }),

  cardData: (appId, token, date) =>
    wrap(async () => {
      const project = projectFor(appId);
      const r = await new Api(project.config.apiUrl, token).post<{ data: Record<string, unknown> }>("/v1/card-data", { date });
      return r.data;
    }),
  devToken: (appId, manifest) =>
    wrap(async () => {
      const project = projectFor(appId);
      const r = await new Api(project.config.apiUrl, loadConfig().token).post<{ appToken: string; appTokenExpiresAt: string }>(
        `/v1/apps/${appId}/dev-token`,
        { manifest },
      );
      return { token: r.appToken, expiresAt: r.appTokenExpiresAt };
    }),

  openInEditor: (appId) =>
    wrap(
      () =>
        new Promise<null>((resolve) => {
          const dir = projectFor(appId).dir;
          // VS Code's `code` command if it's installed, otherwise the folder in Finder.
          const child = spawn("code", [dir], { stdio: "ignore", detached: true });
          child.on("error", () => {
            shell.openPath(dir);
            resolve(null);
          });
          child.on("spawn", () => {
            child.unref();
            resolve(null);
          });
        }),
    ),

  // Claude Code is in the Claude app, Codex in the ChatGPT app. Both open a folder from a link.
  aiApps: () => wrap(() => (["claude", "codex"] as const).filter((ai) => TESTING || app.getApplicationNameForProtocol(`${ai}://`))),

  askAi: (appId, ai, wish) =>
    wrap(async () => {
      const project = projectFor(appId);
      const { dir } = project;
      // An app downloaded from the account is only its own files: add the guide they both need.
      const guide = path.join(dir, "CLAUDE.md");
      if (!existsSync(guide)) writeFileSync(guide, readFileSync(path.join(TEMPLATE_DIR, "CLAUDE.md"), "utf8"));
      const fresh = !(await new Remote(signedIn(), appId).deployments()).length;
      const message = [
        fresh ? "Make the app in this folder. It's a new Lineform app: the small notes app in it now is a starting point, so replace its screens, data and card." : "Change the Lineform app in this folder.",
        "Read CLAUDE.md first. Only edit the files: there's no lineform.mjs or EXAMPLES.md here, and you don't need npm, the terminal or the network. Lineform's Mac app is open beside you and shows me the app each time you save a file. I'll tell you if it shows an error, and I'll save versions from there.",
        `What I want:\n${wish.trim().slice(0, 5000) || "Ask me what I want first."}`,
      ].join("\n\n");
      const query = new URLSearchParams(ai === "claude" ? { folder: dir, q: message } : { path: dir, prompt: message }).toString().replaceAll("+", "%20");
      const url = ai === "claude" ? `claude://code/new?${query}` : `codex://new?${query}`;
      if (TESTING) writeFileSync(`${process.env.LINEFORM_DESKTOP_PICK_FILE}.opened`, url);
      else await shell.openExternal(url);
      return null;
    }),

  reveal: (appId) => wrap(() => (shell.openPath(projectFor(appId).dir), null)),

  openUrl: (url) =>
    wrap(() => {
      // Only Lineform's own pages.
      const allowed = new URL(loadConfig().apiUrl ?? DEFAULT_API).origin;
      if (new URL(url).origin !== allowed) throw new LocalError("That link isn't a Lineform page.");
      shell.openExternal(url);
      return null;
    }),
};

for (const [name, fn] of Object.entries(handlers)) {
  ipcMain.handle(name, (_e, ...args: unknown[]) => (fn as (...a: unknown[]) => unknown)(...args));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 780,
    minWidth: 760,
    minHeight: 480,
    title: "Lineform",
    titleBarStyle: "hiddenInset",
    // Automated tests run the window hidden so it can't take the keyboard from whoever is using the Mac.
    show: !process.env.LINEFORM_DESKTOP_HIDDEN,
    webPreferences: { preload: path.join(appRoot, "dist", "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.loadFile(path.join(appRoot, "dist", "renderer", "index.html"));
  // Links open in the browser, never inside the app window.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
}

/** The usual Mac menus, without Electron's developer ones. */
function setMenu() {
  const open = (page: string) => () => void shell.openExternal(DEFAULT_API + page);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: "appMenu" },
      { role: "fileMenu" },
      { role: "editMenu" },
      { label: "View", submenu: [{ role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
      { role: "windowMenu" },
      { role: "help", submenu: [{ label: "Lineform Docs", click: open("/docs") }, { label: "Lineform Website", click: open("/") }] },
    ]),
  );
}

app.whenReady().then(() => {
  setMenu();
  protocol.handle(PREVIEW_SCHEME, servePreview);
  createWindow();
});
app.on("window-all-closed", () => app.quit());
