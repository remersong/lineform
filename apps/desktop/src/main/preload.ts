// Exposes a fixed, typed API to the renderer (contextIsolation): no Node or Electron objects cross over.
import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApi, Events } from "../shared";

const methods: (keyof DesktopApi)[] = [
  "account",
  "signIn",
  "signOut",
  "library",
  "download",
  "locate",
  "createApp",
  "untrack",
  "status",
  "push",
  "pull",
  "promote",
  "buildVersion",
  "openInEditor",
  "reveal",
  "openUrl",
];

const api = Object.fromEntries(methods.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(m, ...args)])) as unknown as DesktopApi;

const events: Events = {
  onFolderChanged(listener) {
    const fn = (_e: unknown, appId: string) => listener(appId);
    ipcRenderer.on("folder-changed", fn);
    return () => ipcRenderer.removeListener("folder-changed", fn);
  },
  onProgress(listener) {
    const fn = (_e: unknown, appId: string, step: string) => listener(appId, step);
    ipcRenderer.on("progress", fn);
    return () => ipcRenderer.removeListener("progress", fn);
  },
};

contextBridge.exposeInMainWorld("euclid", { ...api, ...events });
