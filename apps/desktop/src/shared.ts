// Types shared by the main process and the renderer: the bridge API and what crosses it.
import type { FileChange, PullResult, PushResult, Status } from "@lineform/local";

export type ErrorInfo =
  | { kind: "conflict"; message: string; latestNumber: number }
  | { kind: "build" | "markers"; message: string; details: string[] }
  | { kind: "local-changes"; message: string; changes: FileChange[]; targetNumber: number }
  | { kind: "message"; message: string };

export type Result<T> = { ok: true; value: T } | { ok: false; error: ErrorInfo };

/** An app on the account that you can change, and where it lives on this Mac (if anywhere). */
export type LibraryApp = { id: string; name: string; slug: string; role: string; dir: string | null; missing: boolean };
export type Account = { id: string; email: string; displayName: string | null; picture?: string | null; apiUrl: string };

/** A live-preview rebuild, pushed after every save while the preview is open. */
export type PreviewBuilt =
  | { appId: string; ok: true; buildId: number; ms: number; manifest: unknown; /** Whether the app has server code */ server: boolean; /** card.html from this build (ADR-029), if the app has a card */ card: string | null }
  | { appId: string; ok: false; errors: string[]; ms: number };
export type AppStatus = Status & { appId: string; apiUrl: string; dir: string };

/** A newer version is downloaded and opens after a restart, or (`reinstall`) has to be installed from the website. */
export type UpdateReady = { reinstall: boolean };

export type AiApp = "claude" | "codex";

export interface DesktopApi {
  /** Where this copy signs in, whether it's the installed app, and an update that's waiting. */
  start(): Promise<Result<{ server: string; installed: boolean; update: UpdateReady | null }>>;
  /** Restart into the update, or open the download page if it needs installing. */
  restart(): Promise<Result<null>>;
  account(): Promise<Result<Account | null>>;
  signIn(email: string, apiUrl: string): Promise<Result<Account>>;
  /** Sign in with Google in the browser (servers that offer it). */
  signInWithGoogle(apiUrl: string): Promise<Result<Account>>;
  signInMethods(apiUrl: string): Promise<Result<{ dev: boolean; google: boolean }>>;
  signOut(): Promise<Result<null>>;
  library(): Promise<Result<LibraryApp[]>>;
  /** Download to a folder you pick; returns the folder, or null if cancelled. */
  download(appId: string): Promise<Result<string | null>>;
  /** Link a folder you already have; returns the folder, or null if cancelled. */
  locate(appId: string): Promise<Result<string | null>>;
  /** New app on the account plus a folder for it; returns the app id, or null if cancelled. */
  createApp(name: string): Promise<Result<string | null>>;
  untrack(appId: string): Promise<Result<null>>;
  status(appId: string): Promise<Result<AppStatus>>;
  push(appId: string, opts: { message?: string; force?: boolean; promote?: boolean }): Promise<Result<PushResult>>;
  pull(appId: string, opts: { number?: number; discardLocal?: boolean }): Promise<Result<PullResult>>;
  promote(appId: string, number?: number): Promise<Result<{ number: number }>>;
  buildVersion(appId: string, number: number): Promise<Result<{ number: number }>>;
  previewStart(appId: string): Promise<Result<PreviewBuilt>>;
  previewStop(appId: string): Promise<Result<null>>;
  /** Console lines from the preview on your iPhone after `after` (sequence numbers). */
  devConsole(appId: string, after: number): Promise<Result<{ seq: number; lines: { seq: number; level: "log" | "info" | "warn" | "error"; text: string }[] }>>;
  /** What the app's server printed in previews and drafts after `after`, newest first. */
  serverCalls(appId: string, after: number): Promise<Result<{ calls: { id: number; error: string | null; lines: { level: "log" | "info" | "warn" | "error"; text: string }[] }[] }>>;
  /** Errors people hit in the last 30 days, grouped by message. */
  appErrors(appId: string): Promise<Result<{ errors: RecordedError[] }>>;
  /** Also send each preview build to the hub on your iPhone (or stop). */
  previewPhone(appId: string, on: boolean): Promise<Result<{ build: number } | null>>;
  devToken(appId: string, manifest: unknown): Promise<Result<{ token: string; expiresAt: string }>>;
  /** The card's data from test data, read with a dev-session token (ADR-029). */
  cardData(appId: string, token: string, date: string): Promise<Result<Record<string, unknown>>>;
  openInEditor(appId: string): Promise<Result<null>>;
  /** Which AI apps that can work in a folder are on this Mac. */
  aiApps(): Promise<Result<AiApp[]>>;
  /** Open the app's folder in one of them, with what the person wants already written. They still send it. */
  askAi(appId: string, ai: AiApp, wish: string): Promise<Result<null>>;
  reveal(appId: string): Promise<Result<null>>;
  openUrl(url: string): Promise<Result<null>>;
}

export type Events = {
  onUpdateReady(listener: (update: UpdateReady) => void): () => void;
  onFolderChanged(listener: (appId: string) => void): () => void;
  onProgress(listener: (appId: string, step: string) => void): () => void;
  onPreviewBuilt(listener: (event: PreviewBuilt) => void): () => void;
  /** A preview build reached the phone (or failed to). */
  onPreviewPhone(listener: (event: PreviewPhone) => void): () => void;
};

export type RecordedError = { message: string; count: number; people: number; lastSeen: string; versions: number[]; surface: string | null; stack: string | null };

type PreviewPhone = { appId: string; ok: true; build: number } | { appId: string; ok: false; error: string };
