export interface Env {
  DB: D1Database;
  FILES: KVNamespace;
  /** The web shell's static files (also the shared runtime under /_runtime/). */
  ASSETS: Fetcher;
  /** Loads apps' server code into their own isolates (ADR-031, Workers Paid). */
  LOADER: WorkerLoader;
  /** Live data hubs, one per app and env (ADR-032). */
  LIVE: DurableObjectNamespace<import("./live").LiveHub>;
  DEV_AUTH: string;
  APP_TOKEN_SECRET: string;
  /** Encrypts owners' service keys (app_secrets). Separate from APP_TOKEN_SECRET so rotating one doesn't lose the other. */
  SECRETS_KEY: string;
  /** Google sign-in (ADR-018). The client ID is a plain var; the secret is a Worker secret. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** The MCP endpoint's public URL (OAuth protected-resource metadata). */
  MCP_RESOURCE?: string;
}

export type Role = "owner" | "admin" | "member";

export type Account = { id: string; email: string; displayName: string | null };

/** How the caller authenticated: a CLI token, or a shell session (web or iOS). Recorded as deployments.created_via. */
export type Via = "cli" | "web";

export type AppEnv = { Bindings: Env; Variables: { account: Account; via: Via } };
