// App backends (ADR-031, docs/backends.md): an app's server code runs in its own isolate, loaded with the Worker Loader.
// It gets no bindings except the Euclid object below, whose app and env are fixed by the API when the isolate is
// called (never chosen by the code), and every outbound fetch comes back through Outbound, which allows only the
// app's declared hosts. B0: the loading, the scoped object and the egress rule; the data API and routes come next.
import { WorkerEntrypoint } from "cloudflare:workers";
import type { Env } from "./env";

/** Fixed per call by the API: which app and env the server code is acting for. */
export type ServerScope = { appId: string; env: "prod" | "preview" };

/** The server code's only way into Euclid. Each method is an RPC back into the API, scoped by `ctx.props`. */
export class EuclidBinding extends WorkerEntrypoint<Env, ServerScope> {
  /** Which app this is (lets server code and tests confirm the scope). */
  whoami() {
    return { appId: this.ctx.props.appId, env: this.ctx.props.env };
  }

  /** How many documents a collection has, in this app and env only. */
  async count(collection: string) {
    const row = await this.env.DB.prepare("select count(*) as n from documents where app_id = ? and env = ? and collection = ?")
      .bind(this.ctx.props.appId, this.ctx.props.env, collection)
      .first<{ n: number }>();
    return row?.n ?? 0;
  }
}

/** Matches a host against euclid.json `connects` (exact, or `*.example.com` for subdomains). */
export function hostAllowed(host: string, connects: readonly string[]) {
  return connects.some((c) => (c.startsWith("*.") ? host.endsWith(c.slice(1)) && host.length > c.length - 1 : host === c));
}

/** Every fetch() the server code makes arrives here. Declared hosts go through; everything else is refused. */
export class Outbound extends WorkerEntrypoint<Env, { connects: string[] }> {
  override async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.protocol !== "https:" || !hostAllowed(url.hostname, this.ctx.props.connects)) {
      return new Response(`${url.hostname} isn't in this app's "connects" in euclid.json`, { status: 403 });
    }
    return fetch(request);
  }
}

type Exports = {
  EuclidBinding: (opts: { props: ServerScope }) => Fetcher;
  Outbound: (opts: { props: { connects: string[] } }) => Fetcher;
};

/**
 * Runs a request through an app's server code. The runtime keeps isolates by id and calls `code` only when it needs to
 * load one, so the id covers everything baked into the isolate: the code and the scope (deployment id + env).
 */
export function runServer(
  env: Env,
  ctx: ExecutionContext,
  server: { id: string; code: () => Promise<string>; connects: string[]; scope: ServerScope },
  request: Request,
) {
  const exports = (ctx as unknown as { exports: Exports }).exports;
  const worker = env.LOADER.get(`${server.id}:${server.scope.env}`, async () => ({
    compatibilityDate: "2026-12-01",
    mainModule: "server.js",
    modules: { "server.js": await server.code() },
    env: { EUCLID: exports.EuclidBinding({ props: server.scope }) },
    globalOutbound: exports.Outbound({ props: { connects: server.connects } }),
    limits: { cpuMs: 50, subRequests: 20 },
  }));
  return worker.getEntrypoint().fetch(request);
}
