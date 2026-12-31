import type { AgeRating } from "@lineform/contracts";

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
  /** Lets App Review sign in to its own account (ADR-048). A secret of 16 characters or more; without it that sign-in is off. */
  REVIEW_PASSWORD?: string;
  /** "1" gives new accounts the demo apps (ADR-050). Their files have to be in FILES first: scripts/starters.mjs. */
  STARTERS?: string;
  /** The MCP endpoint's public URL (OAuth protected-resource metadata). */
  MCP_RESOURCE?: string;
  /** Emails of the people who handle reports for all of Lineform, separated by commas. */
  MODERATORS?: string;
}

export type Role = "owner" | "admin" | "member";

export type Account = {
  id: string;
  email: string;
  displayName: string | null;
  about: string | null;
  /** The key of their picture (pictures table); the API gives out its address (profiles.ts, pictureUrl). */
  picture: string | null;
  /** Whether apps show on their profile unless they say otherwise for one; null until they've chosen (nothing shows). */
  showApps: boolean | null;
  /** Whether people who can see them may ask to be friends. */
  friendRequests: boolean;
  /** The highest age rating they may open (ADR-052), or null if we haven't asked how old they are. Apps are never told. */
  ageGroup: AgeRating | null;
};

/** How the caller authenticated: a CLI token, or a shell session (web or iOS). Recorded as deployments.created_via. */
type Via = "cli" | "web";

export type AppEnv = { Bindings: Env; Variables: { account: Account; via: Via } };
