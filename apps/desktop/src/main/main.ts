// Electron main process: owns folders on disk, the shared local operations (@euclid/local) and the OS integration.
// The renderer only talks to it through the typed bridge in preload.ts.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import {
  Api,
  BuildFailedError,
  buildVersion,
  ConflictError,
  createProject,
  LocalError,
  loadConfig,
  NoBaseError,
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
} from "@euclid/local";
import type { DesktopApi, Folder, Result } from "../shared";

const DEFAULT_API = "http://localhost:8787";
const appRoot = app.getAppPath();
const TEMPLATE_DIR = path.resolve(appRoot, "../../templates/react");
const configDir = path.join(process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"), "euclid");
const DESKTOP_CONFIG = path.join(configDir, "desktop.json");

// --- linked folders (the CLI's .euclid/project.json in each folder; the list lives in desktop.json) ---

function folderList(): string[] {
  try {
    return (JSON.parse(readFileSync(DESKTOP_CONFIG, "utf8")) as { folders: string[] }).folders;
  } catch {
    return [];
  }
}

function saveFolderList(folders: string[]) {
  mkdirSync(configDir, { recursive: true });
  writeFileSync(DESKTOP_CONFIG, JSON.stringify({ folders: [...new Set(folders)] }, null, 2) + "\n");
}

function readProject(dir: string): Project | null {
  try {
    return { dir, config: JSON.parse(readFileSync(path.join(dir, ".euclid", "project.json"), "utf8")) as ProjectConfig };
  } catch {
    return null;
  }
}

function describe(dir: string): Folder {
  const project = readProject(dir);
  let name = path.basename(dir);
  try {
    name = (JSON.parse(readFileSync(path.join(dir, "euclid.json"), "utf8")) as { name?: string }).name ?? name;
  } catch {}
  return { dir, name, appId: project?.config.appId ?? null, missing: !existsSync(dir) };
}

function requireProject(dir: string) {
  const project = readProject(dir);
  if (!project) throw new LocalError("This folder isn't linked to a Euclid app.");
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

// Tests can't click native dialogs, so they can supply the answer.
async function pickDirectory(title: string) {
  if (process.env.EUCLID_DESKTOP_PICK_DIR) return process.env.EUCLID_DESKTOP_PICK_DIR;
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
    if (e instanceof NoBaseError) return { ok: false, error: { kind: "no-base", message: e.message } };
    if (e instanceof LocalError) return { ok: false, error: { kind: "message", message: e.message } };
    console.error(e);
    return { ok: false, error: { kind: "message", message: (e as Error).message ?? String(e) } };
  }
}

// --- watching folders so the UI updates as you edit ---

const watchers = new Map<string, FSWatcher>();
let win: BrowserWindow | null = null;

function watchFolder(dir: string) {
  if (watchers.has(dir) || !existsSync(dir)) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const w = watch(dir, { recursive: true }, (_event, file) => {
      if (file && /(^|[/\\])(node_modules|\.euclid|\.git)([/\\]|$)/.test(file)) return;
      clearTimeout(timer);
      timer = setTimeout(() => win?.webContents.send("folder-changed", dir), 250);
    });
    watchers.set(dir, w);
  } catch {}
}

function unwatch(dir: string) {
  watchers.get(dir)?.close();
  watchers.delete(dir);
}

// --- the API the renderer can call (see shared.ts) ---

const handlers: DesktopApi = {
  account: () =>
    wrap(async () => {
      const config = loadConfig();
      if (!config.token) return null;
      const api = new Api(config.apiUrl ?? DEFAULT_API, config.token);
      const me = await api.get<{ email: string }>("/v1/me");
      return { email: me.email, apiUrl: api.baseUrl };
    }),

  signIn: (email, apiUrl) =>
    wrap(async () => {
      const base = (apiUrl || DEFAULT_API).replace(/\/$/, "");
      const session = await new Api(base).post<{ token: string }>("/v1/auth/dev-login", { email, surface: "cli" });
      const { token } = await new Api(base, session.token).post<{ token: string }>("/v1/tokens", { label: "Euclid desktop" });
      saveConfig({ apiUrl: base, token, email });
      return { email, apiUrl: base };
    }),

  signOut: () =>
    wrap(() => {
      const { apiUrl } = loadConfig();
      saveConfig({ apiUrl });
      return null;
    }),

  apps: () => wrap(async () => (await signedIn().get<{ owned: App[]; shared: App[] }>("/v1/apps")).owned),

  folders: () =>
    wrap(() => {
      const list = folderList();
      list.forEach(watchFolder);
      return list.map(describe);
    }),

  addFolder: () =>
    wrap(async () => {
      const dir = await pickDirectory("Choose an app folder");
      if (!dir) return null;
      saveFolderList([...folderList(), dir]);
      watchFolder(dir);
      if (readProject(dir)) writeTypes(dir);
      return describe(dir);
    }),

  linkFolder: (dir, appId) =>
    wrap(async () => {
      const api = signedIn();
      saveProject(dir, { appId, apiUrl: api.baseUrl });
      writeTypes(dir);
      // An empty folder gets the app's newest version, so there's something to edit.
      if (!existsSync(path.join(dir, "euclid.json"))) {
        const project = requireProject(dir);
        const remote = remoteFor(project);
        if ((await remote.deployments()).length) await pull(project, remote, { force: true });
      }
      return describe(dir);
    }),

  createApp: (name) =>
    wrap(async () => {
      const parent = await pickDirectory("Where should the app's folder go?");
      if (!parent) return null;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "app";
      const project = await createProject(signedIn(), name, path.join(parent, slug), TEMPLATE_DIR);
      saveFolderList([...folderList(), project.dir]);
      writeTypes(project.dir);
      watchFolder(project.dir);
      return describe(project.dir);
    }),

  removeFolder: (dir) =>
    wrap(() => {
      unwatch(dir);
      saveFolderList(folderList().filter((d) => d !== dir));
      return null;
    }),

  status: (dir) =>
    wrap(async () => {
      const project = requireProject(dir);
      const s = await status(project, remoteFor(project));
      return { ...s, appId: project.config.appId, apiUrl: project.config.apiUrl };
    }),

  push: (dir, opts) =>
    wrap(async () => {
      const project = requireProject(dir);
      return push(project, remoteFor(project), { ...opts, onStep: (step) => win?.webContents.send("progress", dir, step) });
    }),

  pull: (dir, opts) =>
    wrap(async () => {
      const project = requireProject(dir);
      return pull(project, remoteFor(project), opts);
    }),

  promote: (dir, number) =>
    wrap(async () => {
      const project = requireProject(dir);
      return promote(remoteFor(project), number);
    }),

  buildVersion: (dir, number) =>
    wrap(async () => {
      const project = requireProject(dir);
      return buildVersion(remoteFor(project), number);
    }),

  openInEditor: (dir) =>
    wrap(
      () =>
        new Promise<null>((resolve) => {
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

  reveal: (dir) => wrap(() => (shell.openPath(dir), null)),

  openUrl: (url) =>
    wrap(() => {
      // Only Euclid's own pages.
      const allowed = new URL(loadConfig().apiUrl ?? DEFAULT_API).origin;
      if (new URL(url).origin !== allowed) throw new LocalError("That link isn't a Euclid page.");
      shell.openExternal(url);
      return null;
    }),
};

for (const [name, fn] of Object.entries(handlers)) {
  ipcMain.handle(name, (_e, ...args: unknown[]) => (fn as (...a: unknown[]) => unknown)(...args));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 760,
    minHeight: 480,
    title: "Euclid",
    titleBarStyle: "hiddenInset",
    webPreferences: { preload: path.join(appRoot, "dist", "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.loadFile(path.join(appRoot, "dist", "renderer", "index.html"));
  // Links open in the browser, never inside the app window.
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
}

app.whenReady().then(createWindow);
app.on("window-all-closed", () => app.quit());
