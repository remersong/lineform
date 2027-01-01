// Exposes a fixed, typed API to the renderer (contextIsolation): no Node or Electron objects cross over.
import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApi, Events, PreviewBuilt } from "../shared";

const methods: (keyof DesktopApi)[] = [
  "start",
  "restart",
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
  "previewStart",
  "previewStop",
  "previewPhone",
  "signInWithGoogle",
  "signInMethods",
  "devConsole",
  "serverCalls",
  "appErrors",
  "devToken",
  "cardData",
  "openInEditor",
  "aiApps",
  "askAi",
  "reveal",
  "openUrl",
];

const api = Object.fromEntries(methods.map((m) => [m, (...args: unknown[]) => ipcRenderer.invoke(m, ...args)])) as unknown as DesktopApi;

const events: Omit<Events, "onPreviewBuilt"> = {
  onUpdateReady(listener) {
    const fn = (_e: unknown, update: Parameters<typeof listener>[0]) => listener(update);
    ipcRenderer.on("update-ready", fn);
    return () => ipcRenderer.removeListener("update-ready", fn);
  },
  onFolderChanged(listener) {
    const fn = (_e: unknown, appId: string) => listener(appId);
    ipcRenderer.on("folder-changed", fn);
    return () => ipcRenderer.removeListener("folder-changed", fn);
  },
  onPreviewPhone(listener) {
    const fn = (_e: unknown, event: Parameters<typeof listener>[0]) => listener(event);
    ipcRenderer.on("preview-phone", fn);
    return () => ipcRenderer.removeListener("preview-phone", fn);
  },
  onProgress(listener) {
    const fn = (_e: unknown, appId: string, step: string) => listener(appId, step);
    ipcRenderer.on("progress", fn);
    return () => ipcRenderer.removeListener("progress", fn);
  },
};

const onPreviewBuilt: Events["onPreviewBuilt"] = (listener) => {
  const fn = (_e: unknown, event: PreviewBuilt) => listener(event);
  ipcRenderer.on("preview-built", fn);
  return () => ipcRenderer.removeListener("preview-built", fn);
};

contextBridge.exposeInMainWorld("lineform", { ...api, ...events, onPreviewBuilt });
