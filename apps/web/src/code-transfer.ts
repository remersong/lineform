// Getting an app's code out of Lineform (zip download) and back in (zip or folder upload).
import { selectSourceFiles } from "@lineform/contracts";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { api, type App, type Deployment } from "./api";

/** Recorded in every download, so an upload can tell which app and version the files started from. */
export type DownloadOrigin = { appId: string; deploymentId: string; number: number };
const ORIGIN_FILE = ".lineform/download.json";

export async function downloadVersion(app: App, dep: Pick<Deployment, "id" | "number">) {
  const { files } = await api.source(dep.id);
  const origin: DownloadOrigin = { appId: app.id, deploymentId: dep.id, number: dep.number };
  saveZip({ ...files, [ORIGIN_FILE]: JSON.stringify(origin, null, 2) }, app.slug, `${app.slug}-version-${dep.number}.zip`);
}

const README = () => `# My App

A small notes app that works. Change it until it's yours, then upload it at ${location.origin}/start

Files: src/App.tsx is the screens, src/data.ts is what it saves, and lineform.json is its name, its icon and who can see what.

## Run it on your computer

You need Node 18 or newer, from https://nodejs.org. There's nothing else to install. In this folder:

    npm run dev                          runs it, and updates as you save. Opens a page to sign in the first time.
    node lineform.mjs check              builds it and looks for mistakes
    node lineform.mjs save "First"       uploads it, for only you to see
    node lineform.mjs live               makes that the version people get

## Use an AI

Open this folder in Claude Code, Codex, Cursor or another AI that works with files, and say what you want. AGENTS.md tells it the rest.
`;

/** The app everyone starts from, as a folder: its code, the guides for an AI, and the helper that runs and uploads it. No account needed. */
export async function downloadTemplate() {
  const [{ files }, helper] = await Promise.all([api.template(), fetch("/lineform.mjs").then((r) => (r.ok ? r.text() : ""))]);
  if (!helper.includes("LINEFORM_ORIGIN")) throw new Error("The download didn't finish. Try again.");
  const scripts = { dev: "node lineform.mjs login && node lineform.mjs preview", check: "node lineform.mjs check" };
  saveZip({ ...files, "lineform.mjs": helper, "package.json": JSON.stringify({ name: "my-app", private: true, type: "module", scripts }, null, 2) + "\n", "README.md": README() }, "my-app", "my-app.zip");
}

/** Every app's code (live, and newer work that isn't) and all its data, in one zip: a copy to keep before deleting. */
export async function downloadApps(apps: App[]) {
  const files: Record<string, string> = {};
  for (const app of apps) {
    const { liveVersion, newestVersion, data } = await api.exportApp(app.id);
    const put = (dir: string, source: Record<string, string>) => Object.entries(source).forEach(([p, text]) => (files[`${app.slug}/${dir}/${p}`] = text));
    if (liveVersion) put("live", liveVersion.source);
    if (newestVersion) put("newest", newestVersion.source);
    files[`${app.slug}/data.json`] = JSON.stringify(data, null, 2);
  }
  saveZip(files, "my-apps", "my-apps.zip");
}

function saveZip(files: Record<string, string>, folder: string, name: string) {
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([p, text]) => [`${folder}/${p}`, strToU8(text)])));
  const url = URL.createObjectURL(new Blob([zip as Uint8Array<ArrayBuffer>], { type: "application/zip" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Skip obviously irrelevant files before reading them (dependency folders can hold tens of thousands).
const skip = (path: string) => !path.endsWith(ORIGIN_FILE) && /(^|\/)(node_modules|\.[^/]+)(\/|$)/.test(path);
const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Reads an uploaded zip, a folder (input or drop) or loose files into the deployable source files. */
export async function readUpload(entries: { path: string; file: File }[]) {
  const raw: Record<string, string> = {};
  if (entries.length === 1 && entries[0]!.file.name.toLowerCase().endsWith(".zip")) {
    const unzipped = unzipSync(new Uint8Array(await entries[0]!.file.arrayBuffer()), { filter: (f) => !skip(f.name) && !f.name.endsWith("/") });
    for (const [path, bytes] of Object.entries(unzipped)) if (bytes.byteLength <= MAX_FILE_BYTES) raw[path] = strFromU8(bytes);
  } else {
    for (const { path, file } of entries) if (!skip(path) && file.size <= MAX_FILE_BYTES) raw[path] = await file.text();
  }
  const originPath = Object.keys(raw).find((p) => p.endsWith(ORIGIN_FILE));
  let origin: DownloadOrigin | null = null;
  if (originPath) {
    try {
      origin = JSON.parse(raw[originPath]!) as DownloadOrigin;
    } catch {}
    delete raw[originPath]; // a note, not a file to count as ignored
  }
  return { ...selectSourceFiles(raw), origin };
}

/** Files from an <input type="file"> (with or without webkitdirectory). */
export const fromInput = (list: FileList) => [...list].map((file) => ({ path: file.webkitRelativePath || file.name, file }));

/** Files from a drop, walking dropped folders. */
export async function fromDrop(items: DataTransferItemList) {
  const out: { path: string; file: File }[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    const path = prefix + entry.name;
    if (skip(path)) return;
    if (entry.isFile) {
      out.push({ path, file: await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej)) });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      // readEntries returns batches; keep reading until empty.
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const child of batch) await walk(child, `${path}/`);
      }
    }
  };
  const roots = [...items].map((i) => i.webkitGetAsEntry()).filter((e): e is FileSystemEntry => !!e);
  for (const root of roots) await walk(root, "");
  return out;
}
