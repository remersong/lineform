// App backends (ADR-031, docs/backends.md): an app's server code runs in its own isolate, loaded with the Worker Loader.
// It gets no bindings except the Euclid object below, whose app and env are fixed by the API when the isolate is
// called (never chosen by the code), and every outbound fetch comes back through Outbound, which allows only the
// app's declared hosts.
import type { Manifest } from "@euclid/contracts";
import { WorkerEntrypoint } from "cloudflare:workers";
import { serverData } from "./data";
import { ApiError } from "./errors";
import { applyServiceKey, serviceTarget } from "./integrations";
import { notifyChange } from "./live";
import type { Env } from "./env";

/** Fixed per call by the API: which app, env and version the server code is acting for. */
export type ServerScope = { appId: string; env: "prod" | "preview"; deploymentId: string; space?: string };

/** The server code's only way into Euclid. Each method is an RPC back into the API, scoped by `ctx.props`. */
export class EuclidBinding extends WorkerEntrypoint<Env, ServerScope> {
  whoami() {
    return { appId: this.ctx.props.appId, env: this.ctx.props.env, space: this.ctx.props.space ?? null };
  }

  private async data() {
    const { appId, env, deploymentId, space } = this.ctx.props;
    const row = await this.env.DB.prepare(
      "select d.manifest, a.owner_id from deployments d join apps a on a.id = d.app_id where d.id = ? and d.app_id = ?",
    )
      .bind(deploymentId, appId)
      .first<{ manifest: string | null; owner_id: string }>();
    if (!row?.manifest) throw new Error("This version has no euclid.json");
    const onChange = (collection: string) => this.ctx.waitUntil(notifyChange(this.env, appId, env, collection, space));
    return serverData(this.env.DB, { app: appId, env, space, manifest: JSON.parse(row.manifest) as Manifest, owner: row.owner_id, onChange });
  }

  async get(collection: string, id: string) {
    return (await this.data()).get(collection, id);
  }
  async query(collection: string, query?: unknown) {
    return (await this.data()).query(collection, query);
  }
  async count(collection: string, where?: unknown) {
    return (await this.data()).count(collection, where);
  }
  async insert(collection: string, doc: unknown, options?: { as?: string }) {
    return (await this.data()).insert(collection, doc, options);
  }
  async set(collection: string, id: string, doc: unknown, options?: { as?: string }) {
    return (await this.data()).set(collection, id, doc, options);
  }
  async update(collection: string, id: string, patch: unknown) {
    return (await this.data()).update(collection, id, patch);
  }
  async remove(collection: string, id: string) {
    return (await this.data()).remove(collection, id);
  }
}

/** Matches a host against euclid.json `connects` (exact, or `*.example.com` for subdomains). */
export function hostAllowed(host: string, connects: readonly string[]) {
  return connects.some((c) => (c.startsWith("*.") ? host.endsWith(c.slice(1)) && host.length > c.length - 1 : host === c));
}

type OutboundProps = { appId: string; connects: string[]; services: NonNullable<Manifest["services"]> };

/**
 * Every fetch() the server code makes arrives here. A declared service's URL gets the owner's key added (as the
 * app-side proxy does, ADR-025); declared hosts go through as they are; everything else is refused.
 */
export class Outbound extends WorkerEntrypoint<Env, OutboundProps> {
  override async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.protocol === "https:") {
      for (const [name, service] of Object.entries(this.ctx.props.services)) {
        const target = serviceTarget(service.url, url.pathname.slice(new URL(service.url).pathname.replace(/\/$/, "").length), url.search);
        if (!target || target.origin !== url.origin || target.pathname !== url.pathname) continue;
        const headers = new Headers(request.headers);
        try {
          await applyServiceKey(this.env, this.ctx.props.appId, name, service, target, headers);
        } catch (e) {
          if (e instanceof ApiError) return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status });
          throw e;
        }
        return fetch(new Request(target, { method: request.method, headers, body: request.body, redirect: "manual" }));
      }
    }
    if (url.protocol !== "https:" || !hostAllowed(url.hostname, this.ctx.props.connects)) {
      return new Response(`${url.hostname} isn't in this app's "connects" or "services" in euclid.json`, { status: 403 });
    }
    return fetch(request);
  }
}

type Exports = {
  EuclidBinding: (opts: { props: ServerScope }) => Fetcher;
  Outbound: (opts: { props: OutboundProps }) => Fetcher;
};

/**
 * Runs a request through an app's server code. The runtime keeps isolates by id and calls `code` only when it needs to
 * load one, so the id covers everything baked into the isolate: the code and the scope (deployment id + env).
 */
export function runServer(
  env: Env,
  ctx: ExecutionContext,
  server: { id: string; code: () => Promise<string>; connects: string[]; services?: Manifest["services"]; scope: ServerScope },
  request: Request,
) {
  const exports = (ctx as unknown as { exports: Exports }).exports;
  const worker = env.LOADER.get(`${server.id}:${server.scope.env}`, async () => ({
    compatibilityDate: "2026-12-01",
    mainModule: "server.js",
    modules: { "server.js": await server.code() },
    env: { EUCLID: exports.EuclidBinding({ props: server.scope }) },
    globalOutbound: exports.Outbound({ props: { appId: server.scope.appId, connects: server.connects, services: server.services ?? {} } }),
    limits: { cpuMs: 50, subRequests: 20 },
  }));
  return worker.getEntrypoint().fetch(request);
}
