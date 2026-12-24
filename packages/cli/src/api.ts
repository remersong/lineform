import { CliError } from "./config";

export type App = { id: string; slug: string; name: string; role: string; liveDeploymentId: string | null };
export type Deployment = {
  id: string;
  number: number;
  status: "source_only" | "ready" | "failed";
  message: string | null;
  createdVia: string;
  createdAt: string;
  live: boolean;
};

export class Api {
  constructor(
    readonly baseUrl: string,
    private token?: string,
  ) {}

  async request<T>(method: string, path: string, body?: unknown, raw?: BodyInit): Promise<T> {
    let res: Response;
    try {
      res = await fetch(this.baseUrl + path, {
        method,
        headers: {
          ...(this.token && { Authorization: `Bearer ${this.token}` }),
          ...(body !== undefined && { "Content-Type": "application/json" }),
        },
        body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      });
    } catch (e) {
      throw new CliError(`Can't reach ${this.baseUrl} (${(e as Error).message}). Is the API running?`);
    }
    if (res.status === 204) return undefined as T;
    const json = (await res.json().catch(() => null)) as { error?: { code: string; message: string; details?: string[] } } | null;
    if (!res.ok) {
      if (res.status === 401) throw new CliError("Not signed in, or your token was revoked. Run `euclid login`.");
      const details = json?.error?.details?.map((d) => `  • ${d}`).join("\n");
      throw new CliError((json?.error?.message ?? `HTTP ${res.status}`) + (details ? `\n${details}` : ""));
    }
    return json as T;
  }

  get = <T>(path: string) => this.request<T>("GET", path);
  post = <T>(path: string, body: unknown = {}) => this.request<T>("POST", path, body);
}
