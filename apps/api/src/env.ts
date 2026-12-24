export interface Env {
  DB: D1Database;
  FILES: KVNamespace;
  DEV_AUTH: string;
  APP_TOKEN_SECRET: string;
}

export type Role = "owner" | "admin" | "member";

export type Account = { id: string; email: string; displayName: string | null };

export type AppEnv = { Bindings: Env; Variables: { account: Account } };
