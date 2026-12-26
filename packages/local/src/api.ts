import { COMMAND, LocalError } from "./config";

export type App = { id: string; slug: string; name: string; role: string; liveDeploymentId: string | null };
export type Deployment = {
  id: string;
  number: number;
  status: "source_only" | "ready" | "failed";
  message: string | null;
  createdVia: string;
  createdAt: string;
  live: boolean;
  /** Built files' hashes; null until built. */
  files?: { path: string; sha256: string }[] | null;
};

/** An API error with its status, code and extra fields (e.g. `latest` on a 409 conflict). */
export class ApiCallError extends LocalError {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly body: Record<string, unknown>,
  ) {
    super(message);
  }
}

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
      throw new LocalError(`Can't reach ${this.baseUrl} (${(e as Error).message}). ${COMMAND === "lineform" ? "Is the API running?" : "Check the internet connection, or allow this command to use the network."}`);
    }
    if (res.status === 204) return undefined as T;
    const json = (await res.json().catch(() => null)) as { error?: { code: string; message: string; details?: string[] } & Record<string, unknown> } | null;
    if (!res.ok) {
      if (res.status === 401) throw new LocalError(`Not signed in, or access was disconnected. Run: ${COMMAND} login`);
      const details = json?.error?.details?.map((d) => `  • ${d}`).join("\n");
      const message = (json?.error?.message ?? `HTTP ${res.status}`) + (details ? `\n${details}` : "");
      throw new ApiCallError(res.status, json?.error?.code ?? "http_error", message, json?.error ?? {});
    }
    return json as T;
  }

  get = <T>(path: string) => this.request<T>("GET", path);
  post = <T>(path: string, body: unknown = {}) => this.request<T>("POST", path, body);
}
