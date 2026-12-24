// Types shared by the main process and the renderer: the bridge API and what crosses it.
import type { App, PullResult, PushResult, Status } from "@euclid/local";

export type ErrorInfo =
  | { kind: "conflict"; message: string; latestNumber: number }
  | { kind: "build" | "markers"; message: string; details: string[] }
  | { kind: "no-base" | "message"; message: string };

export type Result<T> = { ok: true; value: T } | { ok: false; error: ErrorInfo };

export type Folder = { dir: string; name: string; appId: string | null; missing: boolean };
export type Account = { email: string; apiUrl: string };
export type FolderStatus = Status & { appId: string; apiUrl: string };

export interface DesktopApi {
  account(): Promise<Result<Account | null>>;
  signIn(email: string, apiUrl: string): Promise<Result<Account>>;
  signOut(): Promise<Result<null>>;
  apps(): Promise<Result<App[]>>;
  folders(): Promise<Result<Folder[]>>;
  addFolder(): Promise<Result<Folder | null>>;
  linkFolder(dir: string, appId: string): Promise<Result<Folder>>;
  createApp(name: string): Promise<Result<Folder | null>>;
  removeFolder(dir: string): Promise<Result<null>>;
  status(dir: string): Promise<Result<FolderStatus>>;
  push(dir: string, opts: { message?: string; force?: boolean; promote?: boolean }): Promise<Result<PushResult>>;
  pull(dir: string, opts: { number?: number; force?: boolean }): Promise<Result<PullResult>>;
  promote(dir: string, number?: number): Promise<Result<{ number: number }>>;
  buildVersion(dir: string, number: number): Promise<Result<{ number: number }>>;
  openInEditor(dir: string): Promise<Result<null>>;
  reveal(dir: string): Promise<Result<null>>;
  openUrl(url: string): Promise<Result<null>>;
}

export type Events = {
  onFolderChanged(listener: (dir: string) => void): () => void;
  onProgress(listener: (dir: string, step: string) => void): () => void;
};
